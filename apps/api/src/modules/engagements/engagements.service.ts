import { Injectable } from '@nestjs/common';
import type { commentSchema, engagementSchema, memberSchema, milestoneSchema, projectSchema } from '@ap/shared';
import { D, E, listQuery, round2, sum } from '@ap/shared';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { AccessService } from '../../core/access.service.js';
import { ActivityService, diff } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { conflict, day, invalid, like, orderBy, page, paging } from '../../core/http.js';
import { NotifyService } from '../../core/notify.service.js';
import { PostingService } from '../../core/posting.service.js';
import { PrismaService } from '../../core/prisma.service.js';

export const engagementQuery = listQuery.extend({ status: z.enum(E.engagementStatus).optional(), serviceType: z.enum(E.serviceType).optional(), clientId: z.uuid().optional() });
const person = { select: { id: true, firstName: true, lastName: true } };
const FINANCIAL = ['budgetCost', 'feeAmount'] as const;

@Injectable()
export class EngagementsService {
  constructor(private readonly db: PrismaService, private readonly access: AccessService, private readonly activity: ActivityService, private readonly notify: NotifyService, private readonly posting: PostingService) {}

  /** Fees and rates are left out for people without the financial permission. */
  private redact<T extends object>(u: AuthUser, e: T): T {
    if (u.can('engagements.financials')) return e;
    const copy = { ...e } as Record<string, unknown>;
    for (const k of FINANCIAL) if (k in copy) copy[k] = null;
    if (Array.isArray(copy.members)) copy.members = (copy.members as object[]).map((m) => ({ ...m, billRate: null }));
    return copy as T;
  }

  async list(u: AuthUser, q: z.output<typeof engagementQuery>) {
    const where: Prisma.EngagementWhereInput = { AND: [this.access.engagements(u), { status: q.status, serviceType: q.serviceType, clientId: q.clientId, ...(q.q ? { OR: [{ name: like(q.q) }, { code: like(q.q) }, { client: { name: like(q.q) } }] } : {}) }] };
    const r = await page(q, this.db.engagement.findMany({
      where, ...paging(q), orderBy: orderBy(q, ['name', 'code', 'status', 'startDate', 'endDate', 'client.name', ...(u.can('engagements.financials') ? ['feeAmount'] : [])], { endDate: 'asc' }),
      include: { client: { select: { id: true, name: true } }, partner: person, _count: { select: { tasks: true, members: true } } },
    }), this.db.engagement.count({ where }));
    const done = await this.db.task.groupBy({ by: ['engagementId'], where: { engagementId: { in: r.data.map((e) => e.id) }, status: 'DONE' }, _count: true });
    return { ...r, data: r.data.map((e) => this.redact(u, { ...e, tasksDone: done.find((d) => d.engagementId === e.id)?._count ?? 0 })) };
  }
  options(u: AuthUser) {
    return this.db.engagement.findMany({ where: { AND: [this.access.engagements(u), { status: { in: ['PLANNED', 'ACTIVE', 'ON_HOLD'] } }] }, select: { id: true, code: true, name: true, clientId: true, serviceType: true, client: { select: { name: true } }, projects: { select: { id: true, name: true } } }, orderBy: { name: 'asc' } });
  }
  async get(u: AuthUser, id: string) {
    await this.access.engagement(u, id);
    const e = await this.db.engagement.findUniqueOrThrow({ where: { id }, include: { client: { select: { id: true, name: true } }, partner: person, members: { include: { user: person } }, projects: { orderBy: { startDate: 'asc' } }, milestones: { orderBy: { dueDate: 'asc' } }, audit: { select: { id: true, stage: true } } } });
    const hours = await this.db.timeEntry.aggregate({ where: { engagementId: id, status: { not: 'REJECTED' } }, _sum: { hours: true } });
    return this.redact(u, { ...e, hoursLogged: hours._sum.hours ?? 0 });
  }

