import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { Worker } from 'bullmq';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client, Ctx } from './harness.js';

// A minimal SMTP server, so mail really goes over a socket.
const inbox: string[] = [];
const smtp = createServer((s) => {
  let data = false; let msg = '';
  s.write('220 test\r\n');
  s.on('data', (b) => {
    const t = b.toString();
    if (data) { msg += t; if (msg.endsWith('\r\n.\r\n')) { inbox.push(msg); msg = ''; data = false; s.write('250 ok\r\n'); } return; }
    for (const l of t.split('\r\n').filter(Boolean)) { const c = l.slice(0, 4).toUpperCase(); if (c === 'DATA') { data = true; s.write('354 go\r\n'); } else if (c === 'QUIT') { s.end('221 bye\r\n'); } else s.write('250 ok\r\n'); }
  });
  s.on('error', () => undefined);
});
await new Promise<void>((ok) => { smtp.listen(0, '127.0.0.1', ok); });
Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String((smtp.address() as AddressInfo).port), REDIS_URL: 'redis://localhost:6379/6' });

const { boot, books, d, newClient, T } = await import('./harness.js');
const { AutomationService } = await import('../src/modules/automation/automation.service.js');
const { BackupService } = await import('../src/modules/automation/backup.service.js');
const { MailerService } = await import('../src/modules/automation/mailer.service.js');
const { QUEUE, QueueService, redisConnection } = await import('../src/modules/automation/queue.service.js');
const { StorageService } = await import('../src/core/storage.service.js');
const { restore } = await import('../src/restore.js');

let ctx: Ctx; let fm: Client; let mp: Client; let root: Client; let tc: Client; let client: any; let bank: any;
const notices = (type: string) => ctx.db.notification.count({ where: { type } });

beforeAll(async () => {
  ctx = await boot();
  [fm, mp, root, tc] = await Promise.all(['finance_manager', 'managing_partner', 'super_admin', 'tax_consultant'].map((r) => ctx.as(r))) as unknown as [Client, Client, Client, Client];
  bank = await books(ctx, fm);
  client = await mp.post('/clients', newClient('Late Payer Ltd', { relationshipManagerId: tc.id, billingEmail: 'pay@client.local' }));
});
afterAll(() => { smtp.close(); });

describe('automations', () => {
  it('each reminder is sent once however often the job runs, and moves on to the next stage', async () => {
    const r = await tc.post('/tax/records', { clientId: client.id, taxType: 'VAT', period: 'Now', periodStart: d(-60), periodEnd: d(-30), dueDate: d(7) });
    const s = ctx.app.get(AutomationService);
    await s.run('tax_deadlines'); await s.run('tax_deadlines');
    expect(await notices('tax_deadline')).toBe(1);
    await tc.patch(`/tax/records/${r.id}`, { dueDate: d(1) });
    await s.run('tax_deadlines');
    expect(await notices('tax_deadline')).toBe(2);
  });
  it('overdue invoices tell staff and, when switched on, email the client', async () => {
    const i = await fm.post('/invoices', { clientId: client.id, issueDate: d(-40), dueDate: d(-15), items: [{ description: 'Work', unitPrice: 1000 }] });
    await fm.post(`/invoices/${i.id}/issue`);
    const rule = (await root.get('/automations')).find((a: any) => a.key === 'overdue_invoices');
    await root.patch(`/automations/${rule.id}`, { config: { emailClient: true } });
    await ctx.app.get(AutomationService).run('overdue_invoices');
    expect(await notices('invoice')).toBeGreaterThanOrEqual(2);
    expect(await ctx.app.get(MailerService).flush()).toBe(1);
    expect(inbox.at(-1)).toMatch(/To: pay@client\.local/); expect(inbox.at(-1)).toMatch(/Overdue invoice/);
    expect(await ctx.app.get(MailerService).flush()).toBe(0);
    expect((await ctx.db.emailMessage.findFirstOrThrow({ where: { to: 'pay@client.local' } })).body).toBe('');
  });
  it('a switched-off automation does nothing', async () => {
    const rule = (await root.get('/automations')).find((a: any) => a.key === 'document_expiry');
    await root.patch(`/automations/${rule.id}`, { enabled: false });
    expect(await ctx.app.get(AutomationService).run('document_expiry')).toBe(0);
  });
  it('every rule runs cleanly', async () => { await ctx.app.get(AutomationService).run(); expect(await ctx.db.automationRun.findMany({ where: { status: 'FAILED' } })).toEqual([]); });
  it('"Run now" goes through the real queue to a worker', async () => {
    await ctx.app.get(QueueService).queue.obliterate({ force: true });
    const rule = (await root.get('/automations')).find((a: any) => a.key === 'monthly_reporting');
    const done = new Promise<{ name: string; data: unknown }>((ok) => { const w = new Worker(QUEUE, async (j) => { ok({ name: j.name, data: j.data }); }, { connection: { ...redisConnection(), maxRetriesPerRequest: null } }); afterAll(() => w.close()); });
    await root.post(`/automations/${rule.id}/run`);
    expect(await done).toEqual({ name: 'automation', data: { key: 'monthly_reporting' } });
    await fm.post(`/automations/${rule.id}/run`, undefined, 403);
  });
});

