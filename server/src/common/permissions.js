/**
 * Roles and permissions — the single source of truth for access control.
 *
 * Two layers:
 *  1. Platform roles on the User document: patient, doctor, super_admin.
 *     These are individual capabilities ("this person is a patient / a doctor").
 *  2. Organisation memberships (Membership collection): a user's role *inside* a hospital or
 *     pharmacy, with an explicit list of permissions. A user can belong to several
 *     organisations, and each organisation's data is isolated from the others.
 *
 * Super admins do not automatically receive organisation permissions or patient medical data:
 * they use separate admin endpoints that expose only what administration needs.
 */

export const ROLES = Object.freeze({
  PATIENT: 'patient',
  DOCTOR: 'doctor',
  SUPER_ADMIN: 'super_admin',
});
export const ALL_ROLES = Object.values(ROLES);

export const ORG_TYPES = Object.freeze({ HOSPITAL: 'hospital', PHARMACY: 'pharmacy' });
export const ALL_ORG_TYPES = Object.values(ORG_TYPES);

/** Permission strings that can be granted to a member of an organisation. */
export const PERMISSIONS = Object.freeze({
  ORG_PROFILE_MANAGE: 'org.profile.manage',
  ORG_STAFF_MANAGE: 'org.staff.manage',
  ORG_AUDIT_VIEW: 'org.audit.view',
  HOSPITAL_DEPARTMENTS_MANAGE: 'hospital.departments.manage',
  HOSPITAL_AFFILIATIONS_MANAGE: 'hospital.affiliations.manage',
  HOSPITAL_APPOINTMENTS_VIEW: 'hospital.appointments.view',
  PHARMACY_INVENTORY_VIEW: 'pharmacy.inventory.view',
  PHARMACY_INVENTORY_MANAGE: 'pharmacy.inventory.manage',
  PHARMACY_ORDERS_VIEW: 'pharmacy.orders.view',
  PHARMACY_ORDERS_PROCESS: 'pharmacy.orders.process',
  PHARMACY_ORDERS_DISPENSE: 'pharmacy.orders.dispense',
  PHARMACY_REPORTS_VIEW: 'pharmacy.reports.view',
});

const P = PERMISSIONS;

/** Which permissions are meaningful for each organisation type. */
export const ORG_TYPE_PERMISSIONS = Object.freeze({
  hospital: [
    P.ORG_PROFILE_MANAGE,
    P.ORG_STAFF_MANAGE,
    P.ORG_AUDIT_VIEW,
    P.HOSPITAL_DEPARTMENTS_MANAGE,
    P.HOSPITAL_AFFILIATIONS_MANAGE,
    P.HOSPITAL_APPOINTMENTS_VIEW,
  ],
  pharmacy: [
    P.ORG_PROFILE_MANAGE,
    P.ORG_STAFF_MANAGE,
    P.ORG_AUDIT_VIEW,
    P.PHARMACY_INVENTORY_VIEW,
    P.PHARMACY_INVENTORY_MANAGE,
    P.PHARMACY_ORDERS_VIEW,
    P.PHARMACY_ORDERS_PROCESS,
    P.PHARMACY_ORDERS_DISPENSE,
    P.PHARMACY_REPORTS_VIEW,
  ],
});

/**
 * Membership role templates: the default permissions a role receives. An organisation admin may
 * narrow or widen a staff member's permissions within ORG_TYPE_PERMISSIONS for that type.
 */
export const MEMBERSHIP_ROLES = Object.freeze({
  hospital: {
    org_admin: { label: 'Hospital administrator', permissions: ORG_TYPE_PERMISSIONS.hospital },
    staff: { label: 'Hospital staff', permissions: [P.HOSPITAL_APPOINTMENTS_VIEW] },
  },
  pharmacy: {
    org_admin: { label: 'Pharmacy administrator', permissions: ORG_TYPE_PERMISSIONS.pharmacy },
    pharmacist: {
      label: 'Pharmacist',
      permissions: [
        P.PHARMACY_INVENTORY_VIEW,
        P.PHARMACY_INVENTORY_MANAGE,
        P.PHARMACY_ORDERS_VIEW,
        P.PHARMACY_ORDERS_PROCESS,
        P.PHARMACY_ORDERS_DISPENSE,
        P.PHARMACY_REPORTS_VIEW,
      ],
    },
    staff: {
      label: 'Pharmacy staff',
      permissions: [P.PHARMACY_INVENTORY_VIEW, P.PHARMACY_INVENTORY_MANAGE, P.PHARMACY_ORDERS_VIEW, P.PHARMACY_ORDERS_PROCESS],
    },
  },
});

export function membershipRolesFor(orgType) {
  return Object.keys(MEMBERSHIP_ROLES[orgType] ?? {});
}

export function defaultPermissionsFor(orgType, role) {
  return [...(MEMBERSHIP_ROLES[orgType]?.[role]?.permissions ?? [])];
}

/** Keeps only permissions valid for the organisation type (ignores anything unknown). */
export function filterPermissionsForType(orgType, permissions = []) {
  const allowed = new Set(ORG_TYPE_PERMISSIONS[orgType] ?? []);
  return [...new Set(permissions)].filter((p) => allowed.has(p));
}

/** Verification lifecycle shared by practitioners and organisations. */
export const VERIFICATION_STATUS = Object.freeze({
  DRAFT: 'draft', // registered, still completing details / documents
  PENDING: 'pending', // submitted, waiting for an administrator
  VERIFIED: 'verified',
  REJECTED: 'rejected', // can correct and resubmit
  SUSPENDED: 'suspended',
});
export const ALL_VERIFICATION_STATUSES = Object.values(VERIFICATION_STATUS);
