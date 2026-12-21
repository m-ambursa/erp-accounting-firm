import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { accountSchema, accountUpdateSchema, fiscalYearSchema, journalSchema, reverseSchema } from '@ap/shared';
import { dateOnly, listQuery, sum } from '@ap/shared';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { ActivityService, diff } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { conflict, day, invalid, iso, like, orderBy, page, paging } from '../../core/http.js';
import { ACC } from '../../core/ledger-accounts.js';
import { NotifyService } from '../../core/notify.service.js';
import { PostingService } from '../../core/posting.service.js';
import { PrismaService, type Tx } from '../../core/prisma.service.js';
import { SettingsStore } from '../../core/settings.store.js';
import { LedgerService } from '../ledger/ledger.service.js';

export const journalQuery = listQuery.extend({ status: z.enum(['DRAFT', 'SUBMITTED', 'POSTED']).optional(), type: z.enum(['GENERAL', 'ADJUSTING', 'SYSTEM', 'REVERSAL', 'CLOSING']).optional(), from: dateOnly.optional(), to: dateOnly.optional() });
type JournalInput = z.output<typeof journalSchema>;
const person = { select: { id: true, firstName: true, lastName: true } };

@Injectable()
export class AccountingService {
  constructor(private readonly db: PrismaService, private readonly posting: PostingService, private readonly ledger: LedgerService, private readonly activity: ActivityService, private readonly settings: SettingsStore, private readonly notify: NotifyService) {}

  // ── chart of accounts ──
  async accounts() {
    const [rows, balances] = await Promise.all([this.db.account.findMany({ orderBy: { code: 'asc' }, include: { _count: { select: { children: true } } } }), this.ledger.balances({})]);
    const net = new Map(balances.map((b) => [b.id, b.net]));
    return rows.map(({ _count, ...a }) => ({ ...a, isHeading: _count.children > 0, balance: net.get(a.id)!.times(a.type === 'ASSET' || a.type === 'EXPENSE' ? 1 : -1).toFixed(2) }));
  }
  /** For pickers. Carries no balances, so it is safe for people without ledger access. */
  async accountOptions(type?: string) {
    return this.db.account.findMany({ where: { isActive: true, children: { none: {} }, ...(type ? { type: type as 'EXPENSE' } : {}) }, select: { id: true, code: true, name: true, type: true }, orderBy: { code: 'asc' } });
  }
  async createAccount(u: AuthUser, b: z.output<typeof accountSchema>) {
    if (b.parentId) {
      const parent = await this.db.account.findUniqueOrThrow({ where: { id: b.parentId }, include: { _count: { select: { lines: true } } } });
      if (parent.type !== b.type) throw invalid('A sub-account must have the same type as its parent.');
      if (parent._count.lines || parent.isSystem) throw conflict(`${parent.code} ${parent.name} already carries postings, so it cannot become a heading.`);
    }
    const a = await this.db.account.create({ data: b });
    await this.activity.log(u, { module: 'accounting', action: 'account.create', entityType: 'Account', entityId: a.id, summary: `Added account ${a.code} ${a.name}` });
    return a;
  }
  async updateAccount(u: AuthUser, id: string, b: z.output<typeof accountUpdateSchema>) {
    const before = await this.db.account.findUniqueOrThrow({ where: { id }, include: { bankAccount: true } });
    if (b.isActive === false && before.isSystem) throw conflict('Automatic postings depend on this account, so it must stay active.');
    if (b.category !== undefined && b.category !== before.category && before.bankAccount) throw conflict('The category of a bank account’s ledger account cannot change.');
    const a = await this.db.account.update({ where: { id }, data: b });
    await this.activity.log(u, { module: 'accounting', action: 'account.update', entityType: 'Account', entityId: id, summary: `Updated account ${a.code} ${a.name}`, changes: diff(before, b) });
    return a;
  }

