import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { attendanceSchema, compensationSchema, decisionSchema, employeeSchema, leaveSchema, reviewSchema } from '@ap/shared';
import { dateOnly, E, listQuery } from '@ap/shared';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { ActivityService, diff } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { CryptoService } from '../../core/crypto.service.js';
import { conflict, day, dayOrNull, invalid, like, orderBy, page, paging, today } from '../../core/http.js';
import { NotifyService } from '../../core/notify.service.js';
import { PostingService } from '../../core/posting.service.js';
import { PrismaService } from '../../core/prisma.service.js';

export const employeeQuery = listQuery.extend({ status: z.enum(E.employeeStatus).optional(), departmentId: z.uuid().optional() });
export const leaveQuery = listQuery.extend({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']).optional(), scope: z.enum(['mine', 'team']).default('mine') });
export const attendanceQuery = z.object({ date: dateOnly });

const PAY = { basicSalary: true, allowances: true, annualRent: true, hourlyCost: true, bankDetailsEnc: true, taxIdEnc: true } as const;
const ONBOARDING = ['Sign employment contract', 'Collect identity and tax documents', 'Create system account', 'Sign confidentiality and independence declaration', 'Introduce to team and assign a buddy', 'Complete first-week review'];
const named = { department: { select: { id: true, name: true } }, jobTitle: { select: { id: true, name: true } } };

/** Weekdays only. Public holidays are not known to the system. */
export function workingDays(a: Date, b: Date) {
  let n = 0;
  for (let t = a.getTime(); t <= b.getTime(); t += 86_400_000) { const d = new Date(t).getUTCDay(); if (d !== 0 && d !== 6) n++; }
  return n;
}

@Injectable()
export class EmployeesService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService, private readonly crypto: CryptoService, private readonly notify: NotifyService, private readonly posting: PostingService) {}

  list(q: z.output<typeof employeeQuery>) {
    const where: Prisma.EmployeeWhereInput = { status: q.status, departmentId: q.departmentId, ...(q.q ? { OR: [{ firstName: like(q.q) }, { lastName: like(q.q) }, { email: like(q.q) }, { number: like(q.q) }] } : {}) };
    return page(q, this.db.employee.findMany({ where, omit: PAY, include: named, ...paging(q), orderBy: orderBy(q, ['firstName', 'number', 'hireDate', 'status', 'department.name'], { firstName: 'asc' }) }), this.db.employee.count({ where }));
  }
  private async self(u: AuthUser) {
    const e = await this.db.employee.findUnique({ where: { userId: u.id } });
    if (!e) throw new NotFoundException({ code: 'NO_STAFF_RECORD', message: 'Your login is not linked to a staff record. Ask HR to link it.' });
    return e;
  }
  /** HR sees everyone; anyone else only their own record. */
  async get(u: AuthUser, id: string) {
    const e = await this.db.employee.findFirst({ where: { id, ...(u.can('hr.read') ? {} : { userId: u.id }) }, omit: PAY, include: { ...named, manager: { select: { id: true, firstName: true, lastName: true } }, user: { select: { id: true, email: true, status: true } }, onboarding: true, reviews: { orderBy: { createdAt: 'desc' } } } });
    if (!e) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Employee not found.' });
    const year = today().getUTCFullYear();
    const used = await this.db.leaveRequest.aggregate({ where: { employeeId: id, type: 'Annual', status: 'APPROVED', startDate: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) } }, _sum: { days: true } });
    return { ...e, leaveUsed: used._sum.days ?? 0 };
  }
  async create(u: AuthUser, b: z.output<typeof employeeSchema>) {
    const userId = b.userId ?? (await this.db.user.findFirst({ where: { email: b.email, employee: null }, select: { id: true } }))?.id ?? null;
    return this.db.$transaction(async (tx) => {
      const e = await tx.employee.create({ data: { ...b, userId, hireDate: day(b.hireDate), exitDate: dayOrNull(b.exitDate), number: await this.posting.nextNumber(tx, 'employee', 'EMP', new Date()), ...(b.status === 'ONBOARDING' ? { onboarding: { create: ONBOARDING.map((title) => ({ title })) } } : {}) }, omit: PAY });
      await this.activity.log(u, { module: 'hr', action: 'employee.create', entityType: 'Employee', entityId: e.id, summary: `Added employee ${e.firstName} ${e.lastName}` }, tx);
      return e;
    });
  }
  async update(u: AuthUser, id: string, b: z.output<typeof employeeSchema>) {
    if (b.managerId === id) throw invalid('An employee cannot be their own manager.');
    const before = await this.db.employee.findUniqueOrThrow({ where: { id }, omit: PAY });
    const data = { ...b, hireDate: day(b.hireDate), exitDate: dayOrNull(b.exitDate) };
    const e = await this.db.employee.update({ where: { id }, data, omit: PAY });
    await this.activity.log(u, { module: 'hr', action: 'employee.update', entityType: 'Employee', entityId: id, summary: `Updated employee ${e.firstName} ${e.lastName}`, changes: diff(before, data) });
    return e;
  }
  async compensation(u: AuthUser, id: string) {
    const e = await this.db.employee.findUniqueOrThrow({ where: { id }, select: { ...PAY, firstName: true, lastName: true } });
    await this.activity.log(u, { module: 'payroll', action: 'compensation.view', entityType: 'Employee', entityId: id, summary: `Viewed pay details of ${e.firstName} ${e.lastName}` });
    return { basicSalary: e.basicSalary, allowances: e.allowances, annualRent: e.annualRent, hourlyCost: e.hourlyCost, bankDetails: this.crypto.decrypt(e.bankDetailsEnc), taxId: this.crypto.decrypt(e.taxIdEnc) };
  }
  async setCompensation(u: AuthUser, id: string, b: z.output<typeof compensationSchema>) {
    const { bankDetails, taxId, ...pay } = b;
    const before = await this.db.employee.findUniqueOrThrow({ where: { id } });
    await this.db.employee.update({ where: { id }, data: { ...(pay as Record<string, number>), bankDetailsEnc: this.crypto.encrypt(bankDetails), taxIdEnc: this.crypto.encrypt(taxId) } });
    await this.activity.log(u, { module: 'payroll', action: 'compensation.update', entityType: 'Employee', entityId: id, summary: `Changed pay details of ${before.firstName} ${before.lastName}`, changes: diff(before, pay) });
  }
  async toggleOnboarding(id: string, itemId: string) {
    const i = await this.db.onboardingItem.findUniqueOrThrow({ where: { id: itemId, employeeId: id } });
    return this.db.onboardingItem.update({ where: { id: itemId }, data: { completedAt: i.completedAt ? null : new Date() } });
  }
  async review(u: AuthUser, id: string, b: z.output<typeof reviewSchema>) {
    const r = await this.db.performanceReview.create({ data: { ...b, employeeId: id, reviewerId: u.id } });
    await this.activity.log(u, { module: 'hr', action: 'review.create', entityType: 'Employee', entityId: id, summary: `Recorded a performance review for ${b.period}` });
    return r;
  }

  structure() { return Promise.all([this.db.department.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { employees: true } } } }), this.db.jobTitle.findMany({ orderBy: { name: 'asc' }, include: { department: { select: { name: true } }, _count: { select: { employees: true } } } })]).then(([departments, jobTitles]) => ({ departments, jobTitles })); }
  addDepartment(name: string) { return this.db.department.create({ data: { name } }); }
  addJobTitle(b: { name: string; departmentId?: string | null }) { return this.db.jobTitle.create({ data: b }); }
  async removeDepartment(id: string) { if (await this.db.employee.count({ where: { departmentId: id } })) throw conflict('Move its employees to another department first.'); await this.db.department.delete({ where: { id } }); }
  async removeJobTitle(id: string) { if (await this.db.employee.count({ where: { jobTitleId: id } })) throw conflict('Give its employees another job title first.'); await this.db.jobTitle.delete({ where: { id } }); }

  // ── attendance ──
  async attendance(date: string) {
    const rows = await this.db.employee.findMany({ where: { status: { in: ['ACTIVE', 'ONBOARDING', 'ON_LEAVE'] } }, select: { id: true, firstName: true, lastName: true, department: { select: { name: true } }, attendance: { where: { date: day(date) } }, leave: { where: { status: 'APPROVED', startDate: { lte: day(date) }, endDate: { gte: day(date) } }, select: { type: true } } }, orderBy: { firstName: 'asc' } });
    return rows.map(({ attendance, leave, ...e }) => ({ ...e, record: attendance[0] ?? null, onLeave: leave[0]?.type ?? null }));
  }
  async setAttendance(u: AuthUser, b: z.output<typeof attendanceSchema>) {
    if (day(b.date) > today()) throw invalid('Attendance cannot be recorded for a future date.');
    const r = await this.db.attendance.upsert({ where: { employeeId_date: { employeeId: b.employeeId, date: day(b.date) } }, create: { ...b, date: day(b.date) }, update: { status: b.status } });
    await this.activity.log(u, { module: 'hr', action: 'attendance.set', entityType: 'Employee', entityId: b.employeeId, summary: `Marked ${b.status.toLowerCase()} on ${b.date}` });
    return r;
  }
  async myDay(u: AuthUser) { const e = await this.self(u); return this.db.attendance.findUnique({ where: { employeeId_date: { employeeId: e.id, date: today() } } }); }
  async clock(u: AuthUser) {
    const e = await this.self(u);
    const key = { employeeId_date: { employeeId: e.id, date: today() } };
    const now = new Date();
    const a = await this.db.attendance.findUnique({ where: key });
    if (a?.clockOut) throw conflict('You have already clocked out today.');
    return this.db.attendance.upsert({ where: key, create: { employeeId: e.id, date: today(), status: 'PRESENT', clockIn: now }, update: a?.clockIn ? { clockOut: now } : { clockIn: now, status: 'PRESENT' } });
  }

  // ── leave ──
  leave(u: AuthUser, q: z.output<typeof leaveQuery>) {
    const where: Prisma.LeaveRequestWhereInput = { status: q.status, employee: q.scope === 'mine' ? { userId: u.id } : u.can('hr.leave') || u.can('hr.read') ? { OR: [{ userId: null }, { userId: { not: u.id } }] } : { manager: { userId: u.id } } };
    return page(q, this.db.leaveRequest.findMany({ where, include: { employee: { select: { id: true, firstName: true, lastName: true } } }, ...paging(q), orderBy: { startDate: 'desc' } }), this.db.leaveRequest.count({ where }));
  }
  async requestLeave(u: AuthUser, b: z.output<typeof leaveSchema>) {
    const e = await this.self(u);
    const [s, f] = [day(b.startDate), day(b.endDate)];
    const days = workingDays(s, f);
    if (!days) throw invalid('Those dates are all weekend days.');
    if (await this.db.leaveRequest.count({ where: { employeeId: e.id, status: { in: ['PENDING', 'APPROVED'] }, startDate: { lte: f }, endDate: { gte: s } } })) throw conflict('You already have leave over some of those dates.');
    if (b.type === 'Annual') {
      const y = s.getUTCFullYear();
      const used = await this.db.leaveRequest.aggregate({ where: { employeeId: e.id, type: 'Annual', status: { in: ['PENDING', 'APPROVED'] }, startDate: { gte: new Date(Date.UTC(y, 0, 1)), lt: new Date(Date.UTC(y + 1, 0, 1)) } }, _sum: { days: true } });
      const left = e.annualLeaveDays - (used._sum.days ?? 0);
      if (days > left) throw invalid(`You have ${left} annual leave day${left === 1 ? '' : 's'} left for ${y}, and this is ${days}.`);
    }
    const r = await this.db.leaveRequest.create({ data: { ...b, startDate: s, endDate: f, days, employeeId: e.id } });
    const manager = e.managerId ? (await this.db.employee.findUnique({ where: { id: e.managerId }, select: { userId: true } }))?.userId : null;
    await this.notify.send(manager ? [manager] : await this.notify.holders('hr.leave', u.id), { type: 'approval', title: `Leave request from ${u.name}`, body: `${b.type}, ${days} day${days === 1 ? '' : 's'} from ${b.startDate}`, link: '/leave?scope=team' });
    return r;
  }
  async decideLeave(u: AuthUser, id: string, d: z.output<typeof decisionSchema>) {
    const r = await this.db.leaveRequest.findUniqueOrThrow({ where: { id }, include: { employee: { include: { manager: { select: { userId: true } } } } } });
    if (r.employee.userId === u.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot approve your own leave.' });
    if (!u.can('hr.leave') && r.employee.manager?.userId !== u.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only the line manager or HR can decide this request.' });
    const { count } = await this.db.leaveRequest.updateMany({ where: { id, status: 'PENDING' }, data: { status: d.approve ? 'APPROVED' : 'REJECTED', decidedById: u.id, decidedAt: new Date() } });
    if (!count) throw conflict('This request was already decided.');
    await this.activity.log(u, { module: 'hr', action: d.approve ? 'leave.approve' : 'leave.reject', entityType: 'Employee', entityId: r.employeeId, summary: `${d.approve ? 'Approved' : 'Rejected'} leave for ${r.employee.firstName} ${r.employee.lastName}` });
    await this.notify.send([r.employee.userId], { type: 'approval', title: `Your leave was ${d.approve ? 'approved' : 'declined'}`, body: d.note ?? '', link: '/leave' });
  }
  async cancelLeave(u: AuthUser, id: string) {
    const { count } = await this.db.leaveRequest.updateMany({ where: { id, employee: { userId: u.id }, OR: [{ status: 'PENDING' }, { status: 'APPROVED', startDate: { gt: today() } }] }, data: { status: 'CANCELLED' } });
    if (!count) throw conflict('Leave that has started or been declined cannot be cancelled.');
  }
}
