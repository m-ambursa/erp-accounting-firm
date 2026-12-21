import { Injectable, NotFoundException } from '@nestjs/common';
import { D, sum } from '@ap/shared';
import { Decimal } from 'decimal.js';
import type { AccountType } from '../../generated/prisma/enums.js';
import { iso } from '../../core/http.js';
import { PrismaService } from '../../core/prisma.service.js';

export const CASH = 'Cash and bank';
export interface Balance { id: string; code: string; name: string; type: AccountType; category: string; cashFlow: string; debit: Decimal; credit: Decimal; net: Decimal }
export interface Section { name: string; rows: { code: string; name: string; amount: string }[]; total: string }

/** Read side of the ledger. Every figure is derived from posted lines; no running totals are stored. */
@Injectable()
export class LedgerService {
  constructor(private readonly db: PrismaService) {}

  /** Movement per account. `net` is debit minus credit. */
  async balances(o: { from?: Date; to?: Date; excludeClosing?: boolean }): Promise<Balance[]> {
    const [sums, accounts] = await Promise.all([
      this.db.journalLine.groupBy({ by: ['accountId'], where: { entry: { status: 'POSTED', date: { gte: o.from, lte: o.to }, type: o.excludeClosing ? { not: 'CLOSING' } : undefined } }, _sum: { debit: true, credit: true } }),
      this.db.account.findMany({ orderBy: { code: 'asc' } }),
    ]);
    const by = new Map(sums.map((s) => [s.accountId, s._sum]));
    return accounts.map((a) => {
      const debit = D(by.get(a.id)?.debit ?? 0);
      const credit = D(by.get(a.id)?.credit ?? 0);
      return { id: a.id, code: a.code, name: a.name, type: a.type, category: a.category, cashFlow: a.cashFlow, debit, credit, net: debit.minus(credit) };
    });
  }

  async trialBalance(asOf: Date) {
    const rows = (await this.balances({ to: asOf })).filter((b) => !b.net.isZero())
      .map((b) => ({ id: b.id, code: b.code, name: b.name, type: b.type, debit: Decimal.max(b.net, 0).toFixed(2), credit: Decimal.max(b.net.neg(), 0).toFixed(2) }));
    const debit = sum(rows.map((r) => r.debit));
    const credit = sum(rows.map((r) => r.credit));
    return { asOf: iso(asOf), rows, totals: { debit: debit.toFixed(2), credit: credit.toFixed(2) }, balanced: debit.equals(credit) };
  }

  private sections(rows: Balance[], sign: 1 | -1, fallback: string): Section[] {
    const groups = new Map<string, Balance[]>();
    for (const r of rows.filter((x) => !x.net.isZero())) groups.set(r.category || fallback, [...(groups.get(r.category || fallback) ?? []), r]);
    return [...groups].map(([name, rs]) => ({ name, rows: rs.map((r) => ({ code: r.code, name: r.name, amount: r.net.times(sign).toFixed(2) })), total: sum(rs.map((r) => r.net)).times(sign).toFixed(2) }));
  }

  async profitAndLoss(from: Date, to: Date) {
    const b = await this.balances({ from, to, excludeClosing: true });
    const income = b.filter((x) => x.type === 'INCOME');
    const expense = b.filter((x) => x.type === 'EXPENSE');
    const totalIncome = sum(income.map((x) => x.net)).neg();
    const totalExpense = sum(expense.map((x) => x.net));
    return { from: iso(from), to: iso(to), income: this.sections(income, -1, 'Income'), expenses: this.sections(expense, 1, 'Expenses'), totalIncome: totalIncome.toFixed(2), totalExpenses: totalExpense.toFixed(2), netProfit: totalIncome.minus(totalExpense).toFixed(2) };
  }

  async balanceSheet(asOf: Date) {
    const b = await this.balances({ to: asOf });
    const of = (t: AccountType) => b.filter((x) => x.type === t);
    const assets = sum(of('ASSET').map((x) => x.net));
    const liabilities = sum(of('LIABILITY').map((x) => x.net)).neg();
    const equity = sum(of('EQUITY').map((x) => x.net)).neg();
    // Profit not yet closed to retained earnings.
    const unclosed = sum([...of('INCOME'), ...of('EXPENSE')].map((x) => x.net)).neg();
    const total = liabilities.plus(equity).plus(unclosed);
    return {
      asOf: iso(asOf), assets: this.sections(of('ASSET'), 1, 'Assets'), liabilities: this.sections(of('LIABILITY'), -1, 'Liabilities'), equity: this.sections(of('EQUITY'), -1, 'Equity'),
      currentEarnings: unclosed.toFixed(2), totalAssets: assets.toFixed(2), totalLiabilities: liabilities.toFixed(2), totalEquity: equity.plus(unclosed).toFixed(2), totalLiabilitiesAndEquity: total.toFixed(2), balanced: assets.equals(total),
    };
  }

