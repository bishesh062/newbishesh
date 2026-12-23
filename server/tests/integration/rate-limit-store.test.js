import express from 'express';
import request from 'supertest';
import { rateLimit } from 'express-rate-limit';
import { beforeEach, describe, expect, it } from 'vitest';
import { getApp, resetDatabase } from '../helpers.js';
import { MongoRateLimitStore } from '../../src/common/middleware/rateLimitStore.js';
import { RateLimitCounter } from '../../src/modules/ratelimits/rateLimitCounter.model.js';

function appWith(store, limit = 2) {
  return express()
    .set('trust proxy', 1)
    .use(rateLimit({ windowMs: 60_000, limit, store, passOnStoreError: true, logger: { warn() {}, error() {} }, standardHeaders: 'draft-8', legacyHeaders: false }))
    .get('/', (req, res) => res.send('ok'));
}

describe('Rate-limit counters in MongoDB', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('counts per client across separate processes, and blocks over the limit', async () => {
    // Two app instances with their own store objects stand in for two API processes.
    const a = appWith(new MongoRateLimitStore('test'));
    const b = appWith(new MongoRateLimitStore('test'));
    expect((await request(a).get('/').set('X-Forwarded-For', '203.0.113.7')).status).toBe(200);
    expect((await request(b).get('/').set('X-Forwarded-For', '203.0.113.7')).status).toBe(200);
    expect((await request(a).get('/').set('X-Forwarded-For', '203.0.113.7')).status).toBe(429);
    expect((await request(b).get('/').set('X-Forwarded-For', '198.51.100.9')).status).toBe(200); // another client

    const docs = await RateLimitCounter.find().lean();
    expect(docs).toHaveLength(2);
    expect(JSON.stringify(docs)).not.toContain('203.0.113.7'); // client addresses are hashed
    expect(docs.every((d) => d._id.startsWith('test:') && d.resetAt > new Date())).toBe(true);
  });

  it('starts a new window once the old one has passed, and supports decrement and reset', async () => {
    const store = new MongoRateLimitStore('w');
    store.init({ windowMs: 60_000 });
    expect((await store.increment('k')).totalHits).toBe(1);
    expect((await store.increment('k')).totalHits).toBe(2);
    await store.decrement('k');
    expect((await store.get('k')).totalHits).toBe(1);
    await RateLimitCounter.updateOne({ _id: store.id('k') }, { $set: { resetAt: new Date(Date.now() - 1000) } });
    expect(await store.get('k')).toBeUndefined();
    const fresh = await store.increment('k');
    expect(fresh.totalHits).toBe(1);
    expect(fresh.resetTime.getTime()).toBeGreaterThan(Date.now() + 50_000);
    await store.resetKey('k');
    expect(await RateLimitCounter.countDocuments()).toBe(0);
  });

  it('handles simultaneous first requests without losing a hit', async () => {
    const store = new MongoRateLimitStore('race');
    store.init({ windowMs: 60_000 });
    await Promise.all(Array.from({ length: 10 }, () => store.increment('same')));
    expect((await store.get('same')).totalHits).toBe(10);
  });

  it('lets requests through when the store fails', async () => {
    const broken = new MongoRateLimitStore('broken');
    broken.increment = async () => {
      throw new Error('database unreachable');
    };
    expect((await request(appWith(broken, 1)).get('/')).status).toBe(200);
    expect((await request(appWith(broken, 1)).get('/')).status).toBe(200);
  });
});
