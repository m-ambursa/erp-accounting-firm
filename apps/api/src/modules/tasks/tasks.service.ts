import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { commentSchema, taskSchema, taskUpdateSchema, timeDecisionSchema, timeEntrySchema } from '@ap/shared';
import { dateOnly, E, listQuery } from '@ap/shared';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { AccessService } from '../../core/access.service.js';
import { ActivityService, diff } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { conflict, day, dayOrNull, invalid, like, orderBy, page, paging, today } from '../../core/http.js';
import { NotifyService } from '../../core/notify.service.js';
import { PrismaService } from '../../core/prisma.service.js';
import { EngagementsService } from '../engagements/engagements.service.js';

export const taskQuery = listQuery.extend({ status: z.enum([...E.taskStatus, 'OPEN']).optional(), priority: z.enum(E.priority).optional(), engagementId: z.uuid().optional(), assigneeId: z.uuid().optional(), mine: z.enum(['true']).optional(), overdue: z.enum(['true']).optional() });
export const timeQuery = listQuery.extend({ status: z.enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED']).optional(), engagementId: z.uuid().optional(), scope: z.enum(['mine', 'team']).default('mine'), from: dateOnly.optional(), to: dateOnly.optional(), unbilled: z.enum(['true']).optional() });
const person = { select: { id: true, firstName: true, lastName: true } };

@Injectable()
export class TasksService {
  constructor(private readonly db: PrismaService, private readonly access: AccessService, private readonly activity: ActivityService, private readonly notify: NotifyService, private readonly engagements: EngagementsService) {}

  list(u: AuthUser, q: z.output<typeof taskQuery>) {
    const where: Prisma.TaskWhereInput = { AND: [this.access.tasks(u), {
      status: q.status === 'OPEN' ? { not: 'DONE' } : q.status, priority: q.priority, engagementId: q.engagementId, assigneeId: q.mine ? u.id : q.assigneeId,
      ...(q.overdue ? { dueDate: { lt: today() } } : {}), ...(q.q ? { OR: [{ title: like(q.q) }, { engagement: { name: like(q.q) } }] } : {}),
    }, q.overdue ? { status: { not: 'DONE' } } : {}] };
    return page(q, this.db.task.findMany({ where, include: { assignee: person, engagement: { select: { id: true, name: true } }, project: { select: { id: true, name: true } }, _count: { select: { comments: true } } }, ...paging(q), orderBy: orderBy(q, ['title', 'priority', 'status', 'dueDate', 'createdAt'], { dueDate: 'asc' }) }), this.db.task.count({ where }));
  }
  private async find(u: AuthUser, id: string) {
    const t = await this.db.task.findFirst({ where: { AND: [{ id }, this.access.tasks(u)] }, include: { engagement: { select: { clientId: true } } } });
    if (!t) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Task not found.' });
    return t;
  }
  async get(u: AuthUser, id: string) {
    await this.find(u, id);
    return this.db.task.findUniqueOrThrow({ where: { id }, include: { assignee: person, engagement: { select: { id: true, name: true } }, project: { select: { id: true, name: true } }, _count: { select: { comments: true } } } });
  }
  private async check(u: AuthUser, b: { engagementId?: string | null; projectId?: string | null; assigneeId?: string | null }, engagementId: string | null) {
    if (b.engagementId) await this.access.engagement(u, b.engagementId);
    if (b.projectId && !(await this.db.project.count({ where: { id: b.projectId, engagementId: engagementId ?? undefined } }))) throw invalid('That project belongs to another engagement.');
    if (b.assigneeId && b.assigneeId !== u.id && !u.can('engagements.write')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can only assign tasks to yourself.' });
  }
  async create(u: AuthUser, b: z.output<typeof taskSchema>) {
    await this.check(u, b, b.engagementId ?? null);
    const t = await this.db.task.create({ data: { ...b, dueDate: dayOrNull(b.dueDate), createdById: u.id, completedAt: b.status === 'DONE' ? new Date() : null }, include: { engagement: { select: { clientId: true } } } });
    await this.activity.log(u, { module: 'engagements', action: 'task.create', entityType: 'Task', entityId: t.id, clientId: t.engagement?.clientId, summary: `Created task “${t.title}”` });
    await this.tellAssignee(u, t);
    return t;
  }
  private async tellAssignee(u: AuthUser, t: { id: string; title: string; assigneeId: string | null; dueDate: Date | null }) {
    if (t.assigneeId && t.assigneeId !== u.id) await this.notify.send([t.assigneeId], { type: 'task_assigned', title: `New task: ${t.title}`, body: `${u.name} assigned this to you${t.dueDate ? `, due ${t.dueDate.toISOString().slice(0, 10)}` : ''}.`, link: `/tasks?task=${t.id}` });
  }
  async update(u: AuthUser, id: string, b: z.output<typeof taskUpdateSchema>) {
    const before = await this.find(u, id);
    // Assignees move their own work along; only planners change the plan.
    if (!u.can('engagements.write') && before.createdById !== u.id && Object.entries(b).some(([k, v]) => k !== 'status' && v !== undefined)) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can change the status of this task, but not its details.' });
    }
    await this.check(u, { ...b, assigneeId: b.assigneeId === before.assigneeId ? undefined : b.assigneeId }, b.engagementId !== undefined ? b.engagementId ?? null : before.engagementId);
    const data = { ...b, dueDate: dayOrNull(b.dueDate), ...(b.status ? { completedAt: b.status === 'DONE' ? (before.completedAt ?? new Date()) : null } : {}) };
    const t = await this.db.task.update({ where: { id }, data: data as Prisma.TaskUncheckedUpdateInput });
    await this.activity.log(u, { module: 'engagements', action: 'task.update', entityType: 'Task', entityId: id, clientId: before.engagement?.clientId, summary: b.status === 'DONE' && before.status !== 'DONE' ? `Completed task “${t.title}”` : `Updated task “${t.title}”`, changes: diff(before, data) });
    if (b.assigneeId && b.assigneeId !== before.assigneeId) await this.tellAssignee(u, t);
    return t;
  }
  async remove(u: AuthUser, id: string) {
    const t = await this.find(u, id);
    if (!u.can('engagements.write') && t.createdById !== u.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only the person who created this task or a planner can delete it.' });
    await this.db.task.delete({ where: { id } });
    await this.activity.log(u, { module: 'engagements', action: 'task.delete', entityType: 'Task', entityId: id, clientId: t.engagement?.clientId, summary: `Deleted task “${t.title}”` });
  }
  async comments(u: AuthUser, taskId: string) { await this.find(u, taskId); return this.db.comment.findMany({ where: { taskId }, include: { user: person }, orderBy: { createdAt: 'asc' } }); }
  async comment(u: AuthUser, taskId: string, b: z.output<typeof commentSchema>) {
    const t = await this.find(u, taskId);
    const allowed = t.engagementId ? await this.engagements.audience(t.engagementId) : new Set<string>();
    for (const x of [t.assigneeId, t.createdById]) if (x) allowed.add(x);
    if (b.mentions.some((m) => !allowed.has(m))) throw invalid('You can only mention people who can see this task.');
    const c = await this.db.comment.create({ data: { body: b.body, taskId, userId: u.id, mentions: { create: b.mentions.map((userId) => ({ userId })) } }, include: { user: person } });
    await this.notify.send(b.mentions.filter((m) => m !== u.id), { type: 'mention', title: `${u.name} mentioned you on “${t.title}”`, body: b.body.slice(0, 200), link: `/tasks?task=${taskId}` });
    return c;
  }

  // ── time ──
  /** Reviewers see time on their engagements, plus unassigned time if they see everything. */
  private team(u: AuthUser): Prisma.TimeEntryWhereInput { return u.can('engagements.read_all') ? {} : { engagement: this.access.engagements(u) }; }
  async time(u: AuthUser, q: z.output<typeof timeQuery>) {
    if (q.scope === 'team') u.demand('time.approve');
    const where: Prisma.TimeEntryWhereInput = { AND: [q.scope === 'team' ? this.team(u) : { userId: u.id }, {
      status: q.status, engagementId: q.engagementId, date: { gte: q.from ? day(q.from) : undefined, lte: q.to ? day(q.to) : undefined }, ...(q.unbilled ? { invoiceId: null, billable: true } : {}), ...(q.q ? { OR: [{ description: like(q.q) }, { engagement: { name: like(q.q) } }] } : {}),
    }] };
    return page(q, this.db.timeEntry.findMany({ where, omit: { costRate: true, billRate: !u.can('engagements.financials') }, include: { user: person, engagement: { select: { id: true, name: true } }, task: { select: { id: true, title: true } } }, ...paging(q), orderBy: orderBy(q, ['date', 'hours', 'status'], { date: 'desc' }) }), this.db.timeEntry.count({ where }));
  }
  async week(u: AuthUser, from: string) {
    const start = day(from);
    const rows = await this.db.timeEntry.groupBy({ by: ['date', 'billable'], where: { userId: u.id, status: { not: 'REJECTED' }, date: { gte: start, lt: new Date(start.getTime() + 7 * 86_400_000) } }, _sum: { hours: true } });
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start.getTime() + i * 86_400_000);
      const h = (b: boolean) => Number(rows.find((r) => r.date.getTime() === d.getTime() && r.billable === b)?._sum.hours ?? 0);
      return { date: d.toISOString().slice(0, 10), billable: h(true), nonBillable: h(false) };
    });
  }
  private async rates(u: AuthUser, engagementId: string | null | undefined) {
    const [member, emp] = await Promise.all([
      engagementId ? this.db.engagementMember.findUnique({ where: { engagementId_userId: { engagementId, userId: u.id } } }) : null,
      this.db.employee.findUnique({ where: { userId: u.id }, select: { hourlyCost: true } }),
    ]);
    return { billRate: member?.billRate ?? 0, costRate: emp?.hourlyCost ?? 0 };
  }
  private async timeData(u: AuthUser, b: z.output<typeof timeEntrySchema>, ignore?: string) {
    if (b.engagementId) await this.access.engagement(u, b.engagementId);
    if (b.taskId) { const t = await this.find(u, b.taskId); if (t.engagementId !== (b.engagementId ?? null)) throw invalid('That task belongs to another engagement.'); }
    if (day(b.date) > today()) throw invalid('Time cannot be recorded for a future date.');
    const total = await this.db.timeEntry.aggregate({ where: { userId: u.id, date: day(b.date), id: ignore ? { not: ignore } : undefined }, _sum: { hours: true } });
    if (Number(total._sum.hours ?? 0) + b.hours > 24) throw invalid('That would be more than 24 hours in one day.');
    return { ...b, billable: b.billable && !!b.engagementId, date: day(b.date), ...(await this.rates(u, b.engagementId)) };
  }
  async addTime(u: AuthUser, b: z.output<typeof timeEntrySchema>) {
    const { billRate: _b, costRate: _c, ...r } = await this.db.timeEntry.create({ data: { ...(await this.timeData(u, b)), userId: u.id } });
    return r;
  }
  private async ownTime(u: AuthUser, id: string) {
    const t = await this.db.timeEntry.findFirst({ where: { id, userId: u.id } });
    if (!t) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Time entry not found.' });
    if (t.status === 'SUBMITTED' || t.status === 'APPROVED') throw conflict('Submitted time cannot be changed. Ask your reviewer to return it.');
    return t;
  }
  async editTime(u: AuthUser, id: string, b: z.output<typeof timeEntrySchema>) { await this.ownTime(u, id); await this.db.timeEntry.update({ where: { id }, data: { ...(await this.timeData(u, b, id)), status: 'DRAFT' } }); }
  async removeTime(u: AuthUser, id: string) { await this.ownTime(u, id); await this.db.timeEntry.delete({ where: { id } }); }
  async submitTime(u: AuthUser) {
    const { count } = await this.db.timeEntry.updateMany({ where: { userId: u.id, status: 'DRAFT' }, data: { status: 'SUBMITTED' } });
    return { count };
  }
  async decideTime(u: AuthUser, b: z.output<typeof timeDecisionSchema>) {
    const rows = await this.db.timeEntry.findMany({ where: { AND: [{ id: { in: b.ids }, status: 'SUBMITTED' }, this.team(u)] } });
    // A managing partner has nobody above them to approve their time.
    const own = rows.filter((r) => r.userId === u.id).length;
    if (own && !u.can('engagements.read_all')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot approve your own time.' });
    const { count } = await this.db.timeEntry.updateMany({ where: { id: { in: rows.map((r) => r.id) }, status: 'SUBMITTED' }, data: { status: b.approve ? 'APPROVED' : 'REJECTED', approvedById: u.id } });
    if (count) await this.activity.log(u, { module: 'engagements', action: b.approve ? 'time.approve' : 'time.reject', entityType: 'TimeEntry', summary: `${b.approve ? 'Approved' : 'Returned'} ${count} time ${count === 1 ? 'entry' : 'entries'}`, changes: { ids: { from: null, to: rows.map((r) => r.id).join(',') } } });
    if (!b.approve) await this.notify.send(rows.map((r) => r.userId), { type: 'approval', title: 'Some of your time was returned', body: 'Correct the returned entries and submit them again.', link: '/timesheets' });
    return { count };
  }
}