  /** Indirect method. Any balanced entry moves cash by exactly minus its non-cash lines, so this always reconciles. */
  async cashFlow(from: Date, to: Date) {
    const [move, opening] = await Promise.all([this.balances({ from, to, excludeClosing: true }), this.balances({ to: new Date(from.getTime() - 86_400_000) })]);
    const cash = (b: Balance[]) => sum(b.filter((x) => x.category === CASH).map((x) => x.net));
    const profit = sum(move.filter((x) => x.type === 'INCOME' || x.type === 'EXPENSE').map((x) => x.net)).neg();
    const other = move.filter((x) => x.type !== 'INCOME' && x.type !== 'EXPENSE' && x.category !== CASH && !x.net.isZero());
    const part = (k: string) => { const rows = other.filter((x) => x.cashFlow === k); return { rows: rows.map((r) => ({ code: r.code, name: r.name, amount: r.net.neg().toFixed(2) })), sum: sum(rows.map((r) => r.net)).neg() }; };
    const [op, inv, fin] = [part('OPERATING'), part('INVESTING'), part('FINANCING')];
    const operating = profit.plus(op.sum);
    const net = operating.plus(inv.sum).plus(fin.sum);
    return {
      from: iso(from), to: iso(to), netProfit: profit.toFixed(2), operating: { rows: op.rows, total: operating.toFixed(2) }, investing: { rows: inv.rows, total: inv.sum.toFixed(2) }, financing: { rows: fin.rows, total: fin.sum.toFixed(2) },
      netChange: net.toFixed(2), openingCash: cash(opening).toFixed(2), closingCash: cash(opening).plus(net).toFixed(2), reconciles: cash(move).equals(net),
    };
  }

  async accountLedger(accountId: string, from: Date | undefined, to: Date | undefined, skip = 0, take = 100) {
    const account = await this.db.account.findUnique({ where: { id: accountId } });
    if (!account) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Account not found.' });
    const where = { accountId, entry: { status: 'POSTED' as const, date: { gte: from, lte: to } } };
    const order = [{ entry: { date: 'asc' as const } }, { entry: { number: 'asc' as const } }, { lineNo: 'asc' as const }];
    const net = (s: { debit: unknown; credit: unknown }) => D((s.debit ?? 0) as Decimal).minus(D((s.credit ?? 0) as Decimal));
    const [before, total, totals, rows, prior] = await Promise.all([
      from ? this.db.journalLine.aggregate({ where: { accountId, entry: { status: 'POSTED', date: { lt: from } } }, _sum: { debit: true, credit: true } }) : null,
      this.db.journalLine.count({ where }),
      this.db.journalLine.aggregate({ where, _sum: { debit: true, credit: true } }),
      this.db.journalLine.findMany({ where, orderBy: order, skip, take, include: { entry: { select: { id: true, number: true, date: true, description: true, reference: true, type: true } } } }),
      skip ? this.db.journalLine.findMany({ where, orderBy: order, take: skip, select: { debit: true, credit: true } }) : [],
    ]);
    const opening = before ? net(before._sum) : new Decimal(0);
    // A credit-normal account reads naturally when its balance is shown the other way round.
    const sign = account.type === 'ASSET' || account.type === 'EXPENSE' ? 1 : -1;
    let run = prior.reduce((a, l) => a.plus(net(l)), opening);
    return {
      account, opening: opening.times(sign).toFixed(2), closing: opening.plus(net(totals._sum)).times(sign).toFixed(2), totals: { debit: D(totals._sum.debit ?? 0).toFixed(2), credit: D(totals._sum.credit ?? 0).toFixed(2) }, total,
      rows: rows.map((l) => { run = run.plus(net(l)); return { id: l.id, date: l.entry.date, entryId: l.entry.id, number: l.entry.number, type: l.entry.type, reference: l.entry.reference, description: l.description || l.entry.description, debit: l.debit, credit: l.credit, balance: run.times(sign).toFixed(2) }; }),
    };
  }

  async statements(from: Date, to: Date) {
    const [profitAndLoss, balanceSheet, cashFlow, trialBalance] = await Promise.all([this.profitAndLoss(from, to), this.balanceSheet(to), this.cashFlow(from, to), this.trialBalance(to)]);
    return { profitAndLoss, balanceSheet, cashFlow, trialBalance };
  }
}
export type Statements = Awaited<ReturnType<LedgerService['statements']>>;
