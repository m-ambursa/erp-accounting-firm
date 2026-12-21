import { Injectable, Logger } from '@nestjs/common';
import type { automationSchema } from '@ap/shared';
import { D } from '@ap/shared';
import type { z } from 'zod';
import type { AutomationRule, Prisma } from '../../generated/prisma/client.js';
import { ActivityService, diff } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { iso, today } from '../../core/http.js';
import { NotifyService } from '../../core/notify.service.js';
import { PrismaService } from '../../core/prisma.service.js';
import { SettingsStore } from '../../core/settings.store.js';
import { InvoicesService } from '../invoices/invoices.service.js';
import { TAX_NAMES } from '../tax/tax.service.js';

export interface RuleConfig { daysBefore?: number[]; daysAfter?: number[]; dayOfMonth?: number; emailClient?: boolean }
const DAY = 86_400_000;

export const AUTOMATIONS: { key: string; name: string; description: string; config: RuleConfig }[] = [
  { key: 'tax_deadlines', name: 'Tax deadlines', description: 'Reminds the preparer and relationship manager before a return falls due.', config: { daysBefore: [14, 7, 1] } },
  { key: 'invoice_reminders', name: 'Payment reminders', description: 'Emails clients before an invoice falls due.', config: { daysBefore: [3], emailClient: false } },
  { key: 'overdue_invoices', name: 'Overdue invoices', description: 'Tells the relationship manager and payment staff when an invoice is late. Can also email the client.', config: { daysAfter: [1, 14, 30], emailClient: false } },
  { key: 'engagement_deadlines', name: 'Engagement deadlines', description: 'Reminds the partner and team before an engagement or milestone falls due.', config: { daysBefore: [14, 3] } },
  { key: 'task_deadlines', name: 'Task deadlines', description: 'Reminds assignees before a task falls due.', config: { daysBefore: [1] } },
  { key: 'document_expiry', name: 'Document expiry', description: 'Warns the uploader and relationship manager before a document expires.', config: { daysBefore: [30, 7] } },
  { key: 'leave_waiting', name: 'Leave waiting for approval', description: 'Reminds approvers about leave requests left undecided.', config: { daysAfter: [2, 5] } },
  { key: 'approvals_waiting', name: 'Financial approvals waiting', description: 'Reminds approvers about bills, expenses and journals left undecided.', config: { daysAfter: [2, 7] } },
  { key: 'monthly_reporting', name: 'Monthly reporting', description: 'Reminds finance staff to close last month and prepare reports.', config: { dayOfMonth: 3 } },
  { key: 'recurring_invoices', name: 'Recurring invoices', description: 'Creates invoices that are due from their schedules.', config: {} },
];

/** The tightest reminder that applies. If a day is missed, the next run still sends it. */
export function stage(days: number, before: number[] = []) { return before.filter((n) => days >= 0 && days <= n).sort((a, b) => a - b)[0]; }
export function lateStage(days: number, after: number[] = []) { return after.filter((n) => days >= n).sort((a, b) => b - a)[0]; }
const until = (d: Date) => Math.round((d.getTime() - today().getTime()) / DAY);
const inDays = (n: number) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);

@Injectable()
export class AutomationService {
  private readonly log = new Logger('Automation');
  constructor(private readonly db: PrismaService, private readonly notify: NotifyService, private readonly invoices: InvoicesService, private readonly settings: SettingsStore, private readonly activity: ActivityService) {}

  list() { return this.db.automationRule.findMany({ orderBy: { name: 'asc' }, include: { runs: { orderBy: { startedAt: 'desc' }, take: 5 } } }); }
  async update(u: AuthUser, id: string, b: z.output<typeof automationSchema>) {
    const before = await this.db.automationRule.findUniqueOrThrow({ where: { id } });
    const data = { enabled: b.enabled, config: b.config ? ({ ...(before.config as object), ...b.config } as Prisma.InputJsonValue) : undefined };
    const r = await this.db.automationRule.update({ where: { id }, data });
    await this.activity.log(u, { module: 'admin', action: 'automation.update', entityType: 'AutomationRule', entityId: id, summary: `Changed automation “${r.name}”`, changes: diff(before, data) });
    return r;
  }