  private data(b: z.output<typeof engagementSchema>) { return { ...b, startDate: day(b.startDate), endDate: day(b.endDate) }; }
  async create(u: AuthUser, b: z.output<typeof engagementSchema>) {
    await this.access.client(u, b.clientId);
    const e = await this.db.$transaction(async (tx) => {
      const e = await tx.engagement.create({ data: { ...this.data(b), code: await this.posting.nextNumber(tx, 'engagement', 'ENG', new Date()), ...(b.partnerId !== u.id ? { members: { create: { userId: u.id, roleTitle: 'Manager' } } } : {}) } });
      await this.activity.log(u, { module: 'engagements', action: 'engagement.create', entityType: 'Engagement', entityId: e.id, clientId: e.clientId, summary: `Opened engagement ${e.name}` }, tx);
      return e;
    });
    if (b.partnerId !== u.id) await this.notify.send([b.partnerId], { type: 'engagement', title: `You are the partner on ${e.name}`, link: `/engagements/${e.id}` });
    return this.redact(u, e);
  }
  async update(u: AuthUser, id: string, b: z.output<typeof engagementSchema>) {
    const before = await this.access.engagement(u, id);
    if (b.clientId !== before.clientId) throw conflict('An engagement cannot move to another client. Create a new one instead.');
    const data: Partial<ReturnType<typeof this.data>> = this.data(b);
    // Someone who cannot see fees must not overwrite them with blanks.
    if (!u.can('engagements.financials')) for (const k of FINANCIAL) delete data[k];
    const e = await this.db.$transaction(async (tx) => {
      const e = await tx.engagement.update({ where: { id }, data });
      await this.activity.log(u, { module: 'engagements', action: 'engagement.update', entityType: 'Engagement', entityId: id, clientId: e.clientId, summary: `Updated engagement ${e.name}`, changes: diff(before, data) }, tx);
      return e;
    });
    return this.redact(u, e);
  }

  async setMember(u: AuthUser, engagementId: string, b: z.output<typeof memberSchema>) {
    const e = await this.access.engagement(u, engagementId);
    const rate = u.can('engagements.financials') ? { billRate: b.billRate } : {};
    const existed = await this.db.engagementMember.findUnique({ where: { engagementId_userId: { engagementId, userId: b.userId } } });
    await this.db.engagementMember.upsert({ where: { engagementId_userId: { engagementId, userId: b.userId } }, create: { engagementId, userId: b.userId, roleTitle: b.roleTitle, ...rate }, update: { roleTitle: b.roleTitle, ...rate } });
    if (!existed) {
      await this.activity.log(u, { module: 'engagements', action: 'engagement.member_add', entityType: 'Engagement', entityId: engagementId, clientId: e.clientId, summary: `Added a team member to ${e.name}`, changes: { userId: { from: null, to: b.userId } } });
      if (b.userId !== u.id) await this.notify.send([b.userId], { type: 'engagement', title: `You joined ${e.name}`, link: `/engagements/${engagementId}` });
    }
  }
  async removeMember(u: AuthUser, engagementId: string, userId: string) {
    const e = await this.access.engagement(u, engagementId);
    await this.db.engagementMember.delete({ where: { engagementId_userId: { engagementId, userId } } });
    await this.activity.log(u, { module: 'engagements', action: 'engagement.member_remove', entityType: 'Engagement', entityId: engagementId, clientId: e.clientId, summary: `Removed a team member from ${e.name}`, changes: { userId: { from: userId, to: null } } });
  }
  async saveProject(u: AuthUser, engagementId: string, b: z.output<typeof projectSchema>, id?: string) {
    await this.access.engagement(u, engagementId);
    const data = { ...b, startDate: day(b.startDate), endDate: day(b.endDate) };
    return id ? this.db.project.update({ where: { id, engagementId }, data }) : this.db.project.create({ data: { ...data, engagementId } });
  }
  async removeProject(u: AuthUser, engagementId: string, id: string) { await this.access.engagement(u, engagementId); await this.db.project.delete({ where: { id, engagementId } }); }
  async addMilestone(u: AuthUser, engagementId: string, b: z.output<typeof milestoneSchema>) {
    await this.access.engagement(u, engagementId);
    return this.db.milestone.create({ data: { name: b.name, dueDate: day(b.dueDate), engagementId } });
  }
  async toggleMilestone(u: AuthUser, engagementId: string, id: string) {
    await this.access.engagement(u, engagementId);
    const m = await this.db.milestone.findUniqueOrThrow({ where: { id, engagementId } });
    return this.db.milestone.update({ where: { id }, data: { completedAt: m.completedAt ? null : new Date() } });
  }
  async removeMilestone(u: AuthUser, engagementId: string, id: string) { await this.access.engagement(u, engagementId); await this.db.milestone.delete({ where: { id, engagementId } }); }

