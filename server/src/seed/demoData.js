/**
 * Development demonstration data. Used by `npm run seed -w server` (scripts/seed.js), never by the
 * running application.
 *
 * Rules, from the project specification:
 *  - Everything created here has isSeedData: true, and its name says "Demo". The app shows a
 *    "Demo data" badge for it and never a "Verified" badge.
 *  - No emergency numbers and no phone numbers at all: a made-up number must never sit behind a
 *    "Call" button.
 *  - No administrator account (use `npm run create-admin`), no doses, no clinical content.
 *  - Medicine entries cite only the WHO Model List of Essential Medicines, which lists each of them.
 *    Their prescription status has not been checked against Nepal's DDA rules (they say so).
 *  - Locations are points in the Kathmandu valley picked for the demo, not real facilities.
 */
import { User } from '../modules/users/user.model.js';
import { PatientProfile } from '../modules/patients/patientProfile.model.js';
import { PractitionerProfile } from '../modules/practitioners/practitionerProfile.model.js';
import { Organization } from '../modules/organizations/organization.model.js';
import { HospitalDetails } from '../modules/organizations/hospitalDetails.model.js';
import { PharmacyDetails } from '../modules/organizations/pharmacyDetails.model.js';
import { Membership } from '../modules/organizations/membership.model.js';
import { Medicine } from '../modules/medicines/medicine.model.js';
import { InventoryItem, StockMovement } from '../modules/inventory/inventory.model.js';
import { createItem } from '../modules/inventory/inventory.service.js';
import { hashPassword } from '../modules/auth/auth.service.js';
import { defaultPermissionsFor } from '../common/permissions.js';

export const DEMO_EMAIL_DOMAIN = 'demo.example.test';
const email = (local) => `${local}@${DEMO_EMAIL_DOMAIN}`;

const WHO_EML = {
  name: 'WHO Model List of Essential Medicines',
  url: 'https://www.who.int/groups/expert-committee-on-selection-and-use-of-essential-medicines/essential-medicines-lists',
};
const DEMO_NOTE = 'Demonstration entry. Prescription status has not been checked against the Department of Drug Administration (DDA) rules.';

const MEDICINES = [
  { genericName: 'Paracetamol', strength: '500 mg', form: 'tablet', category: 'Pain and fever', requiresPrescription: false },
  { genericName: 'Oral rehydration salts', strength: '', form: 'powder', category: 'Rehydration', requiresPrescription: false },
  { genericName: 'Zinc sulfate', strength: '20 mg', form: 'tablet', category: 'Diarrhoea (children)' },
  { genericName: 'Amoxicillin', strength: '500 mg', form: 'capsule', category: 'Antibacterial' },
  { genericName: 'Metformin', strength: '500 mg', form: 'tablet', category: 'Diabetes' },
  { genericName: 'Amlodipine', strength: '5 mg', form: 'tablet', category: 'Blood pressure' },
];

const HOSPITALS = [
  { name: 'Demo Valley Hospital', district: 'Kathmandu', municipality: 'Kathmandu Metropolitan City', coordinates: [85.3206, 27.7041], hospitalType: 'private' },
  { name: 'Demo Lalitpur Community Hospital', district: 'Lalitpur', municipality: 'Lalitpur Metropolitan City', coordinates: [85.3188, 27.6644], hospitalType: 'community' },
];

const DOCTORS = [
  { name: 'Demo Doctor Asha', specialization: 'General Practice', experienceYears: 8 },
  { name: 'Demo Doctor Bikash', specialization: 'Pediatrics', experienceYears: 5 },
];

/** Weekly sessions Sunday to Friday, 10:00 to 13:00 Nepal time, 20-minute slots, in person. */
const WEEKDAY_SESSIONS = [0, 1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, startTime: '10:00', endTime: '13:00', slotMinutes: 20, mode: 'in_person' }));

export async function hasDemoData() {
  return Boolean(await User.exists({ isSeedData: true }));
}

/** Removes everything this module creates (records marked isSeedData, and what hangs off them). */
export async function removeDemoData() {
  const users = await User.find({ isSeedData: true }).select('_id').lean();
  const orgs = await Organization.find({ isSeedData: true }).select('_id').lean();
  const medicines = await Medicine.find({ isSeedData: true }).select('_id').lean();
  const userIds = users.map((u) => u._id);
  const orgIds = orgs.map((o) => o._id);
  await Promise.all([
    StockMovement.deleteMany({ organization: { $in: orgIds } }),
    InventoryItem.deleteMany({ $or: [{ organization: { $in: orgIds } }, { medicine: { $in: medicines.map((m) => m._id) } }] }),
    Membership.deleteMany({ $or: [{ organization: { $in: orgIds } }, { user: { $in: userIds } }] }),
    HospitalDetails.deleteMany({ organization: { $in: orgIds } }),
    PharmacyDetails.deleteMany({ organization: { $in: orgIds } }),
    PatientProfile.deleteMany({ user: { $in: userIds } }),
    PractitionerProfile.deleteMany({ user: { $in: userIds } }),
  ]);
  await Promise.all([
    Organization.deleteMany({ _id: { $in: orgIds } }),
    Medicine.deleteMany({ _id: { $in: medicines.map((m) => m._id) } }),
    User.deleteMany({ _id: { $in: userIds } }),
  ]);
  return { users: users.length, organizations: orgs.length, medicines: medicines.length };
}

