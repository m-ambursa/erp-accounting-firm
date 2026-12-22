import { describe, expect, it } from 'vitest';
import { base32, codeAt, fromBase32, matchStep, newSecret, setupUri, stepAt } from './totp.js';

/** The published SHA-1 test secret from RFC 6238. */
const secret = base32(Buffer.from('12345678901234567890'));

describe('one-time codes', () => {
  it.each([[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']])('matches RFC 6238 at %i seconds', (seconds, code) => {
    expect(codeAt(secret, stepAt(seconds * 1000))).toBe(code);
  });
  it('writes and reads base32', () => {
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    for (const n of [1, 2, 3, 4, 5, 10, 20]) { const b = Buffer.from(Array.from({ length: n }, (_, i) => (i * 73 + 201) % 256)); expect(fromBase32(base32(b))).toEqual(b); }
    expect(newSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });
  it('allows a clock one step out, and no more', () => {
    expect([-2, -1, 0, 1, 2].map((n) => matchStep(secret, codeAt(secret, 1000 + n), 1000))).toEqual([null, 999, 1000, 1001, null]);
    expect(matchStep(secret, '12345', 1000)).toBeNull();
  });
  it('describes itself to an authenticator app', () => {
    const u = new URL(setupUri('AM Ambursa & Co', 'a@b.co', secret));
    expect(decodeURIComponent(u.pathname)).toContain('AM Ambursa & Co:a@b.co');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ secret, issuer: 'AM Ambursa & Co', digits: '6', period: '30' });
  });
});
