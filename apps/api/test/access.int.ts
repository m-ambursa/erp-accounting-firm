import { Reflector } from '@nestjs/core';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { openApi } from '../src/setup.js';
import { books, boot, d, newClient, type Client, type Ctx } from './harness.js';

let ctx: Ctx;
const p = {} as Record<string, Client>;
let mine: any, other: any, eng: any, otherEng: any;

beforeAll(async () => {
  ctx = await boot();
  for (const r of ['super_admin', 'managing_partner', 'partner', 'finance_manager', 'senior_accountant', 'accountant', 'auditor', 'tax_consultant', 'hr_manager', 'admin_officer', 'readonly_auditor']) p[r] = await ctx.as(r);
  await books(ctx, p.finance_manager!);
  const mp = p.managing_partner!;
  mine = await mp.post('/clients', newClient('Assigned Ltd')); other = await mp.post('/clients', newClient('Unassigned Ltd'));
  const e = (clientId: string) => ({ clientId, name: 'Work', serviceType: 'BOOKKEEPING', partnerId: p.partner!.id, startDate: d(-30), endDate: d(60), feeAmount: 500_000, status: 'ACTIVE' });
  eng = await mp.post('/engagements', e(mine.id)); otherEng = await mp.post('/engagements', e(other.id));
  await mp.put(`/engagements/${eng.id}/members`, { userId: p.accountant!.id, billRate: 5000 });
});

describe('every route', () => {
  it('is closed to visitors unless it is meant to be public', async () => {
    const open = new Set(['/api/v1/health', '/api/v1/settings/branding', '/api/v1/auth/login', '/api/v1/auth/refresh', '/api/v1/auth/logout', '/api/v1/auth/forgot-password', '/api/v1/auth/reset-password']);
    const paths = Object.entries(openApi(ctx.app).paths).flatMap(([path, ops]) => Object.keys(ops as object).map((m) => [m, path] as const)).filter(([, path]) => !open.has(path));
    expect(paths.length).toBeGreaterThan(200);
    const rs = await Promise.all(paths.map(async ([m, path]) => [m, path, (await (request(ctx.http) as any)[m](path.replace(/\{\w+\}/g, '00000000-0000-4000-8000-000000000000'))).status]));
    expect(rs.filter((r) => r[2] !== 401)).toEqual([]);
    expect(ctx.app.get(Reflector)).toBeDefined();
  });
  it('refuses a forged token', async () => { await ctx.client('x', `${p.accountant!.token.slice(0, -4)}AAAA`).get('/clients', undefined, 401); });
});

describe('role limits', () => {
  const cases: [role: string, path: string, allowed: boolean][] = [
    ['super_admin', '/users', true], ['super_admin', '/audit-logs', true], ['super_admin', '/accounting/journals', false], ['super_admin', '/invoices', false], ['super_admin', '/payroll', false], ['super_admin', '/employees', false], ['super_admin', '/ledger/trial-balance', false], ['super_admin', '/reports/profit-and-loss', false],
    ['managing_partner', '/payroll', true], ['partner', '/payroll', false], ['partner', '/employees', false], ['finance_manager', '/accounting/journals', true], ['finance_manager', '/employees', false], ['finance_manager', '/users', false],
    ['hr_manager', '/employees', true], ['hr_manager', '/payroll', true], ['hr_manager', '/invoices', false], ['hr_manager', '/clients', false], ['auditor', '/audits', true], ['auditor', '/invoices', false], ['auditor', '/tax/records', false],
    ['tax_consultant', '/tax/records', true], ['tax_consultant', '/accounting/journals', false], ['admin_officer', '/clients', true], ['admin_officer', '/invoices', false], ['admin_officer', '/bills', false], ['readonly_auditor', '/accounting/journals', true], ['readonly_auditor', '/employees', false], ['accountant', '/audit-logs', false],
  ];
  it.each(cases)('%s, %s: %s', async (role, path, allowed) => { await p[role]!.get(path, undefined, allowed ? 200 : 403); });
  it('the read-only auditor cannot write anything', async () => {
    const r = p.readonly_auditor!;
    await r.post('/clients', newClient('X'), 403); await r.post('/accounting/journals', {}, 403); await r.post('/invoices', {}, 403); await r.post('/expenses', {}, 403);
  });
  it('someone who manages users cannot hand out rights they do not have', async () => {
    const roles = await ctx.db.role.findMany();
    const permission = await ctx.db.permission.findUniqueOrThrow({ where: { key: 'admin.users' } });
    await ctx.db.role.create({ data: { key: 'user_admin', name: 'User admin', permissions: { create: { permissionId: permission.id } } } });
    const ua = await ctx.as('user_admin');
    await ua.patch(`/users/${ua.id}`, { roleIds: [roles.find((r) => r.key === 'managing_partner')!.id] }, 403);
  });
  it('changing a role takes effect on the next request', async () => {
    const role = await p.super_admin!.post('/roles', { name: 'Temporary', permissions: ['clients.read'] });
    const u = await ctx.as((await ctx.db.role.findUniqueOrThrow({ where: { id: role.id } })).key);
    await u.get('/clients');
    await p.super_admin!.put(`/roles/${role.id}`, { name: 'Temporary', permissions: [] });
    await u.get('/clients', undefined, 403);
  });
});

