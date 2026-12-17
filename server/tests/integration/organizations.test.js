import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { getApp, resetDatabase, uniqueEmail, PASSWORD, login, createUser, lastEmailTo, tokenFromEmail } from '../helpers.js';
import { Organization } from '../../src/modules/organizations/organization.model.js';

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex',
);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

function pharmacyPayload(email) {
  return {
    account: { name: 'Ram Owner', email, phone: '9801234567', password: PASSWORD, acceptTerms: true },
    organization: {
      type: 'pharmacy',
      name: 'Demo Care Pharmacy',
      registrationNumber: 'REG-001',
      contact: { phone: '01-4123456', email: 'pharmacy@example.test' },
      address: { municipality: 'Kathmandu Metropolitan City', district: 'Kathmandu', province: 'Bagmati' },
    },
    pharmacy: { licenseNumber: 'DDA-555' },
  };
}

async function registerOrg(app, payload) {
  const res = await request(app).post('/api/organizations/register').send(payload);
  expect(res.status).toBe(201);
  return res.body.data.organization;
}

describe('Organizations and memberships', () => {
  let app;
  beforeEach(async () => {
    app = await getApp();
    await resetDatabase();
  });

  it('registers a pharmacy with its administrator account and opens the org portal', async () => {
    const email = uniqueEmail('owner');
    const org = await registerOrg(app, pharmacyPayload(email));
    expect(org).toMatchObject({ type: 'pharmacy', verificationStatus: 'draft' });

    const owner = await login(email);
    expect(owner.body.portals.map((p) => p.key)).toEqual([`org:${org.id}`]);
    expect(owner.body.memberships[0]).toMatchObject({ role: 'org_admin', isOwner: true });

    const detail = await owner.get(`/api/organizations/${org.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.details.licenseNumber).toBe('DDA-555');
  });

  it('validates that the district belongs to the province', async () => {
    const payload = pharmacyPayload(uniqueEmail());
    payload.organization.address = { municipality: 'Pokhara', district: 'Kaski', province: 'Bagmati' };
    const res = await request(app).post('/api/organizations/register').send(payload);
    expect(res.status).toBe(400);
    expect(res.body.error.details.some((d) => d.path.endsWith('district'))).toBe(true);
  });

  it('isolates organizations: members of one cannot read or change another', async () => {
    const emailA = uniqueEmail('a');
    const emailB = uniqueEmail('b');
    const orgA = await registerOrg(app, pharmacyPayload(emailA));
    const orgB = await registerOrg(app, { ...pharmacyPayload(emailB), organization: { ...pharmacyPayload(emailB).organization, name: 'Other Pharmacy' } });
    const a = await login(emailA);

    expect((await a.get(`/api/organizations/${orgB.id}`)).status).toBe(403);
    expect((await a.patch(`/api/organizations/${orgB.id}/profile`).send({ description: 'hacked' })).status).toBe(403);
    expect((await a.get(`/api/organizations/${orgB.id}/staff`)).status).toBe(403);
    expect((await Organization.findById(orgB.id)).description).toBeUndefined();
    // Own organisation works.
    expect((await a.patch(`/api/organizations/${orgA.id}/profile`).send({ description: 'Open daily' })).status).toBe(200);
    // Public links must be real web addresses (a javascript: link must never reach a page).
    const contact = (website) => ({ contact: { phone: '+9779800000001', email: 'shop@example.test', website } });
    const bad = await a.patch(`/api/organizations/${orgA.id}/profile`).send(contact('javascript:alert(1)'));
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe('contact.website');
    expect((await a.patch(`/api/organizations/${orgA.id}/profile`).send(contact('https://pharmacy.example.org'))).status).toBe(200);
  });

  it('rejects hospital-only endpoints for a pharmacy', async () => {
    const email = uniqueEmail();
    const org = await registerOrg(app, pharmacyPayload(email));
    const owner = await login(email);
    const res = await owner.patch(`/api/organizations/${org.id}/hospital-details`).send({ services: ['X-ray'] });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('WRONG_ORG_TYPE');
  });

  it('invites staff by email; only the verified invitee can accept; permissions are enforced', async () => {
    const ownerEmail = uniqueEmail('owner');
    const org = await registerOrg(app, pharmacyPayload(ownerEmail));
    const owner = await login(ownerEmail);

    const staffUser = await createUser({ name: 'Gita Staff', emailVerified: true });
    const stranger = await createUser({ name: 'Stranger', emailVerified: true });

    const invite = await owner.post(`/api/organizations/${org.id}/staff/invitations`).send({ email: staffUser.email, role: 'staff' });
    expect(invite.status).toBe(201);
    expect(invite.body.data.permissions).toContain('pharmacy.inventory.view');
    const inviteEmail = await lastEmailTo(staffUser.email);
    expect(inviteEmail.subject).toMatch(/invited/i);

    // Someone else cannot accept an invitation addressed to another email.
    const strangerSession = await login(stranger.email);
    expect((await strangerSession.post(`/api/memberships/${invite.body.data.id}/accept`)).status).toBe(404);

    const staff = await login(staffUser.email);
    const invitations = await staff.get('/api/memberships/invitations');
    expect(invitations.body.data).toHaveLength(1);
    expect((await staff.post(`/api/memberships/${invite.body.data.id}/accept`)).status).toBe(200);

    // Staff can view the organisation but cannot manage staff or the profile.
    expect((await staff.get(`/api/organizations/${org.id}`)).status).toBe(200);
    expect((await staff.get(`/api/organizations/${org.id}/staff`)).status).toBe(403);
    expect((await staff.patch(`/api/organizations/${org.id}/profile`).send({ description: 'x' })).status).toBe(403);

    // Owner promotes, then removes, the staff member.
    const list = await owner.get(`/api/organizations/${org.id}/staff`);
    const staffMembership = list.body.data.find((m) => m.user?.email === staffUser.email);
    const promoted = await owner.patch(`/api/organizations/${org.id}/staff/${staffMembership.id}`).send({ role: 'pharmacist' });
    expect(promoted.body.data.permissions).toContain('pharmacy.orders.dispense');
    expect((await owner.delete(`/api/organizations/${org.id}/staff/${staffMembership.id}`)).status).toBe(204);
    expect((await staff.get(`/api/organizations/${org.id}`)).status).toBe(403);
  });

  it('protects the owner and keeps at least one administrator', async () => {
    const ownerEmail = uniqueEmail('owner');
    const org = await registerOrg(app, pharmacyPayload(ownerEmail));
    const owner = await login(ownerEmail);
    const list = await owner.get(`/api/organizations/${org.id}/staff`);
    const ownerMembership = list.body.data[0];
    expect((await owner.delete(`/api/organizations/${org.id}/staff/${ownerMembership.id}`)).status).toBe(403);
    expect((await owner.patch(`/api/organizations/${org.id}/staff/${ownerMembership.id}`).send({ role: 'staff' })).status).toBe(403);
  });

  it('requires location and documents before submitting for verification; accepts only real file types', async () => {
    const email = uniqueEmail();
    const org = await registerOrg(app, pharmacyPayload(email));
    const owner = await login(email);

    const early = await owner.post(`/api/organizations/${org.id}/submit-verification`);
    expect(early.status).toBe(400);
    expect(early.body.error.details.map((d) => d.path)).toEqual(expect.arrayContaining(['location', 'verificationDocuments']));

    // A text file renamed to .pdf is rejected by content sniffing.
    const fake = await owner.post(`/api/organizations/${org.id}/documents`).attach('file', Buffer.from('#!/bin/sh\necho hi'), 'licence.pdf');
    expect(fake.status).toBe(400);

    const upload = await owner.post(`/api/organizations/${org.id}/documents`).attach('file', PDF, 'licence.pdf');
    expect(upload.status).toBe(201);
    const fileUrl = upload.body.data.url;

    // Document is private: anonymous and outside users cannot download it.
    expect((await request(app).get(fileUrl)).status).toBe(401);
    const outsider = await login((await createUser()).email);
    expect((await outsider.get(fileUrl)).status).toBe(403);
    const download = await owner.get(fileUrl);
    expect(download.status).toBe(200);
    expect(download.headers['cache-control']).toContain('no-store');

    await owner.patch(`/api/organizations/${org.id}/profile`).send({ location: { lat: 27.7172, lng: 85.324 } });
    const submitted = await owner.post(`/api/organizations/${org.id}/submit-verification`);
    expect(submitted.status).toBe(200);
    expect(submitted.body.data.verificationStatus).toBe('pending');

    // Logo upload accepts images only and is publicly viewable.
    const logo = await owner.post(`/api/organizations/${org.id}/logo`).attach('file', PNG, 'logo.png');
    expect(logo.status).toBe(201);
    expect((await request(app).get(logo.body.data.logoUrl)).status).toBe(200);
  });

  it('lets an existing user register an organization and sends the account verification email on public registration', async () => {
    const email = uniqueEmail('owner');
    await registerOrg(app, pharmacyPayload(email));
    const message = await lastEmailTo(email);
    expect(tokenFromEmail(message)).toBeTruthy();

    const doctor = await createUser({ roles: ['patient'] });
    const session = await login(doctor.email);
    const res = await session.post('/api/organizations').send({
      organization: {
        type: 'hospital',
        name: 'Demo Community Hospital',
        registrationNumber: 'H-1',
        contact: { phone: '061-123456', email: 'h@example.test' },
        address: { municipality: 'Pokhara Metropolitan City', district: 'Kaski', province: 'Gandaki' },
      },
      hospital: { hospitalType: 'community' },
    });
    expect(res.status).toBe(201);
    const me = await session.get('/api/me');
    expect(me.body.data.portals.map((p) => p.key)).toEqual(['patient', `org:${res.body.data.id}`]);
  });
});