  async run(key?: string) {
    const rules = await this.db.automationRule.findMany({ where: { enabled: true, key } });
    for (const rule of rules) {
      const run = await this.db.automationRun.create({ data: { ruleId: rule.id } });
      try {
        const affected = await this.execute(rule);
        await this.db.automationRun.update({ where: { id: run.id }, data: { status: 'SUCCEEDED', affected, finishedAt: new Date() } });
      } catch (e) {
        this.log.error(`${rule.key} failed`, e instanceof Error ? e.stack : String(e));
        await this.db.automationRun.update({ where: { id: run.id }, data: { status: 'FAILED', error: (e instanceof Error ? e.message : String(e)).slice(0, 1000), finishedAt: new Date() } });
      }
    }
    return rules.length;
  }

  private async execute(rule: AutomationRule): Promise<number> {
    const cfg = rule.config as RuleConfig;
    const horizon = new Date(today().getTime() + Math.max(0, ...(cfg.daysBefore ?? [0])) * DAY);
    const window = { gte: today(), lte: horizon };
    let sent = 0;
    switch (rule.key) {
      case 'tax_deadlines':
        for (const t of await this.db.taxRecord.findMany({ where: { status: { not: 'FILED' }, dueDate: window }, include: { client: true } })) {
          const s = stage(until(t.dueDate), cfg.daysBefore);
          if (s !== undefined) sent += await this.notify.send([t.preparerId, t.client.relationshipManagerId], { type: 'tax_deadline', title: `${TAX_NAMES[t.taxType]} ${t.period} is due ${inDays(until(t.dueDate))}`, body: t.client.name, link: `/tax/${t.id}`, dedupeKey: `tax:${t.id}:${iso(t.dueDate)}:${s}` });
        }
        return sent;
      case 'invoice_reminders':
      case 'overdue_invoices': {
        const late = rule.key === 'overdue_invoices';
        const { firm, currency, invoicing } = await this.settings.all();
        const payers = late ? await this.notify.holders('payments.record') : [];
        for (const i of await this.db.invoice.findMany({ where: { status: { in: ['ISSUED', 'PARTIALLY_PAID'] }, dueDate: late ? { lt: today() } : window }, include: { client: true } })) {
          const days = until(i.dueDate);
          const s = late ? lateStage(-days, cfg.daysAfter) : stage(days, cfg.daysBefore);
          if (s === undefined) continue;
          const key = `invoice:${i.id}:${late ? 'late' : 'due'}:${s}`;
          if (late) sent += await this.notify.send([i.client.relationshipManagerId, ...payers], { type: 'invoice', title: `${i.number} is ${-days} day${days === -1 ? '' : 's'} overdue`, body: `${i.client.name}, ${currency.symbol}${D(i.balance).toNumber().toLocaleString('en-NG')} outstanding`, link: `/invoices/${i.id}`, dedupeKey: key });
          const to = i.client.billingEmail ?? i.client.email;
          if (cfg.emailClient && to) {
            await this.notify.email(to, `${late ? 'Overdue invoice' : 'Payment reminder'}: ${i.number}`, `Dear ${i.client.name},\n\nInvoice ${i.number} ${late ? `was due on ${iso(i.dueDate)}` : `falls due on ${iso(i.dueDate)}`}. The balance is ${currency.code} ${D(i.balance).toNumber().toLocaleString('en-NG', { minimumFractionDigits: 2 })}.\n\n${invoicing.paymentInstructions}\n\nIf you have already paid, please ignore this message.\n\n${firm.name}`, `client-${key}`);
            sent++;
          }
        }
        return sent;
      }
      case 'engagement_deadlines': {
        const team = { select: { partnerId: true, id: true, name: true, members: { select: { userId: true } } } } as const;
        const [es, ms] = await Promise.all([this.db.engagement.findMany({ where: { status: 'ACTIVE', endDate: window }, select: { ...team.select, endDate: true } }), this.db.milestone.findMany({ where: { completedAt: null, dueDate: window, engagement: { status: 'ACTIVE' } }, include: { engagement: team } })]);
        for (const x of [...es.map((e) => ({ id: e.id, name: e.name, date: e.endDate, e })), ...ms.map((m) => ({ id: m.id, name: `${m.name} (${m.engagement.name})`, date: m.dueDate, e: m.engagement }))]) {
          const s = stage(until(x.date), cfg.daysBefore);
          if (s !== undefined) sent += await this.notify.send([x.e.partnerId, ...x.e.members.map((m) => m.userId)], { type: 'engagement', title: `${x.name} is due ${inDays(until(x.date))}`, link: `/engagements/${x.e.id}`, dedupeKey: `work:${x.id}:${iso(x.date)}:${s}` });
        }
        return sent;
      }
      case 'task_deadlines':
        for (const t of await this.db.task.findMany({ where: { status: { not: 'DONE' }, assigneeId: { not: null }, dueDate: window } })) {
          const s = stage(until(t.dueDate!), cfg.daysBefore);
          if (s !== undefined) sent += await this.notify.send([t.assigneeId], { type: 'task_assigned', title: `“${t.title}” is due ${inDays(until(t.dueDate!))}`, link: `/tasks?task=${t.id}`, dedupeKey: `task:${t.id}:${iso(t.dueDate!)}:${s}` });
        }
        return sent;
      case 'document_expiry':
        for (const d of await this.db.document.findMany({ where: { deletedAt: null, expiresAt: window }, include: { client: true } })) {
          const s = stage(until(d.expiresAt!), cfg.daysBefore);
          if (s !== undefined) sent += await this.notify.send([d.createdById, d.restricted ? null : d.client?.relationshipManagerId], { type: 'document', title: `“${d.name}” expires ${inDays(until(d.expiresAt!))}`, link: `/documents?doc=${d.id}`, dedupeKey: `doc:${d.id}:${iso(d.expiresAt!)}:${s}` });
        }
        return sent;
      case 'leave_waiting': {
        const hr = await this.notify.holders('hr.leave');
        for (const l of await this.db.leaveRequest.findMany({ where: { status: 'PENDING' }, include: { employee: { include: { manager: { select: { userId: true } } } } } })) {
          const s = lateStage(Math.floor((Date.now() - l.createdAt.getTime()) / DAY), cfg.daysAfter);
          if (s !== undefined) sent += await this.notify.send([l.employee.manager?.userId, ...hr].filter((x) => x !== l.employee.userId), { type: 'approval', title: `Leave for ${l.employee.firstName} ${l.employee.lastName} is still waiting`, link: '/leave?scope=team', dedupeKey: `leave:${l.id}:${s}` });
        }
        return sent;
      }
      case 'approvals_waiting': {
        const [bills, expenses, journals] = await Promise.all([this.db.bill.findMany({ where: { status: 'DRAFT' } }), this.db.expense.findMany({ where: { status: 'SUBMITTED' } }), this.db.journalEntry.findMany({ where: { status: 'SUBMITTED' } })]);
        const items = [...bills.map((b) => ({ id: b.id, by: b.createdById, at: b.createdAt, name: b.number, link: `/accounting/payables?bill=${b.id}`, p: 'payables.approve' as const })), ...expenses.map((e) => ({ id: e.id, by: e.createdById, at: e.createdAt, name: e.number, link: '/accounting/expenses', p: 'expenses.approve' as const })), ...journals.map((j) => ({ id: j.id, by: j.createdById, at: j.createdAt, name: `Journal “${j.description}”`, link: `/accounting/journals/${j.id}`, p: 'accounting.post' as const }))];
        for (const i of items) {
          const s = lateStage(Math.floor((Date.now() - i.at.getTime()) / DAY), cfg.daysAfter);
          if (s !== undefined) sent += await this.notify.send(await this.notify.holders(i.p, i.by), { type: 'approval', title: `${i.name} is still waiting for approval`, link: i.link, dedupeKey: `wait:${i.id}:${s}` });
        }
        return sent;
      }
      case 'monthly_reporting': {
        const now = today();
        if (now.getUTCDate() < (cfg.dayOfMonth ?? 3)) return 0;
        const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
        const period = await this.db.accountingPeriod.findUnique({ where: { startDate: last } });
        if (!period || period.status === 'CLOSED') return 0;
        return this.notify.send(await this.notify.holders('accounting.periods'), { type: 'reminder', title: `${period.name} is ready to close`, body: 'Reconcile the bank accounts, post outstanding journals, then close the period and prepare reports.', link: '/accounting/periods', dedupeKey: `month:${iso(last)}` });
      }
      case 'recurring_invoices': {
        const r = await this.invoices.runRecurring();
        if (r.failures.length) throw new Error(`${r.made} created. Failed: ${r.failures.join('; ')}`);
        return r.made;
      }
      default: return 0;
    }
  }
}