async function demoUser(local, name, roles, passwordHash) {
  return User.create({ name, email: email(local), roles, passwordHash, emailVerified: true, emailVerifiedAt: new Date(), isSeedData: true });
}

/**
 * Creates the demonstration data. Every demo account shares `password`. Returns the accounts so
 * the caller can print them.
 */
export async function seedDemoData({ password }) {
  if (await hasDemoData()) throw new Error('Demo data already exists. Run with --reset to replace it.');
  const passwordHash = await hashPassword(password);
  const now = new Date();
  const accounts = [];

  const patient = await demoUser('patient', 'Demo Patient', ['patient'], passwordHash);
  await PatientProfile.create({ user: patient._id, isSeedData: true });
  accounts.push({ role: 'Patient', email: patient.email });

  for (const [i, d] of DOCTORS.entries()) {
    const user = await demoUser(`doctor${i + 1}`, d.name, ['doctor'], passwordHash);
    await PractitionerProfile.create({
      user: user._id,
      displayName: d.name,
      licenseNumber: `DEMO-NMC-${1000 + i}`,
      specialization: d.specialization,
      experienceYears: d.experienceYears,
      bio: 'Demonstration profile. This is not a real doctor.',
      qualifications: [{ degree: 'MBBS (demo)', institution: 'Demonstration data' }],
      practiceAddress: { province: 'Bagmati', district: 'Kathmandu', municipality: 'Kathmandu Metropolitan City' },
      availability: WEEKDAY_SESSIONS,
      verificationStatus: 'verified',
      verifiedAt: now,
      isSeedData: true,
    });
    accounts.push({ role: `Doctor (${d.specialization})`, email: user.email });
  }

  for (const [i, h] of HOSPITALS.entries()) {
    const owner = await demoUser(`hospital${i + 1}`, `${h.name} administrator`, [], passwordHash);
    const org = await Organization.create({
      type: 'hospital',
      name: h.name,
      registrationNumber: `DEMO-REG-H${i + 1}`,
      description: 'Demonstration hospital for development. It does not exist; do not go there.',
      address: { province: 'Bagmati', district: h.district, municipality: h.municipality, country: 'NP' },
      location: { type: 'Point', coordinates: h.coordinates },
      verificationStatus: 'verified',
      verifiedAt: now,
      isSeedData: true,
    });
    await HospitalDetails.create({ organization: org._id, hospitalType: h.hospitalType, emergency: { available: true, is24x7: true } });
    await Membership.create({ user: owner._id, organization: org._id, organizationType: 'hospital', role: 'org_admin', permissions: defaultPermissionsFor('hospital', 'org_admin'), status: 'active', isOwner: true });
    accounts.push({ role: `Hospital administrator (${h.name})`, email: owner.email });
  }

  const medicines = [];
  for (const m of MEDICINES) {
    medicines.push(
      await Medicine.create({ ...m, description: DEMO_NOTE, sources: [WHO_EML], status: 'published', publishedAt: now, isSeedData: true }),
    );
  }

  const pharmacyOwner = await demoUser('pharmacy', 'Demo Pharmacy owner', [], passwordHash);
  const pharmacy = await Organization.create({
    type: 'pharmacy',
    name: 'Demo Corner Pharmacy',
    registrationNumber: 'DEMO-REG-P1',
    description: 'Demonstration pharmacy for development. Stock and prices are invented.',
    address: { province: 'Bagmati', district: 'Kathmandu', municipality: 'Kathmandu Metropolitan City', country: 'NP' },
    location: { type: 'Point', coordinates: [85.3123, 27.7089] },
    verificationStatus: 'verified',
    verifiedAt: now,
    isSeedData: true,
  });
  await PharmacyDetails.create({ organization: pharmacy._id, licenseNumber: 'DEMO-DDA-1', homeDelivery: false });
  await Membership.create({ user: pharmacyOwner._id, organization: pharmacy._id, organizationType: 'pharmacy', role: 'org_admin', permissions: defaultPermissionsFor('pharmacy', 'org_admin'), status: 'active', isOwner: true });
  for (const [i, m] of medicines.entries()) {
    const item = await createItem(pharmacy, pharmacyOwner._id, { medicineId: m._id, unit: m.form === 'capsule' ? 'capsule' : m.form === 'powder' ? 'sachet' : 'tablet', quantity: 40 + i * 15, lowStockThreshold: 10, priceMinor: (5 + i * 3) * 100 });
    await InventoryItem.updateOne({ _id: item.id }, { isSeedData: true });
  }
  accounts.push({ role: 'Pharmacy owner (Demo Corner Pharmacy)', email: pharmacyOwner.email });

  return { accounts, medicines: medicines.length, organizations: HOSPITALS.length + 1 };
}

export const isLocalMongoUri = (uri) => {
  try {
    const host = new URL(uri.replace(/^mongodb(\+srv)?:/, 'http:')).hostname;
    return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host);
  } catch {
    return false;
  }
};

