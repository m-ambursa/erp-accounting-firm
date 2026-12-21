import { beforeAll, describe, expect, it } from 'vitest';
import { InvoicesService } from '../src/modules/invoices/invoices.service.js';
import { T, balance, books, boot, d, newClient, type Client, type Ctx } from './harness.js';

let ctx: Ctx; let fm: Client; let sa: Client; let mp: Client; let au: Client; let pa: Client;
let bank: any, client: any;
const invoice = async (unitPrice = 100_000, more: object = {}) => { const i = await fm.post('/invoices', { clientId: client.id, issueDate: d(-10), dueDate: d(20), items: [{ description: 'Work', quantity: 1, unitPrice, taxRate: 7.5 }], ...more }); return fm.post(`/invoices/${i.id}/issue`); };
const pay = (invoiceId: string, amount: number, more: object = {}, status?: number) => fm.post('/payments', { invoiceId, bankAccountId: bank.id, date: d(-5), amount, ...more }, status);
const get = (id: string) => fm.get(`/invoices/${id}`);

beforeAll(async () => {
  ctx = await boot();
  [fm, sa, mp, au, pa] = await Promise.all(['finance_manager', 'senior_accountant', 'managing_partner', 'auditor', 'partner'].map((r) => ctx.as(r))) as unknown as [Client, Client, Client, Client, Client];
  bank = await books(ctx, fm);
  client = await mp.post('/clients', newClient('Payer Ltd'));
});

