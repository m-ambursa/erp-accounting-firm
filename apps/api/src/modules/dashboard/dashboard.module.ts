import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { D, dateOnly, sum } from '@ap/shared';
import { z } from 'zod';
import { AccessService } from '../../core/access.service.js';
import { AuthUser, Me, Require, SignedIn } from '../../core/auth.js';
import { day, invalid, like, today, ZQuery } from '../../core/http.js';
import { PrismaService } from '../../core/prisma.service.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { TAX_NAMES } from '../tax/tax.service.js';

const dashboardQuery = z.object({ from: dateOnly.optional(), to: dateOnly.optional() });
const searchQuery = z.object({ q: z.string().trim().min(2).max(80) });
const DAY = 86_400_000;
const OPEN = { in: ['ISSUED', 'PARTIALLY_PAID'] as ('ISSUED' | 'PARTIALLY_PAID')[] };

@Injectable()
export class DashboardService {
  constructor(private readonly db: PrismaService, private readonly access: AccessService, private readonly ledger: LedgerService) {}

  async summary(u: AuthUser, q: z.output<typeof dashboardQuery>) {
    const to = q.to ? day(q.to) : today();
    const from = q.from ? day(q.from) : new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));
    if (from > to) throw invalid('The start date must be on or before the end date.');
    const span = to.getTime() - from.getTime() + DAY;
    const prev = { from: new Date(from.getTime() - span), to: new Date(from.getTime() - DAY) };
    const [clients, engagements] = [this.access.clients(u), this.access.engagements(u)];
    const soon = new Date(today().getTime() + 7 * DAY);
    const range = { gte: from, lt: new Date(to.getTime() + DAY) };
    const canClients = u.can('clients.read'), canWork = u.can('engagements.read');

    const [totalClients, newClients, activeEngagements, activeEmployees, attention, attentionCount, deadlines, performance, acquisition, financial, approvals] = await Promise.all([
      canClients ? this.db.client.count({ where: { AND: [clients, { status: { not: 'ARCHIVED' } }] } }) : null,
      canClients ? this.db.client.count({ where: { AND: [clients, { createdAt: range }] } }) : null,
      canWork ? this.db.engagement.count({ where: { AND: [engagements, { status: 'ACTIVE' }] } }) : null,
      this.db.employee.count({ where: { status: { in: ['ACTIVE', 'ONBOARDING', 'ON_LEAVE'] } } }),
      this.db.task.findMany({ where: { assigneeId: u.id, status: { not: 'DONE' }, OR: [{ dueDate: { lte: soon } }, { priority: 'URGENT' }] }, select: { id: true, title: true, dueDate: true, priority: true, status: true, engagement: { select: { name: true } } }, orderBy: { dueDate: 'asc' }, take: 6 }),
      this.db.task.count({ where: { assigneeId: u.id, status: { not: 'DONE' }, OR: [{ dueDate: { lte: soon } }, { priority: 'URGENT' }] } }),
      this.deadlines(u), canWork ? this.performance(u) : [], canClients ? this.acquisition(u, to) : [],
      u.can('dashboard.financials') ? this.financial({ from, to }, prev) : null, this.approvals(u),
    ]);
    return { range: { from, to }, totalClients, newClients, activeEngagements, activeEmployees, tasks: { count: attentionCount, items: attention }, deadlines, performance, acquisition, financial, approvals };
  }

  private async financial(r: { from: Date; to: Date }, p: { from: Date; to: Date }) {
    const [now, before, open, overdue, received, prevReceived, series] = await Promise.all([
      this.ledger.profitAndLoss(r.from, r.to), this.ledger.profitAndLoss(p.from, p.to), this.db.invoice.aggregate({ where: { status: OPEN }, _sum: { balance: true }, _count: true }),
      this.db.invoice.aggregate({ where: { status: OPEN, dueDate: { lt: today() } }, _sum: { balance: true }, _count: true }),
      this.db.payment.aggregate({ where: { reversedAt: null, date: { gte: r.from, lte: r.to } }, _sum: { amount: true }, _count: true }), this.db.payment.aggregate({ where: { reversedAt: null, date: { gte: p.from, lte: p.to } }, _sum: { amount: true } }), this.series(r.to),
    ]);
    return {
      revenue: now.totalIncome, previousRevenue: before.totalIncome, expenses: now.totalExpenses, previousExpenses: before.totalExpenses, received: received._sum.amount ?? 0, receivedCount: received._count, previousReceived: prevReceived._sum.amount ?? 0,
      outstanding: { amount: open._sum.balance ?? 0, count: open._count }, overdue: { amount: overdue._sum.balance ?? 0, count: overdue._count }, series,
      breakdown: now.expenses.flatMap((s) => [{ name: s.name, amount: s.total }]).sort((a, b) => Number(b.amount) - Number(a.amount)),
    };
  }
  /** Twelve months ending with the selected one, straight from posted lines. */
  private async series(to: Date) {
    const start = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() - 11, 1));
    const end = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 1));
    const rows = await this.db.$queryRaw<{ month: string; type: string; net: string }[]>`
      SELECT to_char(e."date", 'YYYY-MM') AS month, a."type"::text AS type, SUM(l."credit" - l."debit")::text AS net
      FROM "JournalLine" l JOIN "JournalEntry" e ON e."id" = l."entryId" JOIN "Account" a ON a."id" = l."accountId"
      WHERE e."status" = 'POSTED' AND e."type" <> 'CLOSING' AND a."type" IN ('INCOME','EXPENSE') AND e."date" >= ${start} AND e."date" < ${end}
      GROUP BY 1, 2`;
    return Array.from({ length: 12 }, (_, i) => {
      const month = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1)).toISOString().slice(0, 7);
      const v = (t: string) => D(rows.find((r) => r.month === month && r.type === t)?.net ?? 0);
      return { month, revenue: v('INCOME').toNumber(), expenses: v('EXPENSE').neg().toNumber() };
    });
  }
  private async acquisition(u: AuthUser, to: Date) {
    const start = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() - 11, 1));
    const rows = await this.db.client.findMany({ where: { AND: [this.access.clients(u), { createdAt: { gte: start, lt: new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 1)) } }] }, select: { createdAt: true } });
    return Array.from({ length: 12 }, (_, i) => { const month = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1)).toISOString().slice(0, 7); return { month, clients: rows.filter((r) => r.createdAt.toISOString().startsWith(month)).length }; });
  }
  private async performance(u: AuthUser) {
    const rows = await this.db.engagement.findMany({ where: { AND: [this.access.engagements(u), { status: 'ACTIVE' }] }, select: { id: true, name: true, endDate: true, budgetHours: true, client: { select: { name: true } }, tasks: { select: { status: true } }, timeEntries: { where: { status: { not: 'REJECTED' } }, select: { hours: true } } }, orderBy: { endDate: 'asc' }, take: 6 });
    return rows.map((e) => ({ id: e.id, name: e.name, client: e.client.name, endDate: e.endDate, budgetHours: Number(e.budgetHours), hours: sum(e.timeEntries.map((t) => t.hours)).toNumber(), tasksDone: e.tasks.filter((t) => t.status === 'DONE').length, tasksTotal: e.tasks.length }));
  }
  async deadlines(u: AuthUser) {
    const until = { lte: new Date(today().getTime() + 30 * DAY) };
    const [tax, work, milestones] = await Promise.all([
      u.can('tax.read') ? this.db.taxRecord.findMany({ where: { client: this.access.clients(u), status: { not: 'FILED' }, dueDate: until }, include: { client: { select: { name: true } } }, orderBy: { dueDate: 'asc' }, take: 8 }) : [],
      u.can('engagements.read') ? this.db.engagement.findMany({ where: { AND: [this.access.engagements(u), { status: { in: ['ACTIVE', 'PLANNED'] }, endDate: until }] }, include: { client: { select: { name: true } } }, orderBy: { endDate: 'asc' }, take: 8 }) : [],
      u.can('engagements.read') ? this.db.milestone.findMany({ where: { engagement: { AND: [this.access.engagements(u), { status: 'ACTIVE' }] }, completedAt: null, dueDate: until }, include: { engagement: { select: { id: true, name: true } } }, orderBy: { dueDate: 'asc' }, take: 8 }) : [],
    ]);
    return [
      ...tax.map((t) => ({ id: t.id, kind: 'Tax', title: `${TAX_NAMES[t.taxType]} ${t.period}`, detail: t.client.name, date: t.dueDate, link: `/tax/${t.id}` })), ...work.map((e) => ({ id: e.id, kind: 'Engagement', title: e.name, detail: e.client.name, date: e.endDate, link: `/engagements/${e.id}` })),
      ...milestones.map((x) => ({ id: x.id, kind: 'Milestone', title: x.name, detail: x.engagement.name, date: x.dueDate, link: `/engagements/${x.engagement.id}` })),
    ].sort((a, b) => a.date.getTime() - b.date.getTime()).slice(0, 8);
  }
  /** Things this person could decide right now. Their own submissions are left out. */
  private async approvals(u: AuthUser) {
    const not = { not: u.id };
    const items = await Promise.all([
      u.can('accounting.post') ? this.db.journalEntry.findMany({ where: { status: 'SUBMITTED', createdById: not }, take: 5, orderBy: { createdAt: 'asc' } }).then((r) => r.map((x) => ({ id: x.id, kind: 'Journal', title: x.description, date: x.createdAt, link: `/accounting/journals/${x.id}` }))) : [],
      u.can('payables.approve') ? this.db.bill.findMany({ where: { status: 'DRAFT', createdById: not }, include: { vendor: true }, take: 5, orderBy: { createdAt: 'asc' } }).then((r) => r.map((x) => ({ id: x.id, kind: 'Bill', title: `${x.number}, ${x.vendor.name}`, date: x.createdAt, link: `/accounting/payables?bill=${x.id}` }))) : [],
      u.can('expenses.approve') ? this.db.expense.findMany({ where: { status: 'SUBMITTED', createdById: not }, take: 5, orderBy: { createdAt: 'asc' } }).then((r) => r.map((x) => ({ id: x.id, kind: 'Expense', title: `${x.number}, ${x.description}`, date: x.createdAt, link: '/accounting/expenses?status=SUBMITTED' }))) : [],
      u.can('accounting.approve_statements') ? this.db.statementPackage.findMany({ where: { status: 'SUBMITTED', submittedById: not }, take: 5, omit: { snapshot: true } }).then((r) => r.map((x) => ({ id: x.id, kind: 'Statements', title: x.title, date: x.submittedAt, link: '/accounting/statements?tab=approvals' }))) : [],
      u.can('tax.review') ? this.db.taxComputation.findMany({ where: { status: 'DRAFT', preparedById: not, taxRecord: { status: 'IN_REVIEW', client: this.access.clients(u) } }, include: { taxRecord: { include: { client: { select: { name: true } } } } }, distinct: ['taxRecordId'], take: 5, orderBy: { createdAt: 'desc' } }).then((r) => r.map((x) => ({ id: x.id, kind: 'Tax', title: `${TAX_NAMES[x.taxRecord.taxType]} ${x.taxRecord.period}, ${x.taxRecord.client.name}`, date: x.createdAt, link: `/tax/${x.taxRecordId}` }))) : [],
      u.can('audit.review') ? this.db.workingPaper.findMany({ where: { status: 'IN_REVIEW', preparerId: not, audit: { engagement: this.access.engagements(u) } }, take: 5 }).then((r) => r.map((x) => ({ id: x.id, kind: 'Working paper', title: `${x.reference} ${x.title}`, date: x.updatedAt, link: `/audit/${x.auditId}?tab=papers` }))) : [],
      this.db.leaveRequest.findMany({ where: { status: 'PENDING', employee: u.can('hr.leave') ? { OR: [{ userId: null }, { userId: not }] } : { manager: { userId: u.id } } }, include: { employee: true }, take: 5 }).then((r) => r.map((x) => ({ id: x.id, kind: 'Leave', title: `${x.employee.firstName} ${x.employee.lastName}, ${x.days} day${x.days === 1 ? '' : 's'}`, date: x.createdAt, link: '/leave?scope=team' }))),
      u.can('documents.approve') ? this.db.document.findMany({ where: { AND: [this.access.documents(u), { status: 'PENDING', createdById: not }] }, take: 5 }).then((r) => r.map((x) => ({ id: x.id, kind: 'Document', title: x.name, date: x.updatedAt, link: `/documents?doc=${x.id}` }))) : [],
      u.can('payroll.approve') ? this.db.payrollRun.findMany({ where: { status: 'DRAFT', createdById: not }, take: 5 }).then((r) => r.map((x) => ({ id: x.id, kind: 'Payroll', title: `Payroll for ${x.period}`, date: x.createdAt, link: `/payroll?run=${x.id}` }))) : [],
    ]);
    return items.flat().sort((a, b) => a.date.getTime() - b.date.getTime()).slice(0, 12);
  }

  async search(u: AuthUser, q: string) {
    const take = 5;
    const [clients, engagements, invoices, tasks, documents, employees] = await Promise.all([
      u.can('clients.read') ? this.db.client.findMany({ where: { AND: [this.access.clients(u), { OR: [{ name: like(q) }, { code: like(q) }, { tin: like(q) }] }] }, take }) : [],
      u.can('engagements.read') ? this.db.engagement.findMany({ where: { AND: [this.access.engagements(u), { OR: [{ name: like(q) }, { code: like(q) }] }] }, include: { client: { select: { name: true } } }, take }) : [],
      u.can('invoices.read') ? this.db.invoice.findMany({ where: { AND: [{ client: this.access.clients(u) }, { number: like(q) }] }, include: { client: { select: { name: true } } }, take }) : [],
      this.db.task.findMany({ where: { AND: [this.access.tasks(u), { title: like(q) }] }, take }),
      u.can('documents.read') ? this.db.document.findMany({ where: { AND: [this.access.documents(u), { name: like(q) }] }, take }) : [],
      u.can('hr.read') ? this.db.employee.findMany({ where: { OR: [{ firstName: like(q) }, { lastName: like(q) }, { number: like(q) }] }, select: { id: true, firstName: true, lastName: true, number: true }, take }) : [],
    ]);
    return [
      ...clients.map((x) => ({ type: 'Client', id: x.id, title: x.name, detail: x.code, link: `/clients/${x.id}` })), ...engagements.map((x) => ({ type: 'Engagement', id: x.id, title: x.name, detail: x.client.name, link: `/engagements/${x.id}` })),
      ...invoices.map((x) => ({ type: 'Invoice', id: x.id, title: x.number, detail: x.client.name, link: `/invoices/${x.id}` })), ...tasks.map((x) => ({ type: 'Task', id: x.id, title: x.title, detail: '', link: `/tasks?task=${x.id}` })),
      ...documents.map((x) => ({ type: 'Document', id: x.id, title: x.name, detail: x.category, link: `/documents?doc=${x.id}` })), ...employees.map((x) => ({ type: 'Employee', id: x.id, title: `${x.firstName} ${x.lastName}`, detail: x.number, link: `/employees/${x.id}` })),
    ];
  }
}
@ApiTags('Dashboard') @ApiBearerAuth()
@Controller()
export class DashboardController {
  constructor(private readonly s: DashboardService) {}
  @Get('dashboard') @Require('dashboard.view') summary(@Me() u: AuthUser, @ZQuery(dashboardQuery) q: z.output<typeof dashboardQuery>) { return this.s.summary(u, q); }
  @Get('search') @SignedIn() search(@Me() u: AuthUser, @ZQuery(searchQuery) q: z.output<typeof searchQuery>) { return this.s.search(u, q.q); }
}
@Module({ imports: [LedgerModule], controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
