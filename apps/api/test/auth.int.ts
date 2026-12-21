import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { boot, PASSWORD, UI, type Client, type Ctx } from './harness.js';

let ctx: Ctx; let root: Client;
const cookie = (r: request.Response) => (r.headers['set-cookie'] as unknown as string[] | undefined)?.find((c) => c.startsWith('ap_refresh='))?.split(';')[0] ?? '';
const refresh = (c: string, headers: object = UI) => request(ctx.http).post('/api/v1/auth/refresh').set({ cookie: c, ...headers }).send();
const age = (id: string) => ctx.db.session.updateMany({ where: { userId: id }, data: { lastUsedAt: new Date(Date.now() - 120_000) } });

beforeAll(async () => { ctx = await boot(); root = await ctx.as('super_admin', 'root'); });

describe('signing in', () => {
  it('gives an access token in the body and the refresh token only in a protected cookie', async () => {
    const u = await ctx.as('accountant');
    const r = await ctx.login(u.email);
    expect(r.status).toBe(200);
    const set = (r.headers['set-cookie'] as unknown as string[]).join();
    expect(set).toMatch(/HttpOnly/i); expect(set).toMatch(/SameSite=Strict/i); expect(set).toMatch(/Path=\/api\/v1\/auth/);
    expect(JSON.stringify(r.body)).not.toContain(cookie(r).split('=')[1]);
  });
  it('gives the same answer for an unknown email and a wrong password', async () => {
    const u = await ctx.as('accountant');
    const [a, b] = [await ctx.login('nobody@test.local'), await ctx.login(u.email, 'wrong')];
    expect([a.status, b.status]).toEqual([401, 401]);
    expect(a.body.error.message).toBe(b.body.error.message);
  });
  it('locks the account after five failures, even for the right password, and records each attempt', async () => {
    const u = await ctx.as('accountant');
    for (let i = 0; i < 5; i++) await ctx.login(u.email, 'wrong');
    expect((await ctx.login(u.email)).status).toBe(423);
    expect(await ctx.db.loginEvent.count({ where: { userId: u.id, success: false } })).toBe(6);
  });
  it('stores passwords as argon2id and tokens as hashes', async () => {
    const u = await ctx.as('accountant');
    const c = cookie(await ctx.login(u.email)).split('=')[1]!;
    const row = await ctx.db.user.findUniqueOrThrow({ where: { id: u.id }, include: { sessions: true } });
    expect(row.passwordHash).toMatch(/^\$argon2id\$/);
    expect(row.sessions.map((s) => s.tokenHash)).not.toContain(c);
  });
});

describe('refresh tokens', () => {
  it('rotates on every use and ends the session when a spent token comes back', async () => {
    const u = await ctx.as('accountant');
    const first = cookie(await ctx.login(u.email));
    const r = await refresh(first);
    expect(r.status).toBe(200);
    const second = cookie(r);
    expect(second).not.toBe(first);
    await age(u.id);
    expect((await refresh(first)).status).toBe(401);
    expect((await refresh(second)).status).toBe(401);
    expect(await ctx.db.activityLog.count({ where: { action: 'session.reuse_detected', userId: u.id } })).toBe(1);
  });
  it('treats two tabs refreshing together as a race, not theft', async () => {
    const u = await ctx.as('accountant');
    const c = cookie(await ctx.login(u.email));
    const rs = await Promise.all([refresh(c), refresh(c)]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await refresh(cookie(rs.find((r) => r.status === 200)!))).status).toBe(200);
  });
  it('refuses a request without the app header, which another site cannot send', async () => {
    const u = await ctx.as('accountant');
    const r = await refresh(cookie(await ctx.login(u.email)), {});
    expect(r.status).toBeGreaterThanOrEqual(400); expect(r.status).toBeLessThan(500);
  });
  it('sign-out ends the session at once, including the access token', async () => {
    const u = await ctx.as('accountant');
    const l = await ctx.login(u.email);
    const c = ctx.client(u.id, l.body.data.accessToken);
    await c.get('/auth/me');
    await request(ctx.http).post('/api/v1/auth/logout').set({ cookie: cookie(l), ...UI }).send().expect(200);
    await c.get('/auth/me', undefined, 401);
    expect((await refresh(cookie(l))).status).toBe(401);
  });
});

describe('accounts', () => {
  it('suspending someone ends their access immediately', async () => {
    const u = await ctx.as('accountant');
    await root.patch(`/users/${u.id}`, { status: 'SUSPENDED' });
    await u.get('/auth/me', undefined, 401);
    expect((await ctx.login(u.email)).status).toBe(401);
  });
  it('a new user chooses a password through a single-use link', async () => {
    const role = await ctx.db.role.findUniqueOrThrow({ where: { key: 'auditor' } });
    const { setupUrl } = await root.post('/users', { email: 'new@test.local', firstName: 'New', lastName: 'Person', roleIds: [role.id] });
    const token = new URL(setupUrl).searchParams.get('token')!;
    const reset = (password: string) => request(ctx.http).post('/api/v1/auth/reset-password').send({ token, password });
    expect((await reset('short')).status).toBe(422);
    expect((await reset(PASSWORD)).status).toBe(200);
    expect((await reset(PASSWORD)).status).toBe(400);
    expect((await ctx.login('new@test.local')).status).toBe(200);
  });
  it('a reset link signs out every session', async () => {
    const u = await ctx.as('accountant');
    const url = await ctx.app.get(AuthService).issueResetLink(u.id, 1);
    await request(ctx.http).post('/api/v1/auth/reset-password').send({ token: new URL(url).searchParams.get('token'), password: 'Another-Pass-77' }).expect(200);
    await u.get('/auth/me', undefined, 401);
  });
  it('blocks everything but the password change while one is required', async () => {
    const u = await ctx.as('managing_partner');
    await ctx.db.user.update({ where: { id: u.id }, data: { mustChangePassword: true } });
    expect((await u.get('/clients', undefined, 403)).code).toBe('PASSWORD_CHANGE_REQUIRED');
    await u.post('/auth/change-password', { currentPassword: 'nope', newPassword: 'Brand-New-Pass-1' }, 400);
    await u.post('/auth/change-password', { currentPassword: PASSWORD, newPassword: 'Brand-New-Pass-1' });
    await u.get('/clients');
  });
  it('forgot-password does not reveal whether an account exists', async () => {
    for (const email of ['nobody@test.local', root.id ? 'root@test.local' : '']) expect((await request(ctx.http).post('/api/v1/auth/forgot-password').send({ email })).status).toBe(200);
  });
});
