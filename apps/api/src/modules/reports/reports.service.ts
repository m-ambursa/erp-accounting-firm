import { Injectable, NotFoundException } from '@nestjs/common';
import { ageingBucket, AGEING_BUCKETS, D, round2, sum, type Amount } from '@ap/shared';
import type { PermissionKey } from '@ap/types';
import { AccessService } from '../../core/access.service.js';
import type { AuthUser } from '../../core/auth.js';
import { iso } from '../../core/http.js';
import type { Column, ReportTable } from '../../core/output.js';
import { PrismaService } from '../../core/prisma.service.js';
import { profitability } from '../engagements/engagements.service.js';
import { LedgerService, type Section } from '../ledger/ledger.service.js';
import { compliance, TAX_NAMES } from '../tax/tax.service.js';

interface Range { from: Date; to: Date }
type Row = Record<string, unknown>;
const long = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
interface Def { title: string; description: string; group: string; dates: 'range' | 'asOf'; needs: PermissionKey[]; run: (u: AuthUser, r: Range) => Promise<Omit<ReportTable, 'title' | 'subtitle'>> }

const m = (key: string, label: string, width = 1.3): Column => ({ key, label, money: true, width });
const c = (key: string, label: string, width = 1): Column => ({ key, label, width });
const total = (rows: Row[], keys: string[], label: string): Row => ({ [label]: 'Total', ...Object.fromEntries(keys.map((k) => [k, sum(rows.map((r) => (r[k] ?? 0) as Amount)).toFixed(2)])) });
const words = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
const BILLED = { notIn: ['DRAFT', 'VOID'] as ('DRAFT' | 'VOID')[] };

@Injectable()
export class ReportsService {
  constructor(private readonly db: PrismaService, private readonly ledger: LedgerService, private readonly access: AccessService) {}

