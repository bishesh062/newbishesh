import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, codeAt, generateSecret, otpauthUri, stepAt, verifyCode } from '../../src/modules/auth/totp.js';

// RFC 6238 appendix B: SHA-1 secret "12345678901234567890"; the RFC lists 8 digits, apps use the last 6.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('TOTP (RFC 6238)', () => {
  it('matches the RFC test vectors', () => {
    expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']]) {
      expect(codeAt(RFC_SECRET, stepAt(seconds * 1000))).toBe(code);
    }
  });

  it('round-trips base32 and makes 160-bit secrets', () => {
    const bytes = Buffer.from([0, 1, 2, 250, 255, 7, 9]);
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
    expect(base32Decode('gezd gnbv-gy3t')).toEqual(base32Decode('GEZDGNBVGY3T'));
    expect(() => base32Decode('GEZ1')).toThrow();
    const s = generateSecret();
    expect(base32Decode(s)).toHaveLength(20);
    expect(generateSecret()).not.toBe(s);
  });

  it('accepts the current code and one step either side, and nothing else', () => {
    const now = 1_700_000_000_000;
    const step = stepAt(now);
    expect(verifyCode(RFC_SECRET, codeAt(RFC_SECRET, step), { now })).toBe(step);
    expect(verifyCode(RFC_SECRET, codeAt(RFC_SECRET, step - 1), { now })).toBe(step - 1);
    expect(verifyCode(RFC_SECRET, codeAt(RFC_SECRET, step + 1), { now })).toBe(step + 1);
    expect(verifyCode(RFC_SECRET, codeAt(RFC_SECRET, step - 2), { now })).toBeNull();
    expect(verifyCode(RFC_SECRET, ` ${codeAt(RFC_SECRET, step).slice(0, 3)} ${codeAt(RFC_SECRET, step).slice(3)} `, { now })).toBe(step);
    for (const bad of ['', '12345', '1234567', 'abcdef', null, undefined]) expect(verifyCode(RFC_SECRET, bad, { now })).toBeNull();
  });

  it('builds the otpauth address authenticator apps read', () => {
    const uri = otpauthUri({ issuer: 'Sahayog Health', account: 'a@example.test', secret: 'ABC' });
    expect(uri).toBe('otpauth://totp/Sahayog%20Health%3Aa%40example.test?secret=ABC&issuer=Sahayog+Health&algorithm=SHA1&digits=6&period=30');
  });
});