describe('invoices', () => {
  it('works out discounts and VAT per line, and posts receivable, fees and VAT on issue', async () => {
    const before = await Promise.all(['1200', '4100', '2200'].map((c) => balance(ctx, c)));
    const draft = await fm.post('/invoices', { clientId: client.id, issueDate: d(), dueDate: d(30), items: [{ description: 'A', quantity: 3, unitPrice: 33_333.33, discountPct: 10, taxRate: 7.5 }, { description: 'B', quantity: 1, unitPrice: 0.05, taxRate: 7.5 }] });
    expect(draft.number).toMatch(/^DRAFT/);
    expect([draft.subtotal, draft.discountTotal, draft.taxTotal, draft.total].map(Number)).toEqual([100_000.04, 10_000, 6750, 96_750.04]);
    const i = await fm.post(`/invoices/${draft.id}/issue`);
    expect(i.number).toMatch(/^INV-/);
    const after = await Promise.all(['1200', '4100', '2200'].map((c) => balance(ctx, c)));
    expect(after.map((x, n) => Number((x - before[n]!).toFixed(2)))).toEqual([96_750.04, -90_000.04, -6750]);
    await fm.put(`/invoices/${i.id}`, { clientId: client.id, issueDate: d(), dueDate: d(30), items: [{ description: 'A', unitPrice: 1 }] }, 409);
    await fm.delete(`/invoices/${i.id}`, undefined, 409);
    await fm.post(`/invoices/${i.id}/issue`, undefined, 409);
  });
  it('part payments, withheld tax and overpayment', async () => {
    const i = await invoice();
    await pay(i.id, 50_000);
    expect((await get(i.id)).status).toBe('PARTIALLY_PAID');
    await pay(i.id, 60_000, {}, 400);
    const wht = await balance(ctx, '1250');
    await pay(i.id, 52_500, { whtAmount: 5000 });
    const x = await get(i.id);
    expect([x.status, Number(x.balance)]).toEqual(['PAID', 0]);
    expect((await balance(ctx, '1250')) - wht).toBe(5000);
    await pay(i.id, 1, {}, 409);
  });
  it('two cashiers paying at once cannot overpay', async () => {
    const i = await invoice();
    const rs = await Promise.all([1, 2].map(() => fm.raw('post', '/payments').send({ invoiceId: i.id, bankAccountId: bank.id, date: d(-5), amount: 107_500 })));
    expect(rs.map((r) => r.status).filter((s) => s === 201)).toHaveLength(1);
    expect(Number((await get(i.id)).amountPaid)).toBe(107_500);
  });
  it('reversing a payment reopens the invoice and undoes the ledger', async () => {
    const i = await invoice();
    const cash = await balance(ctx, '1010');
    const p = await pay(i.id, 107_500);
    await fm.post(`/payments/${p.id}/reverse`, { date: d(), reason: 'Bounced cheque' });
    await fm.post(`/payments/${p.id}/reverse`, { date: d(), reason: 'Again' }, 409);
    const x = await get(i.id);
    expect([x.status, Number(x.balance)]).toEqual(['ISSUED', 107_500]);
    expect(await balance(ctx, '1010')).toBeCloseTo(cash, 2);
  });
  it('credit notes reduce the balance and return VAT without rounding drift', async () => {
    const i = await invoice(99_999.99);
    const total = Number(i.total);
    const vat = await balance(ctx, '2200');
    for (const amount of [33_333.33, 33_333.33, Number((total - 66_666.66).toFixed(2))]) await fm.post(`/invoices/${i.id}/credit-notes`, { date: d(), amount, reason: 'Agreed' });
    const x = await get(i.id);
    expect(Number(x.balance)).toBe(0);
    expect((await balance(ctx, '2200')) - vat).toBeCloseTo(Number(i.taxTotal), 2);
    await fm.post(`/invoices/${i.id}/credit-notes`, { date: d(), amount: 1, reason: 'x' }, 409);
  });
  it('voids only untouched invoices', async () => {
    const [a, b] = [await invoice(), await invoice()];
    await pay(b.id, 10);
    await fm.post(`/invoices/${b.id}/void`, { date: d(), reason: 'x' }, 409);
    const ar = await balance(ctx, '1200');
    await fm.post(`/invoices/${a.id}/void`, { date: d(), reason: 'Raised twice' });
    expect(ar - (await balance(ctx, '1200'))).toBe(107_500);
  });
  it('the receivables ledger always equals the open invoices', async () => {
    const open = await ctx.db.invoice.aggregate({ where: { status: { in: ['ISSUED', 'PARTIALLY_PAID'] } }, _sum: { balance: true } });
    expect(await balance(ctx, '1200')).toBeCloseTo(Number(open._sum.balance), 2);
  });
  it('bills approved time once', async () => {
    const e = await mp.post('/engagements', { clientId: client.id, name: 'Timed', serviceType: 'ADVISORY', partnerId: mp.id, startDate: d(-30), endDate: d(30), status: 'ACTIVE' });
    await mp.put(`/engagements/${e.id}/members`, { userId: sa.id, billRate: 10_000 });
    const t = await sa.post('/timesheets', { engagementId: e.id, date: d(-1), hours: 2, description: 'Work' });
    const bill = (status?: number) => fm.post('/invoices', { clientId: client.id, engagementId: e.id, issueDate: d(), dueDate: d(30), items: [{ description: 'Time', quantity: 2, unitPrice: 10_000 }], timeEntryIds: [t.id] }, status);
    await bill(409); // not approved yet
    await sa.post('/timesheets/submit'); await mp.post('/timesheets/decide', { ids: [t.id], approve: true });
    await bill(); await bill(409);
  });
  it('recurring schedules catch up exactly once', async () => {
    const start = new Date(Date.UTC(T.getUTCFullYear(), T.getUTCMonth() - 2, 1)).toISOString().slice(0, 10);
    const r = await fm.post('/recurring-invoices', { clientId: client.id, name: 'Retainer', frequency: 'MONTHLY', nextRunDate: start, autoIssue: true, items: [{ description: 'Retainer', unitPrice: 1000, taxRate: 7.5 }] });
    const s = ctx.app.get(InvoicesService);
    await Promise.all([s.runRecurring(), s.runRecurring()]); await s.runRecurring();
    expect(await ctx.db.invoice.count({ where: { recurringId: r.id, status: 'ISSUED' } })).toBe(3);
  });
  it('prints an invoice, credit note and receipt', async () => {
    const i = await invoice(); const p = await pay(i.id, 100); const c = await fm.post(`/invoices/${i.id}/credit-notes`, { date: d(), amount: 10, reason: 'x' });
    for (const path of [`/invoices/${i.id}/pdf`, `/payments/${p.id}/receipt`, `/credit-notes/${c.id}/pdf`]) { const r = await fm.raw('get', path).buffer(); expect(r.headers['content-type']).toBe('application/pdf'); expect((r.body as Buffer).subarray(0, 4).toString()).toBe('%PDF'); }
  });
});

