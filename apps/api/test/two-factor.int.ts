import { beforeAll, describe, expect, it } from 'vitest';
import { codeAt, stepAt } from '../src/core/totp.js';
import { SETTING_DEFAULTS, SettingsStore } from '../src/core/settings.store.js';
import { boot, PASSWORD, type Client, type Ctx } from './harness.js';

let ctx: Ctx; let root: Client;
beforeAll(async () => { ctx = await boot(); root = await ctx.as('super_admin', 'admin'); });

type Person = Client & { email: string };
const code = (secret: string, offset = 0) => codeAt(secret, stepAt() + offset);
const wrong = (secret: string) => { const live = [-2, -1, 0, 1, 2].map((n) => code(secret, n)); return ['000000', '111111', '222222', '333333', '444444', '555555'].find((c) => !live.includes(c))!; };
/** Lets the same thirty seconds be used again, as if time had passed. */
const later = (id: string) => ctx.db.user.update({ where: { id }, data: { totpLastStep: 0 } });
async function enrol(p: Person) {
  const { secret } = await p.post('/auth/two-factor/setup', { password: PASSWORD });
  const { recoveryCodes } = await p.post('/auth/two-factor/enable', { code: code(secret) });
  await later(p.id);
  return { secret: secret as string, recoveryCodes: recoveryCodes as string[] };
}
const policy = (requireTwoFactor: boolean) => ctx.app.get(SettingsStore).set('security', { ...SETTING_DEFAULTS.security, requireTwoFactor }, root.id);

describe('turning it on', () => {
  it('needs the password, then a working code, and ends other sessions', async () => {
    const p = await ctx.as('accountant'); const other = (await ctx.login(p.email)).body.data.accessToken as string;
    await p.post('/auth/two-factor/setup', { password: 'not-it' }, 400);
    await p.post('/auth/two-factor/enable', { code: '123456' }, 409);
    const { secret, uri } = await p.post('/auth/two-factor/setup', { password: PASSWORD });
    expect(uri).toContain(secret);
    await p.post('/auth/two-factor/enable', { code: wrong(secret) }, 400);
    expect((await ctx.login(p.email)).status).toBe(200); // not on until proven
    const { recoveryCodes } = await p.post('/auth/two-factor/enable', { code: code(secret) });
    expect(new Set(recoveryCodes).size).toBe(10);
    expect((await p.get('/auth/me')).twoFactor).toEqual({ enabled: true, required: false, recoveryCodesLeft: 10 });
    await ctx.client(p.id, other).get('/auth/me', undefined, 401);
  });
  it('stores the secret encrypted and the recovery codes hashed, and shows neither again', async () => {
    const p = await ctx.as('accountant'); const { secret, recoveryCodes } = await enrol(p);
    const row = JSON.stringify(await ctx.db.user.findUniqueOrThrow({ where: { id: p.id }, include: { recoveryCodes: true } }));
    expect(row).not.toContain(secret);
    for (const c of recoveryCodes) expect(row.toUpperCase()).not.toContain(c.replaceAll('-', '').toUpperCase());
    expect(JSON.stringify([await root.get('/users?pageSize=100'), await root.get('/audit-logs?pageSize=100'), await p.get('/auth/me')])).not.toMatch(/totpSecret|totpPending|codeHash/);
  });
});

describe('signing in', () => {
  it('gives nothing for the password alone', async () => {
    const p = await ctx.as('accountant'); await enrol(p); const before = await ctx.db.session.count({ where: { userId: p.id } });
    const r = await ctx.login(p.email);
    expect([r.status, r.body.error.code, r.headers['set-cookie']]).toEqual([401, 'TWO_FACTOR_REQUIRED', undefined]);
    expect(await ctx.db.session.count({ where: { userId: p.id } })).toBe(before);
  });
  it('does not reveal that two-factor is on to someone without the password', async () => {
    const p = await ctx.as('accountant'); const { secret } = await enrol(p);
    for (const c of [undefined, code(secret)]) expect((await ctx.login(p.email, 'wrong', c)).body.error.code).toBe('BAD_CREDENTIALS');
  });
  it('accepts a code once, even when it is sent twice together', async () => {
    const p = await ctx.as('accountant'); const { secret } = await enrol(p); const c = code(secret);
    const both = await Promise.all([ctx.login(p.email, PASSWORD, c), ctx.login(p.email, PASSWORD, c)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 401]);
    expect((await ctx.login(p.email, PASSWORD, c)).body.error.code).toBe('BAD_CODE');
  });
  it('accepts each recovery code once, however it is typed, and records it', async () => {
    const p = await ctx.as('accountant'); const { recoveryCodes: [a, b] } = await enrol(p);
    expect((await ctx.login(p.email, PASSWORD, ` ${a!.toUpperCase().replaceAll('-', ' ')} `)).status).toBe(200);
    expect((await ctx.login(p.email, PASSWORD, a)).status).toBe(401);
    expect((await ctx.login(p.email, PASSWORD, b)).status).toBe(200);
    expect(await ctx.db.activityLog.count({ where: { userId: p.id, action: 'two_factor.recovery_used' } })).toBe(2);
    expect((await p.get('/auth/me')).twoFactor.recoveryCodesLeft).toBe(8);
  });
  it('locks after five wrong codes, even with the right password each time', async () => {
    const p = await ctx.as('accountant'); const { secret } = await enrol(p);
    for (let i = 0; i < 5; i++) { expect((await ctx.login(p.email, PASSWORD, wrong(secret))).body.error.code).toBe('BAD_CODE'); await ctx.login(p.email); }
    expect((await ctx.login(p.email, PASSWORD, code(secret))).status).toBe(423);
    expect(await ctx.db.loginEvent.count({ where: { userId: p.id, reason: 'Wrong sign-in code' } })).toBe(5);
  });
  it('does not let a burst of guesses past the lock', async () => {
    const p = await ctx.as('accountant'); const { secret } = await enrol(p); const bad = wrong(secret);
    const rs = await Promise.all(Array.from({ length: 20 }, () => ctx.login(p.email, PASSWORD, bad)));
    expect(rs.filter((r) => r.body.error.code === 'BAD_CODE').length).toBeLessThanOrEqual(5);
    expect((await ctx.login(p.email, PASSWORD, code(secret))).status).toBe(423);
  });
});