  private readonly defs: Record<string, Def> = {
    revenue: { title: 'Revenue by client', description: 'Fees invoiced net of discounts, VAT and credit notes', group: 'Revenue and expenses', dates: 'range', needs: ['reports.financial'], run: async (u, r) => {
      const inv = await this.db.invoice.findMany({ where: { client: this.access.clients(u), status: BILLED, issueDate: { gte: r.from, lte: r.to } }, include: { client: { select: { code: true, name: true } } } });
      const cn = await this.db.creditNote.findMany({ where: { date: { gte: r.from, lte: r.to }, invoice: { client: this.access.clients(u) } }, include: { invoice: { select: { clientId: true, client: { select: { code: true, name: true } } } } } });
      const by = new Map<string, { code: string; client: string; invoices: number; fees: ReturnType<typeof D>; credits: ReturnType<typeof D> }>();
      const at = (id: string, x: { code: string; name: string }) => { if (!by.has(id)) by.set(id, { code: x.code, client: x.name, invoices: 0, fees: D(0), credits: D(0) }); return by.get(id)!; };
      for (const i of inv) { const b = at(i.clientId, i.client); b.invoices++; b.fees = b.fees.plus(D(i.subtotal)).minus(D(i.discountTotal)); }
      for (const n of cn) { const b = at(n.invoice.clientId, n.invoice.client); b.credits = b.credits.plus(D(n.netAmount)); }
      const rows = [...by.values()].map((b) => ({ code: b.code, client: b.client, invoices: b.invoices, fees: b.fees.toFixed(2), credits: b.credits.toFixed(2), net: b.fees.minus(b.credits).toFixed(2) })).sort((a, b) => Number(b.net) - Number(a.net));
      return { columns: [c('code', 'Code'), c('client', 'Client', 2.4), c('invoices', 'Invoices', 0.7), m('fees', 'Fees'), m('credits', 'Credits'), m('net', 'Net revenue')], rows, totals: total(rows, ['fees', 'credits', 'net'], 'client') };
    } },
    expenses: { title: 'Expenses by account', description: 'Everything posted to expense accounts', group: 'Revenue and expenses', dates: 'range', needs: ['reports.financial'], run: async (_u, r) => {
      const rows = (await this.ledger.balances({ ...r, excludeClosing: true })).filter((b) => b.type === 'EXPENSE' && !b.net.isZero()).map((b) => ({ code: b.code, name: b.name, category: b.category, amount: b.net.toFixed(2) })).sort((a, b) => Number(b.amount) - Number(a.amount));
      return { columns: [c('code', 'Code', 0.6), c('name', 'Account', 2), c('category', 'Category', 1.5), m('amount', 'Amount')], rows, totals: total(rows, ['amount'], 'name') };
    } },
    'client-profitability': { title: 'Client profitability', description: 'Revenue less time and expenses, over the life of each client’s engagements', group: 'Profitability', dates: 'asOf', needs: ['reports.financial', 'engagements.financials'], run: async (u) => {
      const by = new Map<string, Row & { revenue: Amount; cost: Amount; profit: Amount }>();
      for (const e of await profitability(this.db, this.access.engagements(u))) {
        const x = by.get(e.clientId) ?? { client: e.client, engagements: 0, revenue: '0', cost: '0', profit: '0' };
        by.set(e.clientId, { ...x, engagements: Number(x.engagements) + 1, revenue: D(x.revenue).plus(e.revenue).toFixed(2), cost: D(x.cost).plus(e.cost).toFixed(2), profit: D(x.profit).plus(e.profit).toFixed(2) });
      }
      const rows = [...by.values()].map((x) => ({ ...x, margin: D(x.revenue).gt(0) ? `${D(x.profit).div(D(x.revenue)).times(100).toFixed(1)}%` : '-' })).sort((a, b) => Number(b.profit) - Number(a.profit));
      return { columns: [c('client', 'Client', 2.4), c('engagements', 'Engagements'), m('revenue', 'Revenue'), m('cost', 'Cost'), m('profit', 'Profit'), c('margin', 'Margin', 0.8)], rows, totals: total(rows, ['revenue', 'cost', 'profit'], 'client'), note: 'Covers engagement work to date. Cost is approved time at each person’s cost rate plus approved expenses.' };
    } },
    'engagement-profitability': { title: 'Engagement profitability', description: 'Revenue, cost and margin of each engagement to date', group: 'Profitability', dates: 'asOf', needs: ['reports.financial', 'engagements.financials'], run: async (u) => {
      const rows = (await profitability(this.db, this.access.engagements(u))).map((e) => ({ code: e.code, name: e.name, client: e.client, fee: D(e.fee).toFixed(2), revenue: e.revenue.toFixed(2), cost: e.cost.toFixed(2), profit: e.profit.toFixed(2), margin: e.margin === null ? '-' : `${e.margin.toFixed(1)}%` }));
      return { columns: [c('code', 'Code', 1.1), c('name', 'Engagement', 2), c('client', 'Client', 1.7), m('fee', 'Agreed fee'), m('revenue', 'Invoiced'), m('cost', 'Cost'), m('profit', 'Profit'), c('margin', 'Margin', 0.7)], rows, totals: total(rows, ['fee', 'revenue', 'cost', 'profit'], 'name') };
    } },
    'staff-productivity': { title: 'Staff productivity', description: 'Approved hours, billable share and tasks finished', group: 'Operations', dates: 'range', needs: ['reports.operational', 'time.approve'], run: async (u, r) => {
      const scope = u.can('engagements.read_all') ? {} : { engagement: this.access.engagements(u) };
      const [time, tasks, users] = await Promise.all([
        this.db.timeEntry.groupBy({ by: ['userId', 'billable'], where: { ...scope, status: 'APPROVED', date: { gte: r.from, lte: r.to } }, _sum: { hours: true } }),
        this.db.task.groupBy({ by: ['assigneeId'], where: { AND: [this.access.tasks(u)], status: 'DONE', completedAt: { gte: r.from, lt: new Date(r.to.getTime() + 86_400_000) } }, _count: true }), this.db.user.findMany({ select: { id: true, firstName: true, lastName: true } }),
      ]);
      const rows = users.map((x) => { const h = (b: boolean) => D(time.find((t) => t.userId === x.id && t.billable === b)?._sum.hours ?? 0); const all = h(true).plus(h(false)); return { name: `${x.firstName} ${x.lastName}`, billable: h(true).toFixed(2), other: h(false).toFixed(2), hours: all.toFixed(2), share: all.gt(0) ? `${h(true).div(all).times(100).toFixed(0)}%` : '-', tasks: tasks.find((t) => t.assigneeId === x.id)?._count ?? 0 }; }).filter((x) => Number(x.hours) || x.tasks).sort((a, b) => Number(b.hours) - Number(a.hours));
      return { columns: [c('name', 'Name', 2), m('billable', 'Billable hours'), m('other', 'Other hours'), m('hours', 'Total hours'), c('share', 'Billable share'), c('tasks', 'Tasks done')], rows, totals: total(rows, ['billable', 'other', 'hours'], 'name') };
    } },
    'tax-summary': { title: 'Tax summary', description: 'Returns falling due in the period, with status and amounts', group: 'Operations', dates: 'range', needs: ['reports.operational', 'tax.read'], run: async (u, r) => {
      const rows = (await this.db.taxRecord.findMany({ where: { client: this.access.clients(u), dueDate: { gte: r.from, lte: r.to } }, include: { client: { select: { name: true } } }, orderBy: { dueDate: 'asc' } })).map((t) => ({ client: t.client.name, tax: TAX_NAMES[t.taxType], period: t.period, due: iso(t.dueDate), status: words(compliance(t)), ref: t.filingRef ?? '', taxDue: D(t.taxDue).toFixed(2), paid: D(t.amountPaid).toFixed(2) }));
      return { columns: [c('client', 'Client', 2), c('tax', 'Tax', 1.5), c('period', 'Period'), c('due', 'Due'), c('status', 'Status'), c('ref', 'Filing ref'), m('taxDue', 'Tax due'), m('paid', 'Paid')], rows, totals: total(rows, ['taxDue', 'paid'], 'client'), note: 'Tax due shows approved computations only.' };
    } },
    'outstanding-invoices': { title: 'Outstanding invoices', description: 'Issued invoices with a balance today', group: 'Receivables and payables', dates: 'asOf', needs: ['reports.financial'], run: async (u) => {
      const now = new Date();
      const rows = (await this.db.invoice.findMany({ where: { client: this.access.clients(u), status: { in: ['ISSUED', 'PARTIALLY_PAID'] } }, include: { client: { select: { name: true } } }, orderBy: { dueDate: 'asc' } })).map((i) => ({ number: i.number, client: i.client.name, issued: iso(i.issueDate), due: iso(i.dueDate), late: Math.max(0, Math.floor((now.getTime() - i.dueDate.getTime()) / 86_400_000)), total: D(i.total).toFixed(2), balance: D(i.balance).toFixed(2) }));
      return { columns: [c('number', 'Invoice', 1.2), c('client', 'Client', 2.2), c('issued', 'Issued'), c('due', 'Due'), c('late', 'Days late', 0.8), m('total', 'Total'), m('balance', 'Balance')], rows, totals: total(rows, ['total', 'balance'], 'client'), note: 'Balances are as they stand now.' };
    } },
    'ar-ageing': { title: 'Receivables ageing', description: 'What clients owed at the chosen date, by how late it was', group: 'Receivables and payables', dates: 'asOf', needs: ['reports.financial'], run: async (u, r) => {
      const next = new Date(r.to.getTime() + 86_400_000);
      // Rebuilt from dated documents, so a past date shows what was true then.
      const inv = await this.db.invoice.findMany({ where: { client: this.access.clients(u), status: { not: 'DRAFT' }, issueDate: { lte: r.to } }, include: { client: { select: { name: true } }, payments: { where: { date: { lte: r.to } } }, creditNotes: { where: { date: { lte: r.to } } } } });
      const ends = await this.reversalDates([...inv.filter((i) => i.status === 'VOID').map((i) => i.journalEntryId), ...inv.flatMap((i) => i.payments.map((p) => p.journalEntryId))]);
      const gone = (id: string | null) => { const d = id ? ends.get(id) : undefined; return !!d && d < next; };
      return this.ageing(inv.filter((i) => !gone(i.journalEntryId)).map((i) => ({ name: i.client.name, due: i.dueDate, open: D(i.total).minus(sum(i.payments.filter((p) => !gone(p.journalEntryId)).flatMap((p) => [p.amount, p.whtAmount]))).minus(sum(i.creditNotes.map((n) => n.total))) })), r.to, 'Client');
    } },
    'ap-ageing': { title: 'Payables ageing', description: 'What the firm owed vendors at the chosen date', group: 'Receivables and payables', dates: 'asOf', needs: ['reports.financial', 'payables.read'], run: async (_u, r) => {
      const next = new Date(r.to.getTime() + 86_400_000);
      const bills = await this.db.bill.findMany({ where: { journalEntryId: { not: null }, issueDate: { lte: r.to } }, include: { vendor: { select: { name: true } }, payments: { where: { date: { lte: r.to } } } } });
      const ends = await this.reversalDates(bills.flatMap((b) => [b.journalEntryId, ...b.payments.map((p) => p.journalEntryId)]));
      const gone = (id: string | null) => { const d = id ? ends.get(id) : undefined; return !!d && d < next; };
      return this.ageing(bills.filter((b) => !gone(b.journalEntryId)).map((b) => ({ name: b.vendor.name, due: b.dueDate, open: D(b.total).minus(sum(b.payments.filter((p) => !gone(p.journalEntryId)).flatMap((p) => [p.amount, p.whtAmount]))) })), r.to, 'Vendor');
    } },
    'trial-balance': { title: 'Trial balance', description: 'Closing balance of every account', group: 'Financial statements', dates: 'asOf', needs: ['reports.financial', 'accounting.read'], run: async (_u, r) => {
      const t = await this.ledger.trialBalance(r.to);
      return { columns: [c('code', 'Code', 0.6), c('name', 'Account', 3), m('debit', 'Debit'), m('credit', 'Credit')], rows: t.rows.map((x) => ({ ...x, debit: Number(x.debit) ? x.debit : '', credit: Number(x.credit) ? x.credit : '' })), totals: { name: 'Total', ...t.totals } };
    } },
    'profit-and-loss': { title: 'Profit and loss', description: 'Income less expenses for the period', group: 'Financial statements', dates: 'range', needs: ['reports.financial', 'accounting.read'], run: async (_u, r) => {
      const p = await this.ledger.profitAndLoss(r.from, r.to);
      return { columns: this.stmt, rows: [...this.flat(p.income), { name: 'Total income', amount: p.totalIncome, bold: true }, ...this.flat(p.expenses), { name: 'Total expenses', amount: p.totalExpenses, bold: true }], totals: { name: 'Net profit', amount: p.netProfit } };
    } },
    'balance-sheet': { title: 'Balance sheet', description: 'Assets, liabilities and equity', group: 'Financial statements', dates: 'asOf', needs: ['reports.financial', 'accounting.read'], run: async (_u, r) => {
      const b = await this.ledger.balanceSheet(r.to);
      return { columns: this.stmt, rows: [...this.flat(b.assets), { name: 'Total assets', amount: b.totalAssets, bold: true }, ...this.flat(b.liabilities), { name: 'Total liabilities', amount: b.totalLiabilities, bold: true }, ...this.flat(b.equity), { name: 'Earnings not yet closed', amount: b.currentEarnings }, { name: 'Total equity', amount: b.totalEquity, bold: true }], totals: { name: 'Total liabilities and equity', amount: b.totalLiabilitiesAndEquity } };
    } },
    'cash-flow': { title: 'Cash flow statement', description: 'Movement in cash, indirect method', group: 'Financial statements', dates: 'range', needs: ['reports.financial', 'accounting.read'], run: async (_u, r) => {
      const f = await this.ledger.cashFlow(r.from, r.to);
      return { columns: this.stmt, rows: [{ name: 'Net profit', amount: f.netProfit }, ...f.operating.rows, { name: 'Cash from operating activities', amount: f.operating.total, bold: true }, ...f.investing.rows, { name: 'Cash from investing activities', amount: f.investing.total, bold: true }, ...f.financing.rows, { name: 'Cash from financing activities', amount: f.financing.total, bold: true }, { name: 'Net change in cash', amount: f.netChange, bold: true }, { name: 'Opening cash', amount: f.openingCash }], totals: { name: 'Closing cash', amount: f.closingCash } };
    } },
    'audit-status': { title: 'Audit status', description: 'Progress of every audit in scope', group: 'Operations', dates: 'asOf', needs: ['reports.operational', 'audit.read'], run: async (u) => {
      const rows = (await this.db.auditEngagement.findMany({ where: { engagement: this.access.engagements(u) }, include: { engagement: { include: { client: { select: { name: true } } } }, checklist: { select: { status: true } }, workingPapers: { select: { status: true } }, findings: { select: { status: true } } }, orderBy: { createdAt: 'desc' } })).map((a) => ({ client: a.engagement.client.name, name: a.engagement.name, end: iso(a.periodEnd), stage: words(a.stage), checklist: `${a.checklist.filter((x) => x.status !== 'PENDING').length} of ${a.checklist.length}`, papers: `${a.workingPapers.filter((x) => x.status === 'APPROVED').length} of ${a.workingPapers.length}`, findings: a.findings.filter((x) => x.status !== 'RESOLVED').length, opinion: a.opinion ?? '' }));
      return { columns: [c('client', 'Client', 1.8), c('name', 'Audit', 1.8), c('end', 'Period end'), c('stage', 'Stage'), c('checklist', 'Checklist'), c('papers', 'Papers approved', 1.1), c('findings', 'Open findings'), c('opinion', 'Opinion')], rows };
    } },
  };
  private readonly stmt: Column[] = [c('code', 'Code', 0.6), c('name', 'Item', 4), m('amount', 'Amount', 1.4)];
  private flat(s: Section[]): Row[] { return s.flatMap((x) => [{ name: x.name, bold: true }, ...x.rows]); }

