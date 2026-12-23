/**
 * express-rate-limit store that keeps counters in MongoDB, so every API process shares one count
 * per client (the default memory store counts per process and forgets on restart).
 *
 * Client keys (IP addresses) are stored only as SHA-256 hashes. Each increment is one atomic
 * update: if the window has passed, the count starts again at 1.
 */
import crypto from 'node:crypto';
import { RateLimitCounter } from '../../modules/ratelimits/rateLimitCounter.model.js';

export class MongoRateLimitStore {
  constructor(name) {
    this.prefix = `${name}:`;
    this.localKeys = false;
    this.windowMs = 60_000;
  }

  init(options) {
    this.windowMs = options.windowMs;
  }

  id(key) {
    return this.prefix + crypto.createHash('sha256').update(String(key)).digest('hex');
  }

  async increment(key, attempt = 0) {
    const now = new Date();
    const fresh = new Date(now.getTime() + this.windowMs);
    const open = { $gt: ['$resetAt', now] };
    try {
      const doc = await RateLimitCounter.collection.findOneAndUpdate(
        { _id: this.id(key) },
        [{ $set: { hits: { $cond: [open, { $add: ['$hits', 1] }, 1] }, resetAt: { $cond: [open, '$resetAt', fresh] } } }],
        { upsert: true, returnDocument: 'after' },
      );
      return { totalHits: doc.hits, resetTime: doc.resetAt };
    } catch (err) {
      // Two first requests at once can both try to create the counter; the loser retries.
      if (err?.code === 11000 && attempt === 0) return this.increment(key, 1);
      throw err;
    }
  }

  async get(key) {
    const doc = await RateLimitCounter.collection.findOne({ _id: this.id(key), resetAt: { $gt: new Date() } });
    return doc ? { totalHits: doc.hits, resetTime: doc.resetAt } : undefined;
  }

  async decrement(key) {
    await RateLimitCounter.collection.updateOne({ _id: this.id(key), hits: { $gt: 0 } }, { $inc: { hits: -1 } });
  }

  async resetKey(key) {
    await RateLimitCounter.collection.deleteOne({ _id: this.id(key) });
  }

  async resetAll() {
    await RateLimitCounter.collection.deleteMany({ _id: { $regex: `^${this.prefix}` } });
  }
}
