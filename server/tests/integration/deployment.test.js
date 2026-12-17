/**
 * Deployment support: the generated API reference, the readiness check, serving the built web app
 * from the API, and the demonstration data used in development.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { anon, getApp, login, resetDatabase } from '../helpers.js';
import { buildApiRouter } from '../../src/routes.js';
import { buildOpenApiDocument, listRoutes } from '../../src/common/openapi.js';
import { serveClient } from '../../src/common/middleware/serveClient.js';
import { errorHandler } from '../../src/common/middleware/errorHandler.js';
import { WorkerHeartbeat } from '../../src/modules/jobs/workerHeartbeat.model.js';
import { DEMO_EMAIL_DOMAIN, isLocalMongoUri, removeDemoData, seedDemoData } from '../../src/seed/demoData.js';
import { User } from '../../src/modules/users/user.model.js';
import { Organization } from '../../src/modules/organizations/organization.model.js';
import { PractitionerProfile } from '../../src/modules/practitioners/practitionerProfile.model.js';
import { Medicine } from '../../src/modules/medicines/medicine.model.js';
import { InventoryItem } from '../../src/modules/inventory/inventory.model.js';
import { EmergencyContact } from '../../src/modules/emergency/emergencyContact.model.js';

describe('API reference (OpenAPI)', () => {
  it('documents every route the API serves, with the sign-in and role each one needs', async () => {
    const router = buildApiRouter();
    const doc = buildOpenApiDocument(router, { title: 'Test', version: '0' });
    const routes = listRoutes(router);
    expect(routes.length).toBeGreaterThan(150);
    for (const r of routes) {
      const p = r.path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
      expect(doc.paths[p]?.[r.method], `${r.method} ${p}`).toBeDefined();
    }
    const op = (method, p) => doc.paths[p][method];
    expect(op('post', '/auth/login')).toMatchObject({ security: [], description: 'Public.' });
    expect(op('post', '/auth/login').requestBody.content['application/json'].schema.required).toEqual(['email', 'password']);
    expect(op('post', '/symptoms/assess').security).toEqual([{ bearerAuth: [] }, {}]);
    expect(op('patch', '/admin/users/{id}/status')['x-roles']).toEqual(['super_admin']);
    expect(op('get', '/patients/me/appointments')['x-roles']).toEqual(['patient']);
    expect(op('post', '/organizations/{orgId}/inventory').description).toMatch(/pharmacy.*permission `pharmacy\.inventory\.manage`/);
    expect(op('post', '/doctors/me/credentials').requestBody.content['multipart/form-data'].schema.required).toEqual(['file']);
    // Nothing that needs sign-in is described as public.
    for (const [p, methods] of Object.entries(doc.paths)) {
      for (const [m, o] of Object.entries(methods)) {
        if (p.startsWith('/admin') || p.startsWith('/patients/me') || p.startsWith('/doctors/me') || p.startsWith('/expenses')) {
          expect(o.security, `${m} ${p}`).toEqual([{ bearerAuth: [] }]);
        }
      }
    }
  });

  it('serves the reference at /api/openapi.json and /api/docs outside production', async () => {
    const http = await anon();
    const json = await http.get('/api/openapi.json');
    expect(json.status).toBe(200);
    expect(json.body.openapi).toBe('3.1.0');
    const ui = await http.get('/api/docs/');
    expect(ui.status).toBe(200);
    expect(ui.text).toContain('swagger-ui');
  });
});

describe('Health checks', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('reports ready only when the database answers and a worker has reported in', async () => {
    const http = await anon();
    expect((await http.get('/api/health')).body).toMatchObject({ status: 'ok', database: 'up' });
    const notReady = await http.get('/api/health/ready');
    expect(notReady.status).toBe(503);
    expect(notReady.body).toMatchObject({ status: 'not_ready', database: 'up', worker: 'down' });
    await WorkerHeartbeat.create({ workerId: 'test-worker', lastTickAt: new Date() });
    expect((await http.get('/api/health/ready')).body).toMatchObject({ status: 'ready', database: 'up', worker: 'up' });
    await WorkerHeartbeat.updateOne({ workerId: 'test-worker' }, { lastTickAt: new Date(Date.now() - 10 * 60_000) });
    expect((await http.get('/api/health/ready')).status).toBe(503);
  });
});

describe('Serving the built web app', () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'client-dist-'));
  fs.mkdirSync(path.join(dist, 'assets'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>Synthetic app</title><div id="root"></div>');
  fs.writeFileSync(path.join(dist, 'assets', 'index-abc123.js'), 'console.log(1)');
  fs.writeFileSync(path.join(dist, 'sw.js'), 'self.addEventListener("push", () => {})');
  const app = express();
  app.use('/api', (req, res) => res.status(404).json({ error: { code: 'NOT_FOUND' } }));
  app.use(serveClient(dist));
  app.use((req, res) => res.status(404).end());
  app.use(errorHandler); // the app's own error handler, as in app.js

  it('serves pages, caches hashed assets for a year and never caches index.html', async () => {
    const page = await request(app).get('/patient/appointments');
    expect(page.status).toBe(200);
    expect(page.text).toContain('Synthetic app');
    expect(page.headers['cache-control']).toBe('no-cache');
    expect(page.headers['content-security-policy']).toContain('img-src \'self\' data: blob: https://tile.openstreetmap.org');
    const asset = await request(app).get('/assets/index-abc123.js');
    expect(asset.headers['cache-control']).toMatch(/max-age=31536000.*immutable/);
    expect((await request(app).get('/sw.js')).headers['cache-control']).toBe('no-cache');
    expect((await request(app).get('/assets/missing.js')).status).toBe(404);
    expect((await request(app).get('/missing.png')).status).toBe(404);
    expect((await request(app).get('/api/unknown')).body.error.code).toBe('NOT_FOUND');
  });

  it('allows map tiles only from the configured origin', async () => {
    const custom = express().use(serveClient(dist, { tileOrigin: 'https://tiles.example.com' }));
    const csp = (await request(custom).get('/')).headers['content-security-policy'];
    expect(csp).toContain("img-src 'self' data: blob: https://tiles.example.com;");
    expect(csp).not.toContain('openstreetmap');
  });

  it('refuses to start without a build', () => {
    expect(() => serveClient(path.join(dist, 'nope'))).toThrow(/npm run build/);
  });
});

describe('Demonstration data (npm run seed)', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('marks everything as demo data, invents no phone numbers, emergency contacts or admins, and shows no "verified" claim', async () => {
    const result = await seedDemoData({ password: 'Synthetic-Seed-Passw0rd' });
    expect(result.accounts.length).toBe(6);
    const users = await User.find().lean();
    expect(users.every((u) => u.isSeedData && u.email.endsWith(`@${DEMO_EMAIL_DOMAIN}`))).toBe(true);
    expect(users.some((u) => u.roles.includes('super_admin'))).toBe(false);
    expect(await EmergencyContact.countDocuments()).toBe(0);
    const orgs = await Organization.find().lean();
    expect(orgs.every((o) => o.isSeedData && o.name.startsWith('Demo ') && !o.contact?.phone && !o.contact?.emergencyPhone)).toBe(true);
    expect(await PractitionerProfile.countDocuments({ isSeedData: false })).toBe(0);
    const medicines = await Medicine.find().lean();
    expect(medicines.every((m) => m.isSeedData && m.sources.length === 1 && /not been checked/.test(m.description))).toBe(true);
    expect(await InventoryItem.countDocuments({ isSeedData: false })).toBe(0);

    // The public API labels it, and a demo account can sign in with the given password.
    const http = await anon();
    const hospitals = (await http.get('/api/hospitals')).body.data;
    expect(hospitals.length).toBe(2);
    expect(hospitals.every((h) => h.isDemoData)).toBe(true);
    expect((await http.get('/api/doctors')).body.data.every((d) => d.isDemoData)).toBe(true);
    const doctor = await login(`doctor1@${DEMO_EMAIL_DOMAIN}`, 'Synthetic-Seed-Passw0rd');
    expect(doctor.body.user.roles).toEqual(['doctor']);

    await expect(seedDemoData({ password: 'x' })).rejects.toThrow(/already exists/);
    expect(await removeDemoData()).toEqual({ users: 6, organizations: 3, medicines: 6 });
    for (const model of [User, Organization, PractitionerProfile, Medicine, InventoryItem]) expect(await model.countDocuments()).toBe(0);
  });

  it('removing demo data leaves real records alone', async () => {
    const real = await User.create({ name: 'Synthetic Real User', email: 'real@example.test', passwordHash: 'x', roles: ['patient'] });
    await seedDemoData({ password: 'Synthetic-Seed-Passw0rd' });
    await removeDemoData();
    expect(await User.findById(real._id)).not.toBeNull();
  });

  it('treats only this machine as a local database', () => {
    expect(isLocalMongoUri('mongodb://127.0.0.1:27017/dev')).toBe(true);
    expect(isLocalMongoUri('mongodb://localhost/dev')).toBe(true);
    expect(isLocalMongoUri('mongodb+srv://user:pass@cluster0.example.mongodb.net/prod')).toBe(false);
    expect(isLocalMongoUri('not a uri')).toBe(false);
  });
});
