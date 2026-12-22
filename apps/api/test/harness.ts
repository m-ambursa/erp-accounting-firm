import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { iso, today } from '../src/core/http.js';
import { PrismaService } from '../src/core/prisma.service.js';
import { SETTING_DEFAULTS, SettingsStore } from '../src/core/settings.store.js';
import { hashPassword } from '../src/modules/auth/auth.service.js';
import { seedBase } from '../src/seed/base.js';
import { configure } from '../src/setup.js';

export const PASSWORD = 'Correct-Horse-9';
export const UI = { 'x-requested-with': 'ap-web' };
type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
export type Client = Record<Method, (path: string, body?: unknown, status?: number) => Promise<any>> & { id: string; token: string; raw: (m: Method, path: string) => request.Test };

/** A real application over HTTP, on this file's own database. */
export async function boot() {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication<NestExpressApplication>({ logger: false });
  configure(app);
  await app.listen(0);
  const db = app.get(PrismaService);
  await seedBase(db, { email: 'root@test.local', password: PASSWORD });
  const { id: rootId } = await db.user.update({ where: { email: 'root@test.local' }, data: { mustChangePassword: false } });
  // On by default; two-factor.int.ts turns it back on.
  await app.get(SettingsStore).set('security', { ...SETTING_DEFAULTS.security, requireTwoFactor: false }, rootId);
  const http = app.getHttpServer();
  const hash = await hashPassword(PASSWORD);
  let n = 0;
  afterAll(async () => { await app.close(); });

  const login = async (email: string, password = PASSWORD, code?: string) => request(http).post('/api/v1/auth/login').send({ email, password, code });
  const client = (id: string, token: string): Client => {
    const raw = (m: Method, path: string) => request(http)[m](`/api/v1${path}`).set('authorization', `Bearer ${token}`);
    const call = (m: Method) => async (path: string, body?: unknown, status?: number) => {
      const r = await raw(m, path).send(body as object);
      const ok = status === undefined ? r.status < 300 : r.status === status;
      if (!ok) throw new Error(`${m.toUpperCase()} ${path} gave ${r.status}, expected ${status ?? '2xx'}: ${JSON.stringify(r.body)}`);
      return r.status >= 400 ? r.body.error : (r.body?.meta ? r.body : r.body?.data);
    };
    return { id, token, raw, get: call('get'), post: call('post'), put: call('put'), patch: call('patch'), delete: call('delete') };
  };
  /** Signs in as a new user holding the given role. */
  const as = async (role: string, name = role) => {
    const r = await db.role.findUniqueOrThrow({ where: { key: role } });
    const email = `${name}${++n}@test.local`;
    const x = await db.user.create({ data: { email, firstName: name, lastName: `Test${n}`, passwordHash: hash, roles: { create: { roleId: r.id } } } });
    const res = await login(email);
    return Object.assign(client(x.id, res.body.data.accessToken), { email });
  };
  const account = async (code: string) => (await db.account.findUniqueOrThrow({ where: { code } })).id;
  return { app, db, http, login, client, as, account };
}
export type Ctx = Awaited<ReturnType<typeof boot>>;

export const T = today();
export const d = (offset = 0) => iso(new Date(T.getTime() + offset * 86_400_000));
export const newClient = (name: string, more: object = {}) => ({ type: 'CORPORATE', name, ...more });

/** Opens the current and previous years and a bank account. */
export async function books(ctx: Ctx, fm: Client) {
  const y = T.getUTCFullYear();
  for (const x of [y - 1, y, y + 1]) await fm.post('/accounting/years', { name: `FY ${x}`, startDate: `${x}-01-01` });
  return fm.post('/accounting/banks', { accountId: await ctx.account('1010'), bankName: 'Test Bank', accountName: 'Main', accountNumber: '12345678' });
}
/** Net debit on an account from posted lines only. */
export async function balance(ctx: Ctx, code: string) {
  const g = await ctx.db.journalLine.aggregate({ where: { account: { code }, entry: { status: 'POSTED' } }, _sum: { debit: true, credit: true } });
  return Number(g._sum.debit ?? 0) - Number(g._sum.credit ?? 0);
}