describe('email', () => {
  it('invitations and password resets are delivered with a working link', async () => {
    const role = await ctx.db.role.findUniqueOrThrow({ where: { key: 'auditor' } });
    await root.post('/users', { email: 'joiner@test.local', firstName: 'Jo', lastName: 'Iner', roleIds: [role.id] });
    await ctx.app.get(MailerService).flush();
    expect(inbox.at(-1)!.replace(/=\r\n/g, '')).toMatch(/reset-password\?token=/);
    expect((await root.post('/settings/integrations/test-email')).to).toContain('super_admin');
  });
});

describe('backup and recovery', () => {
  it('writes an encrypted archive that restores to an identical ledger', async () => {
    const run = await ctx.app.get(BackupService).run('manual');
    expect(run.status).toBe('SUCCEEDED');
    const stored = await ctx.app.get(StorageService).get(run.storageKey!);
    expect(stored.includes(Buffer.from('PGDMP'))).toBe(false);
    await fm.get('/backups', undefined, 403); await mp.raw('get', `/backups/${run.id}/file`).expect(403);
    await root.raw('get', `/backups/${run.id}/file`).expect(200);

    const url = new URL(process.env.DATABASE_URL!); const name = `${url.pathname.slice(1)}_restored`;
    const admin = new pg.Client({ connectionString: Object.assign(new URL(url), { pathname: '/postgres' }).toString() });
    await admin.connect(); await admin.query(`CREATE DATABASE ${name}`);
    const to = Object.assign(new URL(url), { pathname: `/${name}` }).toString();
    try {
      await restore({ from: run.storageKey!, to });
      await expect(restore({ from: run.storageKey!, to })).rejects.toThrow(/already has/);
      const c = new pg.Client(to); await c.connect();
      const sum = 'SELECT count(*)::int n, coalesce(sum("debit"),0)::text d FROM "JournalLine"';
      expect((await c.query(sum)).rows).toEqual(await ctx.db.$queryRawUnsafe(sum));
      await expect(c.query(`UPDATE "JournalEntry" SET "description" = 'x'`)).rejects.toThrow(/cannot be changed/); // the guards came back too
      await c.end();
    } finally { await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await admin.end(); }
  });
  it('the schedule runs once a day and catches up after downtime', async () => {
    const s = ctx.app.get(BackupService);
    const at = (h: number) => new Date(T.getTime() + h * 3_600_000);
    expect(await s.runIfDue(at(0))).toBe(false); expect(await s.runIfDue(at(9))).toBe(true); expect(await s.runIfDue(at(10))).toBe(false);
  });
});

describe('reports and settings', () => {
  it('every report runs as JSON, CSV and PDF', async () => {
    for (const r of await mp.get('/reports')) {
      expect((await mp.get(`/reports/${r.key}?from=${d(-90)}&to=${d()}`)).columns.length).toBeGreaterThan(1);
      const [csv, pdf] = await Promise.all(['csv', 'pdf'].map((f) => mp.raw('get', `/reports/${r.key}?from=${d(-90)}&to=${d()}&format=${f}`).buffer()));
      expect(csv!.headers['content-type']).toContain('text/csv'); expect((pdf!.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    }
  });
  it('operational readers cannot run financial reports', async () => {
    const keys = (await tc.get('/reports')).map((r: any) => r.key);
    expect(keys).not.toContain('profit-and-loss');
    await tc.get('/reports/profit-and-loss', undefined, 403);
  });
  it('settings are validated, logged and applied', async () => {
    await fm.put('/settings/firm', {}, 403);
    await root.put('/settings/invoicing', { prefix: 'bad prefix', defaultTaxRate: 7.5, paymentInstructions: '', footer: '' }, 400);
    await root.put('/settings/invoicing', { prefix: 'AMB', defaultTaxRate: 7.5, paymentInstructions: 'Pay', footer: '' });
    const i = await fm.post('/invoices', { clientId: client.id, issueDate: d(), dueDate: d(), items: [{ description: 'x', unitPrice: 5 }] });
    expect((await fm.post(`/invoices/${i.id}/issue`)).number).toMatch(/^AMB-/);
    expect((await root.get('/audit-logs?module=admin')).data.some((x: any) => x.action === 'settings.update')).toBe(true);
    await root.put('/settings/currency', { code: 'USD', symbol: '$' }, 400);
    await root.put('/settings/nonsense', {}, 404);
    expect(bank.id).toBeTruthy();
  });
});
