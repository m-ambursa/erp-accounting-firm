import { Injectable } from '@nestjs/common';
import type { bankAccountSchema, matchSchema, reconcileSchema, statementImportSchema } from '@ap/shared';
import { D, sum } from '@ap/shared';
import type { z } from 'zod';
import { ActivityService } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { conflict, day, invalid, iso } from '../../core/http.js';
import { PrismaService } from '../../core/prisma.service.js';
import { CASH } from '../ledger/ledger.service.js';

const WINDOW = 7 * 86_400_000;

@Injectable()
export class BankingService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  options() { return this.db.bankAccount.findMany({ where: { isActive: true }, select: { id: true, bankName: true, accountName: true }, orderBy: { bankName: 'asc' } }); }
  async list() {
    const rows = await this.db.bankAccount.findMany({ include: { account: { select: { code: true, name: true } }, reconciliations: { orderBy: { statementDate: 'desc' }, take: 1 }, _count: { select: { statementLines: { where: { journalLineId: null } } } } }, orderBy: { bankName: 'asc' } });
    return Promise.all(rows.map(async (b) => {
      const s = await this.db.journalLine.aggregate({ where: { accountId: b.accountId, entry: { status: 'POSTED' } }, _sum: { debit: true, credit: true } });
      return { ...b, balance: D(s._sum.debit ?? 0).minus(D(s._sum.credit ?? 0)).toFixed(2) };
    }));
  }
  async create(u: AuthUser, b: z.output<typeof bankAccountSchema>) {
    const a = await this.db.account.findUniqueOrThrow({ where: { id: b.accountId }, include: { _count: { select: { children: true } } } });
    if (a.type !== 'ASSET' || a.isSystem || a._count.children) throw invalid('Choose an asset account set aside for this bank account.');
    return this.db.$transaction(async (tx) => {
      await tx.account.update({ where: { id: a.id }, data: { category: CASH } });
      const x = await tx.bankAccount.create({ data: b });
      await this.activity.log(u, { module: 'accounting', action: 'bank.create', entityType: 'BankAccount', entityId: x.id, summary: `Added bank account ${b.bankName} ${b.accountName}` }, tx);
      return x;
    });
  }

  async importLines(u: AuthUser, id: string, b: z.output<typeof statementImportSchema>) {
    await this.db.bankAccount.findUniqueOrThrow({ where: { id } });
    const last = await this.db.bankReconciliation.findFirst({ where: { bankAccountId: id }, orderBy: { statementDate: 'desc' } });
    // Uploading an overlapping statement must not duplicate lines. Identical lines
    // within one file are real (two equal charges), so they are counted, not merged.
    const key = (l: { date: Date | string; description: string; reference?: string | null; amount: unknown }) => [typeof l.date === 'string' ? l.date : iso(l.date), l.description, l.reference ?? '', D(l.amount as number).toFixed(2)].join('|');
    const dates = b.lines.map((l) => l.date).sort();
    const existing = await this.db.bankStatementLine.findMany({ where: { bankAccountId: id, date: { gte: day(dates[0]!), lte: day(dates.at(-1)!) } } });
    const have = new Map<string, number>();
    existing.forEach((l) => have.set(key(l), (have.get(key(l)) ?? 0) + 1));
    const fresh = b.lines.filter((l) => { const n = have.get(key(l)) ?? 0; if (n) have.set(key(l), n - 1); return !n; });
    if (last && fresh.some((l) => day(l.date) <= last.statementDate)) throw conflict(`This file has new lines dated on or before the last reconciliation (${iso(last.statementDate)}).`);
    await this.db.bankStatementLine.createMany({ data: fresh.map((l) => ({ ...l, date: day(l.date), bankAccountId: id })) });
    await this.activity.log(u, { module: 'accounting', action: 'bank.import', entityType: 'BankAccount', entityId: id, summary: `Imported ${fresh.length} statement lines` });
    return { imported: fresh.length, skipped: b.lines.length - fresh.length };
  }

  private open(accountId: string) {
    return this.db.journalLine.findMany({ where: { accountId, entry: { status: 'POSTED' }, bankMatch: null }, include: { entry: { select: { id: true, number: true, date: true, description: true, reference: true } } }, orderBy: { entry: { date: 'asc' } }, take: 1000 });
  }
  async workspace(id: string) {
    const bank = await this.db.bankAccount.findUniqueOrThrow({ where: { id }, include: { account: true } });
    const [statement, ledger, matched, history] = await Promise.all([
      this.db.bankStatementLine.findMany({ where: { bankAccountId: id, journalLineId: null }, orderBy: { date: 'asc' }, take: 1000 }), this.open(bank.accountId),
      this.db.bankStatementLine.findMany({ where: { bankAccountId: id, journalLineId: { not: null }, reconciliationId: null }, include: { journalLine: { include: { entry: { select: { number: true, date: true, description: true } } } } }, orderBy: { date: 'asc' } }),
      this.db.bankReconciliation.findMany({ where: { bankAccountId: id }, orderBy: { statementDate: 'desc' } }),
    ]);
    return { bank, statement, matched, history, ledger: ledger.map((l) => ({ id: l.id, date: l.entry.date, number: l.entry.number, entryId: l.entry.id, reference: l.entry.reference, description: l.description || l.entry.description, amount: D(l.debit).minus(D(l.credit)).toFixed(2) })) };
  }
  async match(u: AuthUser, id: string, b: z.output<typeof matchSchema>) {
    const bank = await this.db.bankAccount.findUniqueOrThrow({ where: { id } });
    const s = await this.db.bankStatementLine.findUniqueOrThrow({ where: { id: b.statementLineId, bankAccountId: id } });
    const l = await this.db.journalLine.findFirst({ where: { id: b.journalLineId, accountId: bank.accountId, entry: { status: 'POSTED' } } });
    if (!l) throw invalid('That ledger line is not on this bank account.');
    if (!D(l.debit).minus(D(l.credit)).equals(D(s.amount))) throw invalid('The amounts differ, so these lines cannot be matched.');
    const { count } = await this.db.bankStatementLine.updateMany({ where: { id: s.id, journalLineId: null }, data: { journalLineId: l.id, matchedAt: new Date(), matchedById: u.id } });
    if (!count) throw conflict('That statement line is already matched.');
  }
  async unmatch(id: string, lineId: string) {
    const { count } = await this.db.bankStatementLine.updateMany({ where: { id: lineId, bankAccountId: id, reconciliationId: null }, data: { journalLineId: null, matchedAt: null, matchedById: null } });
    if (!count) throw conflict('This line is part of a completed reconciliation.');
  }
  /** Pairs lines of equal amount within a week, and only where there is a single candidate each way. */
  async autoMatch(u: AuthUser, id: string) {
    const w = await this.workspace(id);
    const fits = (s: (typeof w.statement)[number], l: (typeof w.ledger)[number]) => D(s.amount).equals(D(l.amount)) && Math.abs(s.date.getTime() - l.date.getTime()) <= WINDOW;
    const pairs = w.statement.flatMap((s) => {
      const c = w.ledger.filter((l) => fits(s, l));
      return c.length === 1 && w.statement.filter((o) => fits(o, c[0]!)).length === 1 ? [{ s: s.id, l: c[0]!.id }] : [];
    });
    await this.db.$transaction(pairs.map((p) => this.db.bankStatementLine.updateMany({ where: { id: p.s, journalLineId: null }, data: { journalLineId: p.l, matchedAt: new Date(), matchedById: u.id } })));
    return { matched: pairs.length };
  }
  async reconcile(u: AuthUser, id: string, b: z.output<typeof reconcileSchema>) {
    const bank = await this.db.bankAccount.findUniqueOrThrow({ where: { id } });
    const to = day(b.statementDate);
    const lines = await this.db.bankStatementLine.findMany({ where: { bankAccountId: id, date: { lte: to } } });
    const open = lines.filter((l) => !l.journalLineId).length;
    if (open) throw conflict(`${open} statement line${open > 1 ? 's are' : ' is'} still unmatched up to this date.`);
    const cleared = sum(lines.map((l) => l.amount));
    if (!cleared.equals(D(b.statementBalance))) throw invalid(`The matched lines add up to ${cleared.toFixed(2)}, which is ${D(b.statementBalance).minus(cleared).toFixed(2)} away from the statement balance.`);
    const g = await this.db.journalLine.aggregate({ where: { accountId: bank.accountId, entry: { status: 'POSTED', date: { lte: to } } }, _sum: { debit: true, credit: true } });
    const ledger = D(g._sum.debit ?? 0).minus(D(g._sum.credit ?? 0));
    return this.db.$transaction(async (tx) => {
      const r = await tx.bankReconciliation.create({ data: { bankAccountId: id, statementDate: to, statementBalance: b.statementBalance, ledgerBalance: ledger.toFixed(2), outstanding: ledger.minus(cleared).toFixed(2), completedById: u.id } });
      await tx.bankStatementLine.updateMany({ where: { bankAccountId: id, date: { lte: to }, reconciliationId: null }, data: { reconciliationId: r.id } });
      await this.activity.log(u, { module: 'accounting', action: 'bank.reconcile', entityType: 'BankAccount', entityId: id, summary: `Reconciled ${bank.bankName} to ${b.statementDate}` }, tx);
      return r;
    });
  }
}