  async comments(u: AuthUser, engagementId: string) {
    await this.access.engagement(u, engagementId);
    return this.db.comment.findMany({ where: { engagementId }, include: { user: person }, orderBy: { createdAt: 'asc' }, take: 500 });
  }
  async comment(u: AuthUser, engagementId: string, b: z.output<typeof commentSchema>) {
    const e = await this.access.engagement(u, engagementId);
    const allowed = await this.audience(engagementId);
    const mentions = b.mentions.filter((m) => allowed.has(m));
    if (mentions.length < b.mentions.length) throw invalid('You can only mention people who can see this engagement.');
    const c = await this.db.comment.create({ data: { body: b.body, engagementId, userId: u.id, mentions: { create: mentions.map((userId) => ({ userId })) } }, include: { user: person } });
    await this.notify.send(mentions.filter((m) => m !== u.id), { type: 'mention', title: `${u.name} mentioned you on ${e.name}`, body: b.body.slice(0, 200), link: `/engagements/${engagementId}?tab=discussion` });
    return c;
  }
  /** Everyone who can open the engagement, so mentions never leak it. */
  async audience(engagementId: string) {
    const e = await this.db.engagement.findUniqueOrThrow({ where: { id: engagementId }, include: { members: true, client: { select: { relationshipManagerId: true } } } });
    return new Set([e.partnerId, ...e.members.map((m) => m.userId), ...(e.client.relationshipManagerId ? [e.client.relationshipManagerId] : []), ...(await this.notify.holders('engagements.read_all'))]);
  }

  async profitability(u: AuthUser, id: string) {
    await this.access.engagement(u, id);
    return (await profitability(this.db, { id }))[0];
  }
}

/** Revenue is net of tax and credit notes; cost is approved time at cost plus approved expenses. */
export async function profitability(db: PrismaService, where: Prisma.EngagementWhereInput) {
  const rows = await db.engagement.findMany({
    where, orderBy: { name: 'asc' },
    select: {
      id: true, code: true, name: true, status: true, clientId: true, feeAmount: true, budgetCost: true, budgetHours: true, client: { select: { name: true } },
      invoices: { where: { status: { notIn: ['DRAFT', 'VOID'] } }, select: { subtotal: true, discountTotal: true, creditNotes: { select: { netAmount: true } } } },
      timeEntries: { where: { status: 'APPROVED' }, select: { hours: true, costRate: true, billRate: true, billable: true, invoiceId: true } },
      expenses: { where: { status: 'APPROVED' }, select: { amount: true } },
    },
  });
  return rows.map((e) => {
    const revenue = sum(e.invoices.map((i) => D(i.subtotal).minus(D(i.discountTotal)).minus(sum(i.creditNotes.map((c) => c.netAmount)))));
    const time = round2(sum(e.timeEntries.map((t) => D(t.hours).times(D(t.costRate)))));
    const expenses = sum(e.expenses.map((x) => x.amount));
    const cost = time.plus(expenses);
    const profit = revenue.minus(cost);
    return {
      id: e.id, code: e.code, name: e.name, status: e.status, clientId: e.clientId, client: e.client.name, fee: e.feeAmount, budgetCost: e.budgetCost, budgetHours: e.budgetHours,
      hours: sum(e.timeEntries.map((t) => t.hours)), billableHours: sum(e.timeEntries.filter((t) => t.billable).map((t) => t.hours)),
      unbilled: round2(sum(e.timeEntries.filter((t) => t.billable && !t.invoiceId).map((t) => D(t.hours).times(D(t.billRate))))),
      revenue, timeCost: time, expenses, cost, profit, margin: revenue.gt(0) ? profit.div(revenue).times(100).toDecimalPlaces(1).toNumber() : null,
    };
  });
}
