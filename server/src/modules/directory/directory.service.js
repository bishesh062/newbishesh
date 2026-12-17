/**
 * Public directory of hospitals and pharmacies. Only organisations verified by the platform team
 * are listed, and only public profile fields are returned: verification documents, internal notes
 * and staff are never exposed here.
 */
import mongoose from 'mongoose';
import { Organization } from '../organizations/organization.model.js';
import { HospitalDetails } from '../organizations/hospitalDetails.model.js';
import { PharmacyDetails } from '../organizations/pharmacyDetails.model.js';
import { DoctorAffiliation } from '../affiliations/affiliation.model.js';
import { PractitionerProfile } from '../practitioners/practitionerProfile.model.js';
import { User } from '../users/user.model.js';
import { serializePractitionerPublic } from '../practitioners/practitioners.service.js';
import { toLatLng } from '../../common/schemas.js';
import { escapeRegex, paginationMeta } from '../../common/utils/pagination.js';
import { errors } from '../../common/errors.js';
import { ORG_TYPES, VERIFICATION_STATUS } from '../../common/permissions.js';
import { expiryCutoff } from '../../common/validation.js';

const DETAILS_COLLECTION = { hospital: 'hospitaldetails', pharmacy: 'pharmacydetails' };

export function licenseExpired(details, now = new Date()) {
  return Boolean(details?.licenseExpiresOn && new Date(details.licenseExpiresOn) <= expiryCutoff(now));
}

export function serializeOrganizationPublic(o, { details, distanceMeters } = {}) {
  const out = {
    id: String(o._id),
    type: o.type,
    name: o.name,
    description: o.description ?? null,
    contact: {
      phone: o.contact?.phone ?? null,
      emergencyPhone: o.contact?.emergencyPhone ?? null,
      email: o.contact?.email ?? null,
      website: o.contact?.website ?? null,
    },
    address: {
      line1: o.address?.line1 ?? null,
      locality: o.address?.locality ?? null,
      ward: o.address?.ward ?? null,
      municipality: o.address?.municipality ?? null,
      district: o.address?.district ?? null,
      province: o.address?.province ?? null,
    },
    location: toLatLng(o.location),
    is24x7: Boolean(o.is24x7),
    operatingHours: (o.operatingHours ?? []).map(({ dayOfWeek, open, close, closed }) => ({ dayOfWeek, open: open ?? null, close: close ?? null, closed: Boolean(closed) })),
    logoUrl: o.logo ? `/api/files/${o.logo}` : null,
    verifiedAt: o.verifiedAt ?? null,
    isDemoData: Boolean(o.isSeedData),
  };
  if (distanceMeters != null) out.distanceMeters = Math.round(distanceMeters);
  if (details && o.type === ORG_TYPES.HOSPITAL) {
    out.details = {
      hospitalType: details.hospitalType ?? null,
      departments: (details.departments ?? []).map((d) => ({ id: String(d._id), name: d.name, description: d.description ?? null, phone: d.phone ?? null })),
      services: details.services ?? [],
      emergency: {
        available: Boolean(details.emergency?.available),
        is24x7: Boolean(details.emergency?.is24x7),
        phone: details.emergency?.phone ?? null,
        notes: details.emergency?.notes ?? null,
        lastConfirmedAt: details.emergency?.lastConfirmedAt ?? null,
      },
      totalBeds: details.totalBeds ?? null,
    };
  }
  if (details && o.type === ORG_TYPES.PHARMACY) {
    out.details = {
      licenseNumber: details.licenseNumber ?? null,
      licenseAuthority: details.licenseAuthority ?? null,
      licenseExpiresOn: details.licenseExpiresOn ?? null,
      licenseExpired: licenseExpired(details),
      responsiblePharmacist: {
        name: details.responsiblePharmacist?.name ?? null,
        registrationNumber: details.responsiblePharmacist?.registrationNumber ?? null,
      },
      homeDelivery: Boolean(details.homeDelivery),
    };
  }
  return out;
}

/**
 * Searches verified organisations of one type. With lat/lng the results are the nearest first
 * (organisations without a map location cannot appear in a "near me" search).
 */
