/**
 * Authorization rules (master specification §30 unit tests: authorization logic): which
 * organisation roles receive which permissions, and that nothing crosses organisation types.
 */
import { describe, expect, it } from 'vitest';
import {
  MEMBERSHIP_ROLES,
  ORG_TYPE_PERMISSIONS,
  PERMISSIONS as P,
  defaultPermissionsFor,
  filterPermissionsForType,
  membershipRolesFor,
} from '../../src/common/permissions.js';
import { effectivePermissions } from '../../src/modules/users/users.service.js';

const PHARMACY_ONLY = Object.values(P).filter((p) => p.startsWith('pharmacy.'));
const HOSPITAL_ONLY = Object.values(P).filter((p) => p.startsWith('hospital.'));

describe('organisation permissions', () => {
  it('gives each role only permissions that exist for its organisation type', () => {
    for (const [type, roles] of Object.entries(MEMBERSHIP_ROLES)) {
      for (const [role, { permissions }] of Object.entries(roles)) {
        for (const p of permissions) expect(ORG_TYPE_PERMISSIONS[type], `${type}/${role}: ${p}`).toContain(p);
      }
    }
    expect(ORG_TYPE_PERMISSIONS.hospital.filter((p) => PHARMACY_ONLY.includes(p))).toEqual([]);
    expect(ORG_TYPE_PERMISSIONS.pharmacy.filter((p) => HOSPITAL_ONLY.includes(p))).toEqual([]);
  });

  it('keeps the least-privilege defaults: staff cannot dispense, manage staff or see the audit log', () => {
    expect(defaultPermissionsFor('pharmacy', 'staff')).not.toContain(P.PHARMACY_ORDERS_DISPENSE);
    expect(defaultPermissionsFor('pharmacy', 'pharmacist')).toContain(P.PHARMACY_ORDERS_DISPENSE);
    for (const [type, role] of [['pharmacy', 'staff'], ['pharmacy', 'pharmacist'], ['hospital', 'staff']]) {
      const granted = defaultPermissionsFor(type, role);
      for (const p of [P.ORG_STAFF_MANAGE, P.ORG_AUDIT_VIEW, P.ORG_PROFILE_MANAGE]) expect(granted, `${type}/${role}`).not.toContain(p);
    }
    expect(defaultPermissionsFor('hospital', 'staff')).toEqual([P.HOSPITAL_APPOINTMENTS_VIEW]);
  });

  it('grants nothing for unknown organisation types or roles', () => {
    expect(membershipRolesFor('clinic')).toEqual([]);
    expect(membershipRolesFor('pharmacy')).toEqual(['org_admin', 'pharmacist', 'staff']);
    expect(defaultPermissionsFor('pharmacy', 'owner')).toEqual([]);
    expect(defaultPermissionsFor('clinic', 'org_admin')).toEqual([]);
    expect(filterPermissionsForType('clinic', [P.ORG_PROFILE_MANAGE])).toEqual([]);
  });

  it('returns copies, so changing one member cannot change the role template', () => {
    const granted = defaultPermissionsFor('pharmacy', 'staff');
    granted.push(P.PHARMACY_ORDERS_DISPENSE);
    expect(defaultPermissionsFor('pharmacy', 'staff')).not.toContain(P.PHARMACY_ORDERS_DISPENSE);
  });

  it('drops unknown, duplicate and other-type permissions', () => {
    expect(filterPermissionsForType('hospital', [P.HOSPITAL_APPOINTMENTS_VIEW, P.HOSPITAL_APPOINTMENTS_VIEW, P.PHARMACY_INVENTORY_MANAGE, 'admin.everything'])).toEqual([P.HOSPITAL_APPOINTMENTS_VIEW]);
    expect(filterPermissionsForType('pharmacy')).toEqual([]);
  });

  it('works out what a member may do: everything for admins, otherwise only valid stored permissions', () => {
    expect(effectivePermissions({ role: 'org_admin' }, 'pharmacy')).toEqual(ORG_TYPE_PERMISSIONS.pharmacy);
    expect(effectivePermissions({ role: 'org_admin' }, 'clinic')).toEqual([]);
    expect(effectivePermissions({ role: 'staff', permissions: [P.PHARMACY_ORDERS_VIEW] }, 'pharmacy')).toEqual([P.PHARMACY_ORDERS_VIEW]);
    // A pharmacy permission stored on a hospital membership by mistake gives nothing.
    expect(effectivePermissions({ role: 'staff', permissions: [P.HOSPITAL_APPOINTMENTS_VIEW, P.PHARMACY_INVENTORY_MANAGE] }, 'hospital')).toEqual([P.HOSPITAL_APPOINTMENTS_VIEW]);
    expect(effectivePermissions({ role: 'staff' }, 'hospital')).toEqual([]);
  });
});