  private async reversalDates(ids: (string | null)[]) {
    const rows = await this.db.journalEntry.findMany({ where: { reversalOfId: { in: ids.filter((x): x is string => !!x) } }, select: { reversalOfId: true, date: true } });
    return new Map(rows.map((r) => [r.reversalOfId!, r.date]));
  }
  private ageing(items: { name: string; due: Date; open: ReturnType<typeof D> }[], asOf: Date, who: string) {
    const by = new Map<string, Record<string, ReturnType<typeof D>>>();
    for (const i of items.filter((x) => !x.open.isZero())) { const b = by.get(i.name) ?? {}; const k = ageingBucket(i.due, asOf); b[k] = (b[k] ?? D(0)).plus(i.open); b.total = (b.total ?? D(0)).plus(i.open); by.set(i.name, b); }
    const keys = [...AGEING_BUCKETS, 'total'];
    const rows: Row[] = [...by].map(([name, b]) => ({ name, ...Object.fromEntries(keys.map((k) => [k, round2(b[k] ?? 0).toFixed(2)])) }));
    return { columns: [c('name', who, 2), m('current', 'Not due'), m('1-30', '1-30 days'), m('31-60', '31-60 days'), m('61-90', '61-90 days'), m('90+', 'Over 90 days'), m('total', 'Total')], rows, totals: total(rows, keys, 'name') };
  }

  private allowed(u: AuthUser, d: Def) { return d.needs.every((p) => u.can(p)); }
  catalogue(u: AuthUser) { return Object.entries(this.defs).filter(([, d]) => this.allowed(u, d)).map(([key, d]) => ({ key, title: d.title, description: d.description, group: d.group, dates: d.dates })); }
  async run(u: AuthUser, key: string, r: Range): Promise<ReportTable> {
    const d = Object.hasOwn(this.defs, key) ? this.defs[key] : undefined;
    if (!d) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Report not found.' });
    if (!this.allowed(u, d)) u.demand(d.needs.find((p) => !u.can(p))!);
    const t = await d.run(u, r);
    return { title: d.title, subtitle: d.dates === 'range' ? `${long(r.from)} to ${long(r.to)}` : `As at ${long(r.to)}`, ...t };
  }
}
