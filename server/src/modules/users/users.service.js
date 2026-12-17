/**
 * Account-level information shared by every portal: who am I, which portals can I open,
 * account settings and notification preferences.
 */
import { User, serializeUser } from './user.model.js';
import { errors } from '../../common/errors.js';
import { EVENTS, emitEventAndWait } from '../../common/events.js';
import { logger } from '../../config/logger.js';
import { ROLES, ORG_TYPE_PERMISSIONS, filterPermissionsForType } from '../../common/permissions.js';
import { PatientProfile } from '../patients/patientProfile.model.js';
import { PractitionerProfile } from '../practitioners/practitionerProfile.model.js';
import { Membership } from '../organizations/membership.model.js';

/** Effective permissions: organisation admins always hold every permission for their org type. */
/** What a member may do: everything for organisation admins, otherwise the stored permissions
 *  that are valid for this organisation type (anything else stored by mistake is ignored). */
export function effectivePermissions(membership, orgType) {
  if (membership.role === 'org_admin') return [...(ORG_TYPE_PERMISSIONS[orgType] ?? [])];
  return filterPermissionsForType(orgType, membership.permissions ?? []);
}

export async function getAccountOverview(userId) {
  const user = await User.findById(userId).lean();
  if (!user) throw errors.notFound('Account');
  const [patientProfile, practitioner, memberships, invitationCount] = await Promise.all([
    PatientProfile.exists({ user: userId }),
    PractitionerProfile.findOne({ user: userId }).select('verificationStatus displayName').lean(),
    Membership.find({ user: userId, status: 'active' })
      .populate('organization', 'name type verificationStatus')
      .lean(),
    user.emailVerified ? Membership.countDocuments({ invitedEmail: user.email, status: 'invited' }) : 0,
  ]);

  const orgMemberships = memberships
    .filter((m) => m.organization)
    .map((m) => ({
      id: String(m._id),
      role: m.role,
      isOwner: m.isOwner,
      permissions: effectivePermissions(m, m.organization.type),
      organization: {
        id: String(m.organization._id),
        name: m.organization.name,
        type: m.organization.type,
        verificationStatus: m.organization.verificationStatus,
      },
    }));

  const portals = [];
  if (user.roles.includes(ROLES.PATIENT) && patientProfile) portals.push({ key: 'patient', label: 'Patient portal', path: '/patient' });
  if (user.roles.includes(ROLES.DOCTOR) && practitioner) portals.push({ key: 'doctor', label: 'Doctor portal', path: '/doctor' });
  for (const m of orgMemberships) {
    portals.push({
      key: `org:${m.organization.id}`,
      label: `${m.organization.name} (${m.organization.type})`,
      path: `/org/${m.organization.id}`,
    });
  }
  if (user.roles.includes(ROLES.SUPER_ADMIN)) portals.push({ key: 'admin', label: 'Administration', path: '/admin' });

  return {
    user: serializeUser(user),
    profiles: {
      patient: Boolean(patientProfile),
      practitioner: practitioner ? { id: String(practitioner._id), verificationStatus: practitioner.verificationStatus } : null,
    },
    memberships: orgMemberships,
    pendingInvitations: invitationCount,
    portals,
  };
}

export async function updateAccount(userId, changes) {
  const before = changes.timezone ? await User.findById(userId).select('timezone').lean() : null;
  const user = await User.findByIdAndUpdate(userId, { $set: changes }, { returnDocument: 'after', runValidators: true }).lean();
  if (!user) throw errors.notFound('Account');
  if (before && before.timezone !== user.timezone) {
    // Medication reminders follow the patient's time zone.
    await emitEventAndWait(EVENTS.USER_TIMEZONE_CHANGED, { userId: String(user._id), timezone: user.timezone }).catch((err) =>
      logger.error({ err }, 'Time zone change listeners failed'),
    );
  }
  return serializeUser(user);
}

export async function updateNotificationPreferences(userId, prefs) {
  const set = Object.fromEntries(Object.entries(prefs).map(([k, v]) => [`notificationPreferences.${k}`, v]));
  const user = await User.findByIdAndUpdate(userId, { $set: set }, { returnDocument: 'after' }).lean();
  if (!user) throw errors.notFound('Account');
  return user.notificationPreferences;
}
