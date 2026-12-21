import { beforeAll, describe, expect, it } from 'vitest';
import { T, balance, books, boot, d, type Client, type Ctx } from './harness.js';

let ctx: Ctx; let fm: Client; let sa: Client; let ac: Client; let pa: Client; let mp: Client;
let cash: string, fees: string, rent: string, capital: string;
const entry = (amount: number, debit = cash, credit = capital, date = d()) => ({ date, description: 'Test entry', lines: [{ accountId: debit, debit: amount }, { accountId: credit, credit: amount }] });
const posted = async (...a: Parameters<typeof entry>) => { const j = await ac.post('/accounting/journals', entry(...a)); return fm.post(`/accounting/journals/${j.id}/post`); };

beforeAll(async () => {
  ctx = await boot();
  [fm, sa, ac, pa, mp] = await Promise.all(['finance_manager', 'senior_accountant', 'accountant', 'partner', 'managing_partner'].map((r) => ctx.as(r))) as unknown as [Client, Client, Client, Client, Client];
  await books(ctx, fm);
  [cash, fees, rent, capital] = await Promise.all(['1010', '4100', '5200', '3100'].map(ctx.account)) as [string, string, string, string];
});

describe('double entry', () => {
  it('refuses entries that do not balance, have one side, or both sides on a line', async () => {
    const bad = [
      [{ accountId: cash, debit: 100 }, { accountId: capital, credit: 99.99 }], [{ accountId: cash, debit: 100 }],
      [{ accountId: cash, debit: 100, credit: 100 }, { accountId: capital, credit: 0 }], [{ accountId: cash, debit: -5 }, { accountId: capital, credit: -5 }], [{ accountId: cash, debit: 1.005 }, { accountId: capital, credit: 1.005 }],
    ];
    for (const lines of bad) await ac.post('/accounting/journals', { ...entry(1), lines }, 422);
  });
  it('drafts do not touch balances; posting does', async () => {
    const before = await balance(ctx, '1010');
    const j = await ac.post('/accounting/journals', entry(1234.56));
    expect(j.number).toMatch(/^DRAFT-/);
    expect(await balance(ctx, '1010')).toBe(before);
    const p = await fm.post(`/accounting/journals/${j.id}/post`);
    expect(p.number).toMatch(/^JE-\d{4}-\d{4}$/);
    expect(await balance(ctx, '1010')).toBeCloseTo(before + 1234.56, 2);
  });
  it('only posters may post, and never their own entry', async () => {
    const j = await ac.post('/accounting/journals', entry(10));
    await ac.post(`/accounting/journals/${j.id}/post`, undefined, 403);
    const own = await sa.post('/accounting/journals', entry(10));
    await sa.post(`/accounting/journals/${own.id}/post`, undefined, 403);
    await sa.post(`/accounting/journals/${j.id}/post`);
  });
  it('headings and retired accounts take no postings', async () => {
    const j = await ac.post('/accounting/journals', entry(10, await ctx.account('1000'))).catch((e: Error) => e);
    expect(String(j)).toMatch(/heading/i);
  });
});

describe('posted entries are permanent', () => {
  it('through the API', async () => {
    const p = await posted(500);
    await ac.put(`/accounting/journals/${p.id}`, entry(1), 409);
    await ac.delete(`/accounting/journals/${p.id}`, undefined, 409);
    await fm.post(`/accounting/journals/${p.id}/post`, undefined, 409);
  });
  it('and in the database itself, whatever the application does', async () => {
    const p = await posted(500);
    const sql = (q: string) => ctx.db.$executeRawUnsafe(q);
    await expect(sql(`UPDATE "JournalEntry" SET "description"='x' WHERE id='${p.id}'`)).rejects.toThrow(/cannot be changed/);
    await expect(sql(`DELETE FROM "JournalEntry" WHERE id='${p.id}'`)).rejects.toThrow(/cannot be changed/);
    await expect(sql(`UPDATE "JournalLine" SET "debit"=1 WHERE "entryId"='${p.id}' AND "debit">0`)).rejects.toThrow(/cannot be changed/);
    await expect(sql(`INSERT INTO "JournalLine"(id,"entryId","lineNo","accountId","debit") VALUES (gen_random_uuid(),'${p.id}',9,'${cash}',5)`)).rejects.toThrow(/cannot be changed/);
  });
  it('the database refuses to post an unbalanced or directly inserted entry', async () => {
    const j = await ac.post('/accounting/journals', entry(100));
    await ctx.db.journalLine.updateMany({ where: { entryId: j.id, debit: { gt: 0 } }, data: { debit: 90 } });
    await expect(ctx.db.journalEntry.update({ where: { id: j.id }, data: { status: 'POSTED', postedById: fm.id, postedAt: new Date() } })).rejects.toThrow(/does not balance/);
    await expect(ctx.db.journalEntry.create({ data: { number: 'X1', date: T, periodId: j.periodId, description: 'x', status: 'POSTED', createdById: fm.id } })).rejects.toThrow(/created as drafts/);
    await ac.delete(`/accounting/journals/${j.id}`);
  });
  it('a reversal mirrors the entry once and links the two', async () => {
    const before = await balance(ctx, '1010');
    const p = await posted(750);
    await ac.post(`/accounting/journals/${p.id}/reverse`, { date: d(), reason: 'Wrong amount' }, 403);
    await fm.post(`/accounting/journals/${p.id}/reverse`, { date: d(), reason: 'Wrong amount' });
    expect(await balance(ctx, '1010')).toBeCloseTo(before, 2);
    await fm.post(`/accounting/journals/${p.id}/reverse`, { date: d(), reason: 'Again' }, 409);
    expect((await fm.get(`/accounting/journals/${p.id}`)).reversedBy.number).toMatch(/^JE-/);
  });
});

