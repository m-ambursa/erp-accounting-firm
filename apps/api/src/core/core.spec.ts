import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { diff } from './activity.service.js';
import { AccessGuard, AuthUser, Public, Require, RequireAny } from './auth.js';
import { CryptoService } from './crypto.service.js';
import { env } from './env.js';
import { day, iso, orderBy, periodBefore } from './http.js';
import { toCsv } from './output.js';
import { StorageService } from './storage.service.js';

describe('AccessGuard', () => {
  class Routes { @Public() open() {} @Require('clients.read', 'clients.write') both() {} @RequireAny('clients.read', 'admin.logs') either() {} bare() {} }
  const run = (method: keyof Routes, held: string[], session: unknown = { id: 's', user: { id: 'u', firstName: 'A', lastName: 'B', mustChangePassword: false, totpEnabledAt: null } }, requireTwoFactor = false) => {
    const db = { session: { findFirst: vi.fn().mockResolvedValue(session) }, rolePermission: { findMany: vi.fn().mockResolvedValue(held.map((key) => ({ permission: { key } }))) } };
    const jwt = { verifyAsync: vi.fn().mockResolvedValue({ sub: 'u', sid: 's' }) };
    const guard = new AccessGuard(new Reflector(), jwt as never, db as never, { get: vi.fn().mockResolvedValue({ requireTwoFactor }) } as never);
    const ctx = { getHandler: () => Routes.prototype[method], getClass: () => Routes, switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: 'Bearer t' } }) }) } as unknown as ExecutionContext;
    return guard.canActivate(ctx);
  };
  it('stops people without two-factor sign-in when the firm requires it', async () => {
    const user = { id: 'u', firstName: 'A', lastName: 'B', mustChangePassword: false }; const held = ['clients.read'];
    await expect(run('either', held, { id: 's', user: { ...user, totpEnabledAt: null } }, true)).rejects.toThrow(/two-factor/i);
    await expect(run('either', held, { id: 's', user: { ...user, totpEnabledAt: new Date() } }, true)).resolves.toBe(true);
  });
  it('needs every key for Require and one for RequireAny', async () => {
    await expect(run('both', ['clients.read'])).rejects.toThrow(/permission/);
    await expect(run('both', ['clients.read', 'clients.write'])).resolves.toBe(true);
    await expect(run('either', ['admin.logs'])).resolves.toBe(true);
    await expect(run('either', [])).rejects.toThrow(/permission/);
  });
  it('refuses a route whose author forgot the rule', async () => { await expect(run('bare', ['clients.read'])).rejects.toThrow(/no access rule/); });
  it('refuses a valid token whose session is gone', async () => { await expect(run('either', ['clients.read'], null)).rejects.toThrow(/ended/); });
  it('lets anyone through a public route', async () => { await expect(run('open', [])).resolves.toBe(true); });
  it('AuthUser.demand throws without the permission', () => { expect(() => new AuthUser('u', null, 'n', new Set()).demand('payroll.read')).toThrow(); });
});

describe('CryptoService', () => {
  const c = new CryptoService();
  it('round-trips, uses a fresh IV each time and detects tampering', () => {
    const [a, b] = [c.encrypt('0123456789')!, c.encrypt('0123456789')!];
    expect(a).not.toBe(b); expect(c.decrypt(a)).toBe('0123456789');
    const bad = Buffer.from(a, 'base64'); bad[bad.length - 1]! ^= 1;
    expect(() => c.decrypt(bad.toString('base64'))).toThrow();
    expect(c.encrypt(null)).toBeNull();
  });
});

describe('helpers', () => {
  it('diff records only what changed and hides secrets', () => {
    expect(diff({ a: 1, b: 'x', bankDetails: '1' }, { a: 1, b: 'y', bankDetails: '2' })).toEqual({ b: { from: 'x', to: 'y' }, bankDetails: { from: 'hidden', to: 'hidden' } });
  });
  it('CSV escapes quotes and defuses spreadsheet formulas but keeps negative amounts', () => {
    const csv = toCsv({ title: 't', columns: [{ key: 'n', label: 'Name' }, { key: 'a', label: 'Amount', money: true }], rows: [{ n: '=HYPERLINK("x")', a: -5 }, { n: 'A, "B"', a: 1.5 }] });
    expect(csv).toContain(`"'=HYPERLINK(""x"")",-5.00`); expect(csv).toContain('"A, ""B""",1.50');
  });
  it('sorts only on allowed columns', () => {
    const q = { page: 1, pageSize: 20, order: 'asc' as const };
    expect(orderBy({ ...q, sort: 'client.name' }, ['client.name'], { id: 'asc' })).toEqual({ client: { name: 'asc' } });
    expect(orderBy({ ...q, sort: 'passwordHash' }, ['name'], { id: 'asc' })).toEqual({ id: 'asc' });
  });
  it('files on local disk are unreadable without the key', async () => {
    const s = new StorageService(); const body = Buffer.from('salary list'); await s.put('spec/a', body, 'text/plain');
    expect((await readFile(resolve(env.STORAGE_LOCAL_DIR, 'spec/a'))).includes(body)).toBe(false); expect((await s.get('spec/a')).equals(body)).toBe(true); await s.remove('spec/a');
  });
  it('storage keys cannot escape their folder', async () => { await expect(new StorageService().get('../../etc/passwd')).rejects.toThrow(/Invalid storage key/); });
});

describe('periodBefore', () => {
  const of = (a: string, b: string) => { const p = periodBefore(day(a), day(b)); return `${iso(p.from)} ${iso(p.to)}`; };
  it('compares part of a month with the same days of the month before', () => expect(of('2026-12-01', '2026-12-21')).toBe('2026-11-01 2026-11-21'));
  it('compares whole months with whole months', () => { expect(of('2026-03-01', '2026-03-31')).toBe('2026-02-01 2026-02-28'); expect(of('2026-02-01', '2026-02-28')).toBe('2026-01-01 2026-01-31'); });
  it('does not run past the end of a shorter month', () => expect(of('2026-03-01', '2026-03-30')).toBe('2026-02-01 2026-02-28'));
  it('compares a year to date with last year', () => expect(of('2026-01-01', '2026-12-21')).toBe('2025-01-01 2025-12-21'));
  it('uses the days just before for any other range', () => expect(of('2026-05-10', '2026-05-19')).toBe('2026-04-30 2026-05-09'));
});