describe('payables and expenses', () => {
  let vendor: any; let rent: string;
  const newBill = (amount = 200_000) => sa.post('/bills', { vendorId: vendor.id, issueDate: d(-10), dueDate: d(20), items: [{ accountId: rent, description: 'Rent', amount, taxRate: 7.5 }] });
  beforeAll(async () => { vendor = await sa.post('/vendors', { name: 'Landlord' }); rent = await ctx.account('5200'); });
  it('a bill needs a second person, then posts and pays with tax withheld', async () => {
    const b = await newBill();
    await sa.post(`/bills/${b.id}/approve`, undefined, 403);
    const own = await fm.post('/bills', { vendorId: vendor.id, issueDate: d(-1), dueDate: d(), items: [{ accountId: rent, description: 'x', amount: 5 }] });
    await fm.post(`/bills/${own.id}/approve`, undefined, 403);
    await fm.post(`/bills/${b.id}/approve`);
    const wht = await balance(ctx, '2220');
    await fm.post(`/bills/${b.id}/payments`, { bankAccountId: bank.id, date: d(), amount: 195_000, whtAmount: 20_000 });
    expect((await fm.get(`/bills/${b.id}`)).status).toBe('PAID');
    expect((await balance(ctx, '2220')) - wht).toBe(-20_000);
  });
  it('refuses the same supplier bill twice', async () => {
    const x = { vendorId: vendor.id, vendorRef: 'A-1', issueDate: d(), dueDate: d(), items: [{ accountId: rent, description: 'x', amount: 5 }] };
    await sa.post('/bills', x); await sa.post('/bills', x, 409);
  });
  it('large expenses need a partner; nobody approves their own', async () => {
    const e = (amount: number) => ({ date: d(), accountId: rent, bankAccountId: bank.id, description: 'Trip', amount });
    const small = await au.post('/expenses', e(1000)), big = await au.post('/expenses', e(900_000)), own = await fm.post('/expenses', e(50));
    await au.post(`/expenses/${small.id}/decide`, { approve: true }, 403); await fm.post(`/expenses/${own.id}/decide`, { approve: true }, 403);
    await fm.post(`/expenses/${small.id}/decide`, { approve: true }); await fm.post(`/expenses/${big.id}/decide`, { approve: true }, 403); await pa.post(`/expenses/${big.id}/decide`, { approve: true });
    expect((await au.get('/expenses')).data.map((x: any) => x.id).sort()).toEqual([small.id, big.id].sort());
  });
  it('reversing the journal of an approved expense marks the expense reversed', async () => {
    const x = await au.post('/expenses', { date: d(), accountId: rent, bankAccountId: bank.id, description: 'Oops', amount: 77 });
    await fm.post(`/expenses/${x.id}/decide`, { approve: true });
    const row = await ctx.db.expense.findUniqueOrThrow({ where: { id: x.id } });
    await fm.post(`/accounting/journals/${row.journalEntryId}/reverse`, { date: d(), reason: 'Entered twice' });
    expect((await ctx.db.expense.findUniqueOrThrow({ where: { id: x.id } })).status).toBe('REVERSED');
  });
  it('payables ledger equals unpaid bills', async () => {
    const bs = await ctx.db.bill.findMany({ where: { status: { in: ['APPROVED', 'PARTIALLY_PAID'] } } });
    expect(-(await balance(ctx, '2100'))).toBeCloseTo(bs.reduce((a, b) => a + Number(b.total) - Number(b.amountPaid), 0), 2);
  });
});

describe('bank reconciliation', () => {
  it('imports without duplicates, matches equal amounts only, and locks what is reconciled', async () => {
    const b2 = await fm.post('/accounting/banks', { accountId: await ctx.account('1020'), bankName: 'Second', accountName: 'Second', accountNumber: '87654321' });
    const j = await sa.post('/accounting/journals', { date: d(-3), description: 'Funding', lines: [{ accountId: await ctx.account('1020'), debit: 5000 }, { accountId: await ctx.account('3100'), credit: 5000 }] });
    await fm.post(`/accounting/journals/${j.id}/post`);
    const at = (x: string) => `/accounting/banks/${b2.id}/${x}`;
    const lines = [{ date: d(-2), description: 'TRANSFER IN', amount: 5000 }, { date: d(-2), description: 'FEE', amount: -50 }];
    expect((await sa.post(at('import'), { lines })).imported).toBe(2);
    expect(await sa.post(at('import'), { lines })).toEqual({ imported: 0, skipped: 2 });
    let w = await sa.get(at('reconciliation'));
    await sa.post(at('match'), { statementLineId: w.statement.find((s: any) => s.description === 'FEE').id, journalLineId: w.ledger[0].id }, 400);
    expect((await sa.post(at('auto-match'))).matched).toBe(1);
    await sa.post(at('reconcile'), { statementDate: d(), statementBalance: 4950 }, 409); // the fee is not in the books yet
    const f = await sa.post('/accounting/journals', { date: d(-2), description: 'Fee', lines: [{ accountId: await ctx.account('5500'), debit: 50 }, { accountId: await ctx.account('1020'), credit: 50 }] });
    await fm.post(`/accounting/journals/${f.id}/post`); await sa.post(at('auto-match'));
    await sa.post(at('reconcile'), { statementDate: d(), statementBalance: 1 }, 400);
    await sa.post(at('reconcile'), { statementDate: d(), statementBalance: 4950 });
    w = await sa.get(at('reconciliation'));
    expect([w.statement.length, w.matched.length, w.ledger.length, w.history.length]).toEqual([0, 0, 0, 1]);
    const line = await ctx.db.bankStatementLine.findFirstOrThrow({ where: { bankAccountId: b2.id } });
    await sa.delete(at(`match/${line.id}`), undefined, 409);
  });
});