describe('periods and numbers', () => {
  it('numbers have no gaps or repeats under concurrent posting', async () => {
    const js = await Promise.all(Array.from({ length: 12 }, () => ac.post('/accounting/journals', entry(1))));
    await Promise.all(js.map((j) => fm.post(`/accounting/journals/${j.id}/post`)));
    const ns = (await ctx.db.journalEntry.findMany({ where: { status: 'POSTED', number: { startsWith: `JE-${T.getUTCFullYear()}` } } })).map((x) => Number(x.number.split('-')[2])).sort((a, b) => a - b);
    expect(ns).toEqual(Array.from({ length: ns.length }, (_, i) => i + 1));
  });
  it('a closed month takes no entries until it is reopened', async () => {
    const lastYear = T.getUTCFullYear() - 1;
    const period = await ctx.db.accountingPeriod.findUniqueOrThrow({ where: { startDate: new Date(`${lastYear}-03-01`) } });
    await ac.post(`/accounting/periods/${period.id}/close`, undefined, 403);
    await fm.post(`/accounting/periods/${period.id}/close`);
    expect((await ac.post('/accounting/journals', entry(5, cash, capital, `${lastYear}-03-10`), 409)).code).toBe('PERIOD_CLOSED');
    await fm.post(`/accounting/periods/${period.id}/reopen`);
    await ac.post('/accounting/journals', entry(5, cash, capital, `${lastYear}-03-10`)).then((j) => ac.delete(`/accounting/journals/${j.id}`));
  });
  it('closing a year moves its profit to retained earnings and locks it', async () => {
    const y = T.getUTCFullYear() - 1;
    await posted(1000, cash, fees, `${y}-05-05`); await posted(300, rent, cash, `${y}-06-06`);
    const year = await ctx.db.fiscalYear.findUniqueOrThrow({ where: { name: `FY ${y}` } });
    const before = await balance(ctx, '3200');
    await fm.post(`/accounting/years/${year.id}/close`);
    expect(before - (await balance(ctx, '3200'))).toBeCloseTo(700, 2);
    await ac.post('/accounting/journals', entry(5, cash, capital, `${y}-05-10`), 409);
    const st = await fm.get(`/ledger/statements?from=${y}-01-01&to=${y}-12-31`);
    expect(Number(st.profitAndLoss.netProfit)).toBe(700); // the closing entry does not hide the year's result
    expect(st.balanceSheet.balanced).toBe(true); expect(st.cashFlow.reconciles).toBe(true); expect(st.trialBalance.balanced).toBe(true);
  });
});

describe('statements and logs', () => {
  it('only a partner approves financial statements, and the approved figures are frozen', async () => {
    await posted(9000, cash, fees); await posted(2500, rent, cash);
    const range = { startDate: `${T.getUTCFullYear()}-01-01`, endDate: d() };
    const pkg = await fm.post('/ledger/packages', { title: 'To date', ...range });
    await fm.post(`/ledger/packages/${pkg.id}/decide`, { approve: true }, 403); await sa.post(`/ledger/packages/${pkg.id}/decide`, { approve: true }, 403);
    await pa.post(`/ledger/packages/${pkg.id}/decide`, { approve: true, note: 'Agreed' });
    await pa.post(`/ledger/packages/${pkg.id}/decide`, { approve: false }, 409);
    const profit = (await fm.get(`/ledger/packages/${pkg.id}`)).snapshot.profitAndLoss.netProfit;
    await posted(1, cash, fees);
    expect((await fm.get(`/ledger/packages/${pkg.id}`)).snapshot.profitAndLoss.netProfit).toBe(profit);
    const own = await mp.post('/ledger/packages', { title: 'Own', ...range });
    await mp.post(`/ledger/packages/${own.id}/decide`, { approve: true }, 403);
  });
  it('assets equal liabilities plus equity, and the trial balance agrees', async () => {
    const st = await fm.get(`/ledger/statements?from=${T.getUTCFullYear()}-01-01&to=${d()}`);
    expect(st.balanceSheet.totalAssets).toBe(st.balanceSheet.totalLiabilitiesAndEquity);
    expect(st.trialBalance.totals.debit).toBe(st.trialBalance.totals.credit);
    expect(st.cashFlow.reconciles).toBe(true);
  });
  it('the activity and sign-in logs cannot be edited or deleted', async () => {
    await expect(ctx.db.activityLog.deleteMany()).rejects.toThrow(/append-only/);
    await expect(ctx.db.activityLog.updateMany({ data: { summary: 'x' } })).rejects.toThrow(/append-only/);
    await expect(ctx.db.loginEvent.deleteMany()).rejects.toThrow(/append-only/);
    expect(await ctx.db.activityLog.count({ where: { action: 'journal.post' } })).toBeGreaterThan(5);
  });
});
