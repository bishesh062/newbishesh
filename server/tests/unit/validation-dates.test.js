import { afterEach, describe, expect, it, vi } from 'vitest';
import { expiryCutoff, isoDateUpToToday, todayInDefaultZone } from '../../src/common/validation.js';
import { stockLevel } from '../../src/modules/inventory/inventory.service.js';
import { licenseExpired } from '../../src/modules/directory/directory.service.js';
import { articleSchema } from '../../src/modules/content/content.validators.js';
import { createExpenseSchema } from '../../src/modules/expenses/expenses.validators.js';

describe('dates that cannot be in the future', () => {
  afterEach(() => vi.useRealTimers());

  it("use Nepal's day, so today's date is accepted just after midnight in Nepal (still yesterday in UTC)", () => {
    vi.useFakeTimers({ now: new Date('2026-12-16T19:00:00Z'), toFake: ['Date'] }); // 00:45 on 17 December in Kathmandu
    expect(todayInDefaultZone()).toBe('2026-12-17');
    const schema = isoDateUpToToday();
    expect(schema.safeParse('2026-12-17').success).toBe(true);
    expect(schema.safeParse('2026-12-18').success).toBe(false);
    expect(schema.safeParse('2026-12-18').error.issues[0].message).toBe('The date cannot be in the future');
  });

  it('apply to health-content and expense dates', () => {
    vi.useFakeTimers({ now: new Date('2026-12-16T19:00:00Z'), toFake: ['Date'] });
    const article = {
      slug: 'synthetic-test-article',
      title: 'Synthetic test article',
      summary: 'Placeholder summary.',
      topic: 'hygiene',
      audience: ['general'],
      sections: [{ body: 'Placeholder text.' }],
      sources: [{ name: 'Synthetic source', url: 'https://example.org/source', date: '2026-12-17', dateType: 'published' }],
      lastVerifiedOn: '2026-12-17',
    };
    expect(articleSchema.safeParse(article).success).toBe(true);
    const tomorrow = articleSchema.safeParse({ ...article, lastVerifiedOn: '2026-12-18' });
    expect(tomorrow.success).toBe(false);
    expect(tomorrow.error.issues.map((i) => i.path.join('.'))).toEqual(['lastVerifiedOn']);
    expect(createExpenseSchema.safeParse({ category: 'medicines', amount: 100, date: '2026-12-17' }).success).toBe(true);
  });
});

describe('expiry dates follow Nepal\'s day, not UTC\'s', () => {
  const expiresOn = new Date('2026-12-17T00:00:00Z'); // "expires on 17 December"
  const item = { active: true, quantity: 5, lowStockThreshold: 1, expiresOn };

  it('switch over at midnight in Kathmandu (18:15 UTC the day before)', () => {
    const before = new Date('2026-12-16T18:14:00Z'); // 23:59 on 16 December in Kathmandu
    const after = new Date('2026-12-16T18:16:00Z'); // 00:01 on 17 December in Kathmandu
    expect(expiryCutoff(before).toISOString()).toBe('2026-12-16T00:00:00.000Z');
    expect(expiryCutoff(after).toISOString()).toBe('2026-12-17T00:00:00.000Z');
    expect(stockLevel(item, before)).not.toBe('expired');
    expect(stockLevel(item, after)).toBe('expired');
    expect(licenseExpired({ licenseExpiresOn: expiresOn }, before)).toBe(false);
    expect(licenseExpired({ licenseExpiresOn: expiresOn }, after)).toBe(true);
  });

  it('are still expired through the whole day in UTC terms (the old cut-over was 05:45 in Nepal)', () => {
    expect(stockLevel(item, new Date('2026-12-16T23:00:00Z'))).toBe('expired'); // 04:45 on 17 December in Kathmandu
  });
});