  // ── journals ──
  async journals(q: z.output<typeof journalQuery>) {
    const where: Prisma.JournalEntryWhereInput = { status: q.status, type: q.type, date: { gte: q.from ? day(q.from) : undefined, lte: q.to ? day(q.to) : undefined }, ...(q.q ? { OR: [{ number: like(q.q) }, { description: like(q.q) }, { reference: like(q.q) }] } : {}) };
    const r = await page(q, this.db.journalEntry.findMany({ where, include: { createdBy: person, reversedBy: { select: { id: true, number: true } }, lines: { select: { debit: true } } }, ...paging(q), orderBy: orderBy(q, ['number', 'date', 'status', 'type'], { createdAt: 'desc' }) }), this.db.journalEntry.count({ where }));
    return { ...r, data: r.data.map(({ lines, ...e }) => ({ ...e, amount: sum(lines.map((l) => l.debit)).toFixed(2) })) };
  }
  async journal(id: string) {
    const e = await this.db.journalEntry.findUnique({ where: { id }, include: { period: { select: { name: true, status: true } }, createdBy: person, postedBy: person, reversalOf: { select: { id: true, number: true } }, reversedBy: { select: { id: true, number: true } }, lines: { orderBy: { lineNo: 'asc' }, include: { account: { select: { id: true, code: true, name: true } } } } } });
    if (!e) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Journal entry not found.' });
    return e;
  }
  private async lines(tx: Tx, b: JournalInput) {
    const ids = [...new Set(b.lines.map((l) => l.accountId))];
    const ok = await tx.account.findMany({ where: { id: { in: ids } }, include: { _count: { select: { children: true } } } });
    for (const id of ids) {
      const a = ok.find((x) => x.id === id);
      if (!a) throw invalid('An account on this entry does not exist.');
      if (!a.isActive || a._count.children) throw invalid(`${a.code} ${a.name} is ${a.isActive ? 'a heading' : 'inactive'} and cannot take postings.`);
    }
    return b.lines.map((l, i) => ({ lineNo: i + 1, accountId: l.accountId, description: l.description, debit: l.debit as number, credit: l.credit as number }));
  }
  /** Drafts carry a temporary number; the real one is given at posting, so the sequence has no gaps. */
  createJournal(u: AuthUser, b: JournalInput) {
    return this.db.$transaction(async (tx) => {
      const period = await this.posting.openPeriod(tx, day(b.date));
      const e = await tx.journalEntry.create({ data: { number: `DRAFT-${randomUUID().slice(0, 8).toUpperCase()}`, date: day(b.date), periodId: period.id, type: b.type, description: b.description, reference: b.reference, createdById: u.id, lines: { create: await this.lines(tx, b) } } });
      await this.activity.log(u, { module: 'accounting', action: 'journal.create', entityType: 'JournalEntry', entityId: e.id, summary: `Drafted journal “${e.description}”` }, tx);
      return e;
    });
  }
  private async editable(id: string) {
    const e = await this.journal(id);
    if (e.status === 'POSTED') throw conflict('Posted entries cannot be changed. Reverse this entry instead.');
    return e;
  }
  async updateJournal(u: AuthUser, id: string, b: JournalInput) {
    const before = await this.editable(id);
    if (before.status !== 'DRAFT') throw conflict('Return the entry to draft before editing it.');
    return this.db.$transaction(async (tx) => {
      const period = await this.posting.openPeriod(tx, day(b.date));
      await tx.journalLine.deleteMany({ where: { entryId: id } });
      const e = await tx.journalEntry.update({ where: { id }, data: { date: day(b.date), periodId: period.id, type: b.type, description: b.description, reference: b.reference, createdById: u.id, lines: { create: await this.lines(tx, b) } } });
      await this.activity.log(u, { module: 'accounting', action: 'journal.update', entityType: 'JournalEntry', entityId: id, summary: `Edited draft journal “${e.description}”` }, tx);
      return e;
    });
  }
  async submitJournal(u: AuthUser, id: string, submit: boolean) {
    const e = await this.editable(id);
    await this.db.journalEntry.update({ where: { id }, data: { status: submit ? 'SUBMITTED' : 'DRAFT' } });
    await this.activity.log(u, { module: 'accounting', action: submit ? 'journal.submit' : 'journal.return', entityType: 'JournalEntry', entityId: id, summary: `${submit ? 'Submitted' : 'Returned'} journal “${e.description}”` });
    if (submit) await this.notify.send(await this.notify.holders('accounting.post', u.id), { type: 'approval', title: 'A journal is ready to post', body: e.description, link: `/accounting/journals/${id}` });
    else if (e.createdById !== u.id) await this.notify.send([e.createdById], { type: 'approval', title: 'Your journal was returned to draft', body: e.description, link: `/accounting/journals/${id}` });
  }
  async postJournal(u: AuthUser, id: string) {
    const e = await this.editable(id);
    if (e.createdById === u.id && (await this.settings.get('accounting')).requireSeparatePoster) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Someone other than the person who prepared this entry must post it.' });
    return this.db.$transaction(async (tx) => {
      // Lock first, so two people cannot post the same draft.
      const [row] = await tx.$queryRaw<{ status: string }[]>`SELECT "status"::text FROM "JournalEntry" WHERE "id" = ${id}::uuid FOR UPDATE`;
      if (!row || row.status === 'POSTED') throw conflict('This entry was already posted.');
      await this.posting.openPeriod(tx, e.date);
      await tx.journalEntry.update({ where: { id }, data: { number: await this.posting.nextNumber(tx, 'journal', 'JE', e.date) } });
      const p = await this.posting.finalise(tx, u.id, id);
      await this.activity.log(u, { module: 'accounting', action: 'journal.post', entityType: 'JournalEntry', entityId: id, summary: `Posted journal ${p.number}` }, tx);
      return p;
    });
  }
  async deleteJournal(u: AuthUser, id: string) {
    const e = await this.editable(id);
    if (e.createdById !== u.id && !u.can('accounting.post')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only its author or someone who can post may delete this draft.' });
    await this.db.journalEntry.delete({ where: { id } });
    await this.activity.log(u, { module: 'accounting', action: 'journal.delete', entityType: 'JournalEntry', entityId: id, summary: `Deleted draft journal “${e.description}”` });
  }
  async reverseJournal(u: AuthUser, id: string, b: z.output<typeof reverseSchema>) {
    const e = await this.journal(id);
    const where: Record<string, string> = { Invoice: 'Void the invoice or raise a credit note instead.', Payment: 'Reverse the payment under Payments instead.', Bill: 'Void the bill under Payables instead.', CreditNote: 'Raise a new invoice for the amount instead.' };
    if (e.sourceType && where[e.sourceType]) throw conflict(`This entry belongs to another record. ${where[e.sourceType]}`);
    if (e.type === 'CLOSING') throw conflict('A year-end closing entry cannot be reversed.');
    return this.db.$transaction(async (tx) => {
      const r = await this.posting.reverse(tx, u.id, id, day(b.date), b.reason);
      await this.undoSource(tx, e);
      await this.activity.log(u, { module: 'accounting', action: 'journal.reverse', entityType: 'JournalEntry', entityId: id, summary: `Reversed ${e.number} with ${r.number}: ${b.reason}` }, tx);
      return r;
    });
  }

  /** Keeps the expense, bill payment or payroll behind an entry in step with its reversal. */
  private async undoSource(tx: Tx, e: { id: string; sourceType: string | null }) {
    if (e.sourceType === 'Expense') await tx.expense.update({ where: { id: (await tx.expense.findFirstOrThrow({ where: { journalEntryId: e.id } })).id }, data: { status: 'REVERSED' } });
    if (e.sourceType === 'BillPayment') {
      const p = await tx.billPayment.findFirstOrThrow({ where: { journalEntryId: e.id } });
      await tx.$queryRaw`SELECT "id" FROM "Bill" WHERE "id" = ${p.billId}::uuid FOR UPDATE`;
      const bill = await tx.bill.findUniqueOrThrow({ where: { id: p.billId } });
      const paid = sum([bill.amountPaid]).minus(sum([p.amount, p.whtAmount]));
      await tx.billPayment.update({ where: { id: p.id }, data: { reversedAt: new Date() } });
      await tx.bill.update({ where: { id: bill.id }, data: { amountPaid: paid.toFixed(2), status: paid.isZero() ? 'APPROVED' : 'PARTIALLY_PAID' } });
    }
    if (e.sourceType === 'PayrollRun') {
      const run = await tx.payrollRun.findFirstOrThrow({ where: { OR: [{ journalEntryId: e.id }, { paymentEntryId: e.id }] } });
      if (run.paymentEntryId === e.id) await tx.payrollRun.update({ where: { id: run.id }, data: { status: 'APPROVED', paymentEntryId: null } });
      else if (run.status === 'PAID') throw conflict('Reverse the salary payment before the payroll itself.');
      else await tx.payrollRun.update({ where: { id: run.id }, data: { status: 'DRAFT', journalEntryId: null, approvedById: null } });
    }
  }

  // ── years and periods ──
  years() { return this.db.fiscalYear.findMany({ orderBy: { startDate: 'desc' }, include: { periods: { orderBy: { startDate: 'asc' }, include: { _count: { select: { entries: { where: { status: { not: 'POSTED' } } } } } } } } }); }
  async createYear(u: AuthUser, b: z.output<typeof fiscalYearSchema>) {
    const start = day(b.startDate);
    if (start.getUTCDate() !== 1) throw invalid('A financial year must start on the first day of a month.');
    const last = await this.db.fiscalYear.findFirst({ orderBy: { endDate: 'desc' } });
    if (last && start.getTime() !== last.endDate.getTime() + 86_400_000) throw invalid(`The next year must start on ${iso(new Date(last.endDate.getTime() + 86_400_000))}, straight after ${last.name}.`);
    const at = (m: number, d: number) => new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + m, d));
    const y = await this.db.fiscalYear.create({ data: { name: b.name, startDate: start, endDate: at(12, 0), periods: { create: Array.from({ length: 12 }, (_, i) => ({ name: at(i, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }), startDate: at(i, 1), endDate: at(i + 1, 0) })) } } });
    await this.activity.log(u, { module: 'accounting', action: 'year.create', entityType: 'FiscalYear', entityId: y.id, summary: `Created financial year ${y.name}` });
    return y;
  }
  async setPeriod(u: AuthUser, id: string, close: boolean) {
    const p = await this.db.accountingPeriod.findUniqueOrThrow({ where: { id }, include: { fiscalYear: true, _count: { select: { entries: { where: { status: { not: 'POSTED' } } } } } } });
    if (p.fiscalYear.closedAt) throw conflict(`${p.fiscalYear.name} is closed.`);
    if (close && p._count.entries) throw conflict(`${p.name} still has ${p._count.entries} unposted journal${p._count.entries > 1 ? 's' : ''}. Post or delete them first.`);
    await this.db.accountingPeriod.update({ where: { id }, data: { status: close ? 'CLOSED' : 'OPEN', closedAt: close ? new Date() : null } });
    await this.activity.log(u, { module: 'accounting', action: close ? 'period.close' : 'period.reopen', entityType: 'AccountingPeriod', entityId: id, summary: `${close ? 'Closed' : 'Reopened'} ${p.name}` });
  }
  /** Moves the year's income and expenses to retained earnings, then locks it. */
  async closeYear(u: AuthUser, id: string) {
    const y = await this.db.fiscalYear.findUniqueOrThrow({ where: { id }, include: { periods: { orderBy: { startDate: 'asc' } } } });
    if (y.closedAt) throw conflict(`${y.name} is already closed.`);
    if (await this.db.fiscalYear.count({ where: { closedAt: null, endDate: { lt: y.startDate } } })) throw conflict('Close the earlier financial year first.');
    const pending = await this.db.journalEntry.count({ where: { period: { fiscalYearId: id }, status: { not: 'POSTED' } } });
    if (pending) throw conflict(`${y.name} still has ${pending} unposted journal${pending > 1 ? 's' : ''}.`);
    const last = y.periods.at(-1)!;
    return this.db.$transaction(async (tx) => {
      // Stop other postings into the year before the balances are read.
      await tx.$queryRaw`SELECT "id" FROM "AccountingPeriod" WHERE "fiscalYearId" = ${id}::uuid FOR UPDATE`;
      await tx.accountingPeriod.updateMany({ where: { fiscalYearId: id, id: { not: last.id } }, data: { status: 'CLOSED', closedAt: new Date() } });
      await tx.accountingPeriod.update({ where: { id: last.id }, data: { status: 'OPEN' } });
      const rows = await tx.journalLine.groupBy({ by: ['accountId'], where: { entry: { status: 'POSTED', date: { gte: y.startDate, lte: y.endDate } }, account: { type: { in: ['INCOME', 'EXPENSE'] } } }, _sum: { debit: true, credit: true } });
      const nets = rows.map((r) => ({ id: r.accountId, net: sum([r._sum.debit ?? 0]).minus(sum([r._sum.credit ?? 0])) })).filter((r) => !r.net.isZero());
      let entry = null;
      if (nets.length) {
        const profit = sum(nets.map((n) => n.net)).neg();
        entry = await this.posting.post(tx, u.id, { date: y.endDate, type: 'CLOSING', description: `Year-end close, ${y.name}`, lines: [
          ...nets.map((n) => ({ account: { id: n.id }, debit: n.net.lt(0) ? n.net.abs() : 0, credit: n.net.gt(0) ? n.net : 0 })),
          { account: { code: ACC.RETAINED }, debit: profit.lt(0) ? profit.abs() : 0, credit: profit.gt(0) ? profit : 0 },
        ] });
      }
      await tx.accountingPeriod.update({ where: { id: last.id }, data: { status: 'CLOSED', closedAt: new Date() } });
      await tx.fiscalYear.update({ where: { id }, data: { closedAt: new Date() } });
      await this.activity.log(u, { module: 'accounting', action: 'year.close', entityType: 'FiscalYear', entityId: id, summary: `Closed ${y.name}${entry ? ` with ${entry.number}` : ''}` }, tx);
      return entry;
    });
  }
}