export async function searchOrganizations(type, { q, province, district, service, emergency, homeDelivery, open24x7, lat, lng, radiusKm = 25, page = 1, limit = 20 }) {
  const match = { type, verificationStatus: VERIFICATION_STATUS.VERIFIED };
  if (province) match['address.province'] = province;
  if (district) match['address.district'] = district;
  if (open24x7) match.is24x7 = true;
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    match.$or = [{ name: re }, { 'address.municipality': re }, { 'address.locality': re }, { 'address.district': re }];
  }
  const near = lat != null && lng != null;
  const pipeline = near
    ? [{ $geoNear: { near: { type: 'Point', coordinates: [lng, lat] }, distanceField: 'distanceMeters', maxDistance: radiusKm * 1000, query: match, spherical: true } }]
    : [{ $match: match }];
  pipeline.push(
    { $lookup: { from: DETAILS_COLLECTION[type], localField: '_id', foreignField: 'organization', as: 'details' } },
    { $set: { details: { $first: '$details' } } },
  );
  const detailMatch = {};
  if (type === ORG_TYPES.HOSPITAL && service) {
    const re = new RegExp(escapeRegex(service), 'i');
    detailMatch.$or = [{ 'details.services': re }, { 'details.departments.name': re }];
  }
  if (type === ORG_TYPES.HOSPITAL && emergency) detailMatch['details.emergency.available'] = true;
  if (type === ORG_TYPES.PHARMACY && homeDelivery) detailMatch['details.homeDelivery'] = true;
  if (Object.keys(detailMatch).length) pipeline.push({ $match: detailMatch });
  pipeline.push({
    $facet: {
      items: [...(near ? [] : [{ $sort: { name: 1 } }]), { $skip: (page - 1) * limit }, { $limit: limit }],
      total: [{ $count: 'count' }],
    },
  });
  const [result] = await Organization.aggregate(pipeline);
  return {
    items: result.items.map((o) => serializeOrganizationPublic(o, { details: o.details, distanceMeters: o.distanceMeters })),
    meta: paginationMeta({ page, limit }, result.total[0]?.count ?? 0),
  };
}

async function findVerified(type, id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound(type === ORG_TYPES.HOSPITAL ? 'Hospital' : 'Pharmacy');
  const org = await Organization.findOne({ _id: id, type, verificationStatus: VERIFICATION_STATUS.VERIFIED }).lean();
  if (!org) throw errors.notFound(type === ORG_TYPES.HOSPITAL ? 'Hospital' : 'Pharmacy');
  return org;
}

/** A verified hospital with its departments, services, emergency information and verified doctors. */
export async function getHospital(id) {
  const org = await findVerified(ORG_TYPES.HOSPITAL, id);
  const [details, affiliations] = await Promise.all([
    HospitalDetails.findOne({ organization: org._id }).lean(),
    DoctorAffiliation.find({ organization: org._id, status: 'active' }).select('practitioner department title').lean(),
  ]);
  const practitionerIds = affiliations.map((a) => a.practitioner);
  const [profiles, activeUsers] = await Promise.all([
    PractitionerProfile.find({ user: { $in: practitionerIds }, verificationStatus: VERIFICATION_STATUS.VERIFIED }).lean(),
    User.find({ _id: { $in: practitionerIds }, status: 'active' }).select('_id').lean(),
  ]);
  const active = new Set(activeUsers.map((u) => String(u._id)));
  const affByUser = new Map(affiliations.map((a) => [String(a.practitioner), a]));
  const doctors = profiles
    .filter((p) => active.has(String(p.user)))
    .map((p) => {
      const pub = serializePractitionerPublic(p);
      const aff = affByUser.get(String(p.user));
      return {
        id: pub.id,
        displayName: pub.displayName,
        title: pub.title ?? null,
        specialization: pub.specialization,
        photoUrl: pub.photoUrl,
        consultationModes: pub.consultationModes,
        department: aff?.department ?? null,
        isDemoData: pub.isDemoData,
      };
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
  return { ...serializeOrganizationPublic(org, { details }), doctors };
}

/** A verified pharmacy's public profile. */
export async function getPharmacy(id) {
  const org = await findVerified(ORG_TYPES.PHARMACY, id);
  const details = await PharmacyDetails.findOne({ organization: org._id }).lean();
  return serializeOrganizationPublic(org, { details });
}