describe('assigned work only', () => {
  it('an accountant sees assigned clients and engagements, and others look absent', async () => {
    const a = p.accountant!;
    expect((await a.get('/clients')).data.map((c: any) => c.id)).toEqual([mine.id]);
    expect((await a.get('/engagements')).data.map((c: any) => c.id)).toEqual([eng.id]);
    await a.get(`/clients/${other.id}`, undefined, 404); await a.get(`/engagements/${otherEng.id}`, undefined, 404);
    await a.post(`/clients/${other.id}/notes`, { body: 'x' }, 404); await a.post(`/engagements/${otherEng.id}/comments`, { body: 'x' }, 404);
    await a.post('/timesheets', { engagementId: otherEng.id, date: d(-1), hours: 1, description: 'x' }, 404);
    await a.post('/tax/records', { clientId: other.id, taxType: 'VAT', period: 'Q', periodStart: d(-60), periodEnd: d(-30) }, 404);
  });
  it('hides fees from people without financial access, and their edits cannot blank them', async () => {
    const seen = await p.accountant!.get(`/engagements/${eng.id}`);
    expect(seen.feeAmount ?? null).toBeNull();
    expect(JSON.stringify(seen)).not.toContain('500000');
    await p.accountant!.get(`/engagements/${eng.id}/profitability`, undefined, 403);
    const sa = p.senior_accountant!;
    await p.managing_partner!.put(`/engagements/${eng.id}/members`, { userId: sa.id });
    await sa.put(`/engagements/${eng.id}`, { clientId: mine.id, name: 'Renamed', serviceType: 'BOOKKEEPING', partnerId: p.partner!.id, startDate: d(-30), endDate: d(60), status: 'ACTIVE' });
    expect(Number((await ctx.db.engagement.findUniqueOrThrow({ where: { id: eng.id } })).feeAmount)).toBe(500_000);
  });
  it('search returns only what the reader may open', async () => {
    const titles = async (c: Client) => (await c.get('/search?q=Ltd')).map((x: any) => x.title);
    expect(await titles(p.managing_partner!)).toEqual(expect.arrayContaining(['Assigned Ltd', 'Unassigned Ltd']));
    expect(await titles(p.accountant!)).toEqual(['Assigned Ltd']);
    expect(await titles(p.hr_manager!)).toEqual([]);
  });
  it('the dashboard leaves out financial figures without permission', async () => {
    expect((await p.accountant!.get('/dashboard')).financial ?? null).toBeNull();
    expect((await p.finance_manager!.get('/dashboard')).financial).toBeTruthy();
  });
});

describe('input handling', () => {
  it('rejects bad input with field details and never runs it as SQL', async () => {
    const e = await p.managing_partner!.post('/clients', { type: 'CORPORATE', name: '', email: 'nope' }, 422);
    expect(e.details.map((x: any) => x.path)).toEqual(expect.arrayContaining(['name', 'email']));
    expect((await p.managing_partner!.get(`/clients?q=${encodeURIComponent("' OR 1=1; DROP TABLE \"Client\";--")}`)).data).toEqual([]);
    await p.managing_partner!.get('/clients?sort=passwordHash'); // unknown columns fall back to the default order
    await p.managing_partner!.get('/clients?pageSize=100000', undefined, 422);
  });
  it('sets security headers', async () => {
    const r = await p.accountant!.raw('get', '/auth/me');
    expect(r.headers['x-content-type-options']).toBe('nosniff'); expect(r.headers['content-security-policy']).toBeTruthy(); expect(r.headers['x-powered-by']).toBeUndefined();
  });
});