describe('changing it', () => {
  it('moves to a new phone only with a current code, and keeps the old one working until then', async () => {
    const p = await ctx.as('accountant'); const { secret: old } = await enrol(p);
    await p.post('/auth/two-factor/setup', { password: PASSWORD }, 400);
    await p.post('/auth/two-factor/setup', { password: PASSWORD, code: wrong(old) }, 400);
    const { secret: next } = await p.post('/auth/two-factor/setup', { password: PASSWORD, code: code(old) }); await later(p.id);
    expect((await ctx.login(p.email, PASSWORD, code(old))).status).toBe(200);
    await p.post('/auth/two-factor/enable', { code: code(next) }); await later(p.id);
    expect((await ctx.login(p.email, PASSWORD, code(old))).status).toBe(401);
    expect((await ctx.login(p.email, PASSWORD, code(next))).status).toBe(200);
  });
  it('replaces recovery codes, and turns off, only with password and code', async () => {
    const p = await ctx.as('accountant'); const { secret, recoveryCodes: [first] } = await enrol(p);
    await p.post('/auth/two-factor/recovery-codes', { password: 'not-it', code: code(secret) }, 400);
    await p.post('/auth/two-factor/recovery-codes', { password: PASSWORD, code: code(secret) }); await later(p.id);
    expect((await ctx.login(p.email, PASSWORD, first)).status).toBe(401);
    await p.post('/auth/two-factor/disable', { password: PASSWORD, code: wrong(secret) }, 400);
    await p.post('/auth/two-factor/disable', { password: PASSWORD, code: code(secret) });
    expect((await ctx.login(p.email)).status).toBe(200);
  });
  it('survives a password reset, so a password link alone cannot take over an account', async () => {
    const p = await ctx.as('accountant'); await enrol(p);
    const { setupUrl } = await root.post(`/users/${p.id}/reset-link`);
    await root.post('/auth/reset-password', { token: new URL(setupUrl).searchParams.get('token'), password: 'Another-Phrase-42' });
    expect((await ctx.login(p.email, 'Another-Phrase-42')).body.error.code).toBe('TWO_FACTOR_REQUIRED');
  });
});

describe('administrators', () => {
  it('can reset it for someone who lost their phone, which is logged and signs them out', async () => {
    const p = await ctx.as('accountant'); await enrol(p);
    await root.post(`/users/${p.id}/reset-two-factor`);
    await p.get('/auth/me', undefined, 401);
    expect((await ctx.login(p.email)).status).toBe(200);
    expect(await ctx.db.activityLog.count({ where: { userId: root.id, action: 'two_factor.reset', entityId: p.id } })).toBe(1);
    expect(await ctx.db.recoveryCode.count({ where: { userId: p.id } })).toBe(0);
    await root.post(`/users/${p.id}/reset-two-factor`, undefined, 409);
  });
  it('cannot reset their own, and nobody else can reset anyone’s', async () => {
    await root.post(`/users/${root.id}/reset-two-factor`, undefined, 403);
    const p = await ctx.as('accountant'); await enrol(p); const partner = await ctx.as('partner');
    await partner.post(`/users/${p.id}/reset-two-factor`, undefined, 403);
  });
});

describe('when the firm requires it', () => {
  it('is required on a new installation', () => { expect(SETTING_DEFAULTS.security.requireTwoFactor).toBe(true); });
  it('opens nothing but setup until it is on, and it cannot be turned off', async () => {
    const p = await ctx.as('managing_partner');
    await policy(true);
    try {
      for (const path of ['/clients', '/invoices', '/dashboard', '/users/directory', '/auth/sessions']) expect((await p.get(path, undefined, 403)).code).toBe('TWO_FACTOR_SETUP_REQUIRED');
      expect((await p.get('/auth/me')).twoFactor).toMatchObject({ enabled: false, required: true });
      const { secret } = await enrol(p);
      await p.get('/clients');
      await p.post('/auth/two-factor/disable', { password: PASSWORD, code: code(secret) }, 409);
    } finally { await policy(false); }
  });
});
