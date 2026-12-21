import { beforeAll, describe, expect, it } from 'vitest';
import { balance, books, boot, d, newClient, T, type Client, type Ctx } from './harness.js';

let ctx: Ctx; let mp: Client; let pa: Client; let tc: Client; let am: Client; let au: Client; let hr: Client; let fm: Client;
let client: any; let bank: any;
const names = ['managing_partner', 'partner', 'tax_consultant', 'audit_manager', 'auditor', 'hr_manager', 'finance_manager'];
beforeAll(async () => {
  ctx = await boot();
  [mp, pa, tc, am, au, hr, fm] = await Promise.all(names.map((r) => ctx.as(r))) as unknown as [Client, Client, Client, Client, Client, Client, Client];
  bank = await books(ctx, fm);
  client = await mp.post('/clients', newClient('Client Ltd', { relationshipManagerId: tc.id }));
});

describe('tax', () => {
  let record: any;
  it('sets the due date from the filing calendar and computes from the versioned rule', async () => {
    record = await tc.post('/tax/records', { clientId: client.id, taxType: 'VAT', period: 'Jan 2026', periodStart: '2026-01-01', periodEnd: '2026-01-31' });
    expect(record.dueDate.slice(0, 10)).toBe('2026-02-21');
    const c = await tc.post(`/tax/records/${record.id}/computations`, { inputs: { taxableSupplies: 1_000_000, inputVat: 25_000 } });
    expect(Number(c.taxDue)).toBe(50_000);
  });
  it('cannot be approved on unverified rules, nor by the preparer', async () => {
    const { computations: [c] } = await pa.get(`/tax/records/${record.id}`);
    const path = `/tax/records/${record.id}/computations/${c.id}/review`;
    await tc.post(path, { approve: true }, 403);
    expect((await pa.post(path, { approve: true }, 409)).message).toMatch(/not been verified/);
    await tc.post(`/tax/records/${record.id}/file`, { filedAt: d(), filingRef: 'X' }, 409);
    const rule = await ctx.db.taxRuleSet.findFirstOrThrow({ where: { taxType: 'VAT' } });
    await pa.post(`/tax/rules/${rule.id}/verify`, undefined, 403);
    await tc.post(`/tax/rules/${rule.id}/verify`);
    await pa.post(path, { approve: true });
    await tc.post(`/tax/records/${record.id}/file`, { filedAt: d(), filingRef: 'VAT-1' });
    await tc.post(`/tax/records/${record.id}/computations`, { inputs: { taxableSupplies: 1 } }, 409);
    const w = await pa.raw('get', `/tax/records/${record.id}/computations/${c.id}/pdf`).buffer();
    expect((w.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
  });
  it('a new rule version applies only from its start date; history keeps the old one', async () => {
    const v2 = await tc.post('/tax/rules', { taxType: 'VAT', name: 'VAT 10%', effectiveFrom: '2027-01-01', source: 'Test', config: { rate: 10 } });
    await tc.post(`/tax/rules/${v2.id}/activate`);
    const compute = async (start: string, end: string) => { const r = await tc.post('/tax/records', { clientId: client.id, taxType: 'VAT', period: start, periodStart: start, periodEnd: end }); return Number((await tc.post(`/tax/records/${r.id}/computations`, { inputs: { taxableSupplies: 1000 } })).taxDue); };
    expect(await compute('2026-12-01', '2026-12-31')).toBe(75);
    expect(await compute('2027-01-01', '2027-01-31')).toBe(100);
    await tc.post('/tax/rules', { taxType: 'VAT', name: 'Bad', effectiveFrom: '2028-01-01', source: 'x', config: { rate: 900 } }, 422);
  });
  it('generates a filing calendar once', async () => {
    const o = await ctx.db.taxObligation.findFirstOrThrow({ where: { taxType: 'PAYE' } });
    const go = () => tc.post('/tax/records/generate', { clientId: client.id, obligationIds: [o.id], year: 2026 });
    expect(await go()).toEqual({ created: 12, skipped: 0 }); expect(await go()).toEqual({ created: 0, skipped: 12 });
  });
});

describe('audit', () => {
  it('runs from plan to sign-off with review at each gate', async () => {
    const e = await pa.post('/engagements', { clientId: client.id, name: 'Audit', serviceType: 'AUDIT', partnerId: pa.id, startDate: d(-60), endDate: d(60), status: 'ACTIVE' });
    for (const id of [am.id, au.id]) await pa.put(`/engagements/${e.id}/members`, { userId: id });
    const a = await am.post('/audits', { engagementId: e.id, periodEnd: d(-90) });
    const at = (x = '') => `/audits/${a.id}${x}`;
    await am.patch(at(), { materiality: 100, performanceMateriality: 200 }, 400);
    await am.patch(at(), { materiality: 200, performanceMateriality: 100, scope: 'All', strategy: 'Substantive', stage: 'REVIEW' });
    const paper = { reference: 'A1', title: 'Cash' };
    const wp = await au.post(at('/papers'), paper);
    await au.post(at(`/papers/${wp.id}/submit`), undefined, 400);
    await au.put(at(`/papers/${wp.id}`), { ...paper, workDone: 'Agreed', conclusion: 'Fine' });
    await au.post(at(`/papers/${wp.id}/submit`)); await au.post(at(`/papers/${wp.id}/review`), { approve: true }, 403);
    await au.put(at(`/papers/${wp.id}`), paper, 409);
    const sign = { opinion: 'Unmodified', conclusion: 'True and fair' };
    await pa.post(at('/complete'), sign, 409);
    await am.post(at(`/papers/${wp.id}/review`), { approve: true });
    for (const i of (await am.get(at())).checklist) await au.patch(at(`/checklist/${i.id}`), { status: 'DONE' });
    const f = await au.post(at('/findings'), { title: 'Weak control', severity: 'HIGH', condition: 'x', recommendation: 'y' });
    await am.patch(at(`/findings/${f.id}`), { managementResponse: 'Agreed', status: 'RESPONDED' });
    await au.post(at('/complete'), sign, 403);
    await pa.post(at('/complete'), sign);
    await au.post(at('/papers'), { reference: 'B1', title: 'Late' }, 409);
    for (const x of ['/management-letter', '/completion-report']) expect((await pa.raw('get', at(x)).buffer()).status).toBe(200);
  });
});

describe('people', () => {
  let emp: any; let person: Client; let boss: Client;
  const job = (first: string, more: object = {}) => ({ firstName: first, lastName: 'Staff', email: `${first.toLowerCase()}@staff.local`, hireDate: '2020-01-01', ...more });
  beforeAll(async () => {
    [person, boss] = [await ctx.as('auditor', 'person'), await ctx.as('auditor', 'boss')];
    const b = await hr.post('/employees', job('Boss', { userId: boss.id }));
    emp = await hr.post('/employees', job('Person', { userId: person.id, managerId: b.id, annualLeaveDays: 5 }));
    await hr.put(`/employees/${emp.id}/compensation`, { basicSalary: 400_000, allowances: 100_000, hourlyCost: 3000, bankDetails: 'Bank 0123456789', taxId: 'TIN-77' });
  });
  it('people see their own record but not pay or colleagues', async () => {
    const own = await person.get(`/employees/${emp.id}`);
    expect(JSON.stringify(own)).not.toMatch(/400000|basicSalary|0123456789/);
    await au.get(`/employees/${emp.id}`, undefined, 404).catch(() => au.get(`/employees/${emp.id}`, undefined, 403));
    await person.get(`/employees/${emp.id}/compensation`, undefined, 403);
  });
  it('bank details and tax IDs are encrypted at rest and never logged', async () => {
    const row = await ctx.db.employee.findUniqueOrThrow({ where: { id: emp.id } });
    expect(row.bankDetailsEnc).not.toContain('0123456789');
    expect((await hr.get(`/employees/${emp.id}/compensation`)).bankDetails).toBe('Bank 0123456789');
    expect(JSON.stringify(await ctx.db.activityLog.findMany({ where: { entityId: emp.id } }))).not.toContain('0123456789');
  });
  it('leave respects the balance, overlaps and who may decide', async () => {
    let mon = new Date(T.getTime() + 14 * 86_400_000); while (mon.getUTCDay() !== 1) mon = new Date(mon.getTime() + 86_400_000);
    const day = (n: number) => new Date(mon.getTime() + n * 86_400_000).toISOString().slice(0, 10);
    const ask = (a: number, b: number, s?: number) => person.post('/leave', { type: 'Annual', startDate: day(a), endDate: day(b) }, s);
    await ask(0, 8, 400); // seven working days, five allowed
    const r = await ask(0, 3); expect(r.days).toBe(4);
    await ask(2, 2, 409);
    await person.post(`/leave/${r.id}/decide`, { approve: true }, 403); await au.post(`/leave/${r.id}/decide`, { approve: true }, 403);
    await boss.post(`/leave/${r.id}/decide`, { approve: true });
    expect((await person.get('/leave')).data[0].status).toBe('APPROVED');
  });
  it('payroll balances, needs a second person, and pays the net', async () => {
    const period = `${T.getUTCFullYear()}-01`;
    const run = await hr.post('/payroll', { period, payDate: `${period}-28` });
    await hr.post(`/payroll/${run.id}/approve`, undefined, 403);
    await fm.post(`/payroll/${run.id}/approve`);
    const { records: [r] } = await fm.get(`/payroll/${run.id}`);
    expect(Number(r.gross)).toBe(500_000);
    expect(Number(r.net)).toBeCloseTo(Number(r.gross) - Number(r.pensionEmployee) - Number(r.paye), 2);
    expect(-(await balance(ctx, '2300'))).toBeCloseTo(Number(r.net), 2);
    await fm.post(`/payroll/${run.id}/pay`, { bankAccountId: bank.id, date: `${period}-28` });
    expect(await balance(ctx, '2300')).toBeCloseTo(0, 2);
    await fm.post(`/payroll/${run.id}/pay`, { bankAccountId: bank.id, date: `${period}-28` }, 409);
    expect((await person.raw('get', `/payroll/records/${r.id}/payslip`)).status).toBe(200);
    expect((await au.raw('get', `/payroll/records/${r.id}/payslip`)).status).toBeGreaterThanOrEqual(403);
  });
});

describe('documents', () => {
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
  const up = (c: Client, fields: Record<string, string>, file = pdf, name = 'letter.pdf', path = '/documents') => { let r = c.raw('post', path); for (const [k, v] of Object.entries(fields)) r = r.field(k, v); return r.attach('file', file, name); };
  const base = { name: 'Letter', category: 'Correspondence' };
  it('keeps every version, checks fingerprints and logs each opening', async () => {
    const a = await up(tc, { ...base, clientId: client.id });
    expect(a.status).toBe(201);
    const id = a.body.data.id;
    const second = Buffer.concat([pdf, Buffer.from('\n%v2')]);
    expect((await up(tc, {}, second, 'letter2.pdf', `/documents/${id}/versions`)).status).toBe(201);
    const [v1, v2] = [await tc.raw('get', `/documents/${id}/file?version=1`).buffer().parse((r, cb) => { const b: Buffer[] = []; r.on('data', (x) => b.push(x)); r.on('end', () => cb(null, Buffer.concat(b))); }), await tc.raw('get', `/documents/${id}/file`).buffer()];
    expect((v1.body as Buffer).equals(pdf)).toBe(true); expect(v2.headers['content-disposition']).toContain('attachment');
    expect(await ctx.db.documentAccessLog.count({ where: { documentId: id } })).toBe(2);
    await expect(ctx.db.documentVersion.deleteMany({ where: { documentId: id } })).rejects.toThrow(/append-only/);
  });
  it('refuses disguised and dangerous files', async () => {
    expect((await up(tc, base, Buffer.from('<script>alert(1)</script>'), 'x.pdf')).status).toBe(400);
    expect((await up(tc, base, Buffer.from('MZ\x90\x00program'), 'run.exe')).status).toBe(400);
    expect((await up(tc, base, Buffer.from('<svg onload="alert(1)"/>'), 'x.svg')).status).toBe(400);
  });
  it('restricted files open only for named people', async () => {
    const r = (await up(mp, { ...base, name: 'Secret', restricted: 'true' })).body.data;
    await fm.get(`/documents/${r.id}`, undefined, 404);
    expect((await fm.get('/documents?q=Secret')).data).toHaveLength(0);
    await mp.patch(`/documents/${r.id}`, { grantUserIds: [fm.id] });
    await fm.get(`/documents/${r.id}`); await am.get(`/documents/${r.id}`, undefined, 404);
  });
  it('client files follow client scope, and staff files stay with HR', async () => {
    const x = (await up(mp, { ...base, clientId: client.id })).body.data;
    await tc.get(`/documents/${x.id}`); const stranger = await ctx.as('tax_consultant'); await stranger.get(`/documents/${x.id}`, undefined, 404);
    const emp = await ctx.db.employee.findFirstOrThrow({ where: { firstName: 'Person' } });
    expect((await up(tc, { ...base, employeeId: emp.id })).status).toBe(403);
    const s = (await up(hr, { ...base, employeeId: emp.id })).body.data;
    await pa.get(`/documents/${s.id}`, undefined, 404); await hr.get(`/documents/${s.id}`);
  });
  it('mentions reach only people who can open the engagement', async () => {
    const e = await mp.post('/engagements', { clientId: client.id, name: 'Chat', serviceType: 'TAX', partnerId: pa.id, startDate: d(-5), endDate: d(5), status: 'ACTIVE' });
    await mp.post(`/engagements/${e.id}/comments`, { body: 'Hi', mentions: [au.id] }, 400);
    await mp.post(`/engagements/${e.id}/comments`, { body: 'Hi', mentions: [pa.id] });
    expect((await pa.get('/notifications')).data.some((n: any) => n.type === 'mention')).toBe(true);
  });
});
