import { Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { computeTax, D, listQuery, payrollPaySchema, payrollRunSchema, round2, sum, type Amount } from '@ap/shared';
import type { z } from 'zod';
import { ActivityService } from '../../core/activity.service.js';
import { AuthUser, Me, Require, SignedIn } from '../../core/auth.js';
import { conflict, day, invalid, page, paging, ZBody, ZQuery } from '../../core/http.js';
import { ACC } from '../../core/ledger-accounts.js';
import { NotifyService } from '../../core/notify.service.js';
import { money, Pdf, pdfFile } from '../../core/output.js';
import { PostingService } from '../../core/posting.service.js';
import { PrismaService } from '../../core/prisma.service.js';
import { SettingsStore } from '../../core/settings.store.js';

/** One month's pay. PAYE is a twelfth of the tax on annualised pay. */
export function computePay(e: { basicSalary: Amount; allowances: Amount; annualRent: Amount }, rules: unknown, p: { pensionEmployeePct: number; pensionEmployerPct: number }) {
  const gross = D(e.basicSalary).plus(D(e.allowances));
  const pensionEmployee = round2(gross.times(p.pensionEmployeePct).div(100));
  const pensionEmployer = round2(gross.times(p.pensionEmployerPct).div(100));
  const annual = computeTax('PAYE', rules, { grossIncome: gross.times(12).toNumber(), pension: pensionEmployee.times(12).toNumber(), annualRent: D(e.annualRent).toNumber() });
  const paye = round2(D(annual.taxDue).div(12));
  return { basic: D(e.basicSalary), allowances: D(e.allowances), gross, pensionEmployee, pensionEmployer, paye, net: gross.minus(pensionEmployee).minus(paye) };
}

@Injectable()
export class PayrollService {
  constructor(private readonly db: PrismaService, private readonly posting: PostingService, private readonly activity: ActivityService, private readonly settings: SettingsStore, private readonly notify: NotifyService) {}

  async list(q: z.output<typeof listQuery>) {
    const r = await page(q, this.db.payrollRun.findMany({ ...paging(q), orderBy: { period: 'desc' }, include: { records: { select: { gross: true, net: true, paye: true } } } }), this.db.payrollRun.count());
    return { ...r, data: r.data.map(({ records, ...x }) => ({ ...x, staff: records.length, gross: sum(records.map((y) => y.gross)).toFixed(2), paye: sum(records.map((y) => y.paye)).toFixed(2), net: sum(records.map((y) => y.net)).toFixed(2) })) };
  }
  get(id: string) { return this.db.payrollRun.findUniqueOrThrow({ where: { id }, include: { records: { include: { employee: { select: { id: true, number: true, firstName: true, lastName: true } } }, orderBy: { employee: { firstName: 'asc' } } } } }); }

  async create(u: AuthUser, b: z.output<typeof payrollRunSchema>) {
    const start = day(`${b.period}-01`);
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
    const rules = await this.db.taxRuleSet.findFirst({ where: { taxType: 'PAYE', status: 'ACTIVE', effectiveFrom: { lte: end }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: end } }] }, orderBy: { version: 'desc' } });
    if (!rules) throw conflict('No active PAYE rules cover this month.');
    const staff = await this.db.employee.findMany({ where: { status: { in: ['ACTIVE', 'ONBOARDING', 'ON_LEAVE'] }, hireDate: { lte: end }, basicSalary: { gt: 0 } } });
    if (!staff.length) throw invalid('No employees have a salary set for this month.');
    const pension = await this.settings.get('payroll');
    const run = await this.db.payrollRun.create({ data: { period: b.period, payDate: day(b.payDate), createdById: u.id, records: { create: staff.map((e) => { const p = computePay(e, rules.config, pension); return { employeeId: e.id, ...(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.toFixed(2)])) as Record<keyof typeof p, string>) }; }) } } });
    await this.activity.log(u, { module: 'payroll', action: 'payroll.create', entityType: 'PayrollRun', entityId: run.id, summary: `Prepared payroll for ${b.period}` });
    await this.notify.send(await this.notify.holders('payroll.approve', u.id), { type: 'approval', title: `Payroll to approve: ${b.period}`, link: `/payroll?run=${run.id}` });
    return { ...run, rulesVerified: !!rules.verifiedAt };
  }
  async remove(u: AuthUser, id: string) {
    const { count } = await this.db.payrollRun.deleteMany({ where: { id, status: 'DRAFT' } });
    if (!count) throw conflict('Approved payroll cannot be deleted.');
    await this.activity.log(u, { module: 'payroll', action: 'payroll.delete', entityType: 'PayrollRun', entityId: id, summary: 'Deleted a draft payroll' });
  }
  async approve(u: AuthUser, id: string) {
    const r = await this.get(id);
    if (r.createdById === u.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Someone other than the person who prepared this payroll must approve it.' });
    const t = (k: 'gross' | 'pensionEmployee' | 'pensionEmployer' | 'paye' | 'net') => sum(r.records.map((x) => x[k]));
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.payrollRun.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'APPROVED', approvedById: u.id } });
      if (!count) throw conflict('This payroll was already approved.');
      const start = day(`${r.period}-01`);
      const e = await this.posting.post(tx, u.id, { date: new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)), description: `Payroll for ${r.period}`, reference: `PAY-${r.period}`, sourceType: 'PayrollRun', sourceId: id, lines: [
        { account: { code: ACC.SALARIES }, debit: t('gross') }, { account: { code: ACC.PENSION_EXPENSE }, debit: t('pensionEmployer') },
        { account: { code: ACC.PAYE }, credit: t('paye') }, { account: { code: ACC.PENSION }, credit: t('pensionEmployee').plus(t('pensionEmployer')) }, { account: { code: ACC.NET_PAY }, credit: t('net') },
      ] });
      await tx.payrollRun.update({ where: { id }, data: { journalEntryId: e.id } });
      await this.activity.log(u, { module: 'payroll', action: 'payroll.approve', entityType: 'PayrollRun', entityId: id, summary: `Approved payroll for ${r.period}` }, tx);
    });
  }
  async pay(u: AuthUser, id: string, b: z.output<typeof payrollPaySchema>) {
    const r = await this.get(id);
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.payrollRun.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'PAID' } });
      if (!count) throw conflict('Only approved, unpaid payroll can be marked as paid.');
      const bank = await tx.bankAccount.findUniqueOrThrow({ where: { id: b.bankAccountId } });
      const net = sum(r.records.map((x) => x.net));
      const e = await this.posting.post(tx, u.id, { date: day(b.date), description: `Net salaries for ${r.period}`, reference: `PAY-${r.period}`, sourceType: 'PayrollRun', sourceId: id, lines: [{ account: { code: ACC.NET_PAY }, debit: net }, { account: { id: bank.accountId }, credit: net }] });
      await tx.payrollRun.update({ where: { id }, data: { paymentEntryId: e.id, payDate: day(b.date) } });
      await this.activity.log(u, { module: 'payroll', action: 'payroll.pay', entityType: 'PayrollRun', entityId: id, summary: `Paid salaries for ${r.period}` }, tx);
    });
  }
  mine(u: AuthUser) { return this.db.payrollRecord.findMany({ where: { employee: { userId: u.id }, run: { status: { not: 'DRAFT' } } }, include: { run: { select: { period: true, payDate: true, status: true } } }, orderBy: { run: { period: 'desc' } }, take: 36 }); }
  async payslip(u: AuthUser, id: string) {
    const r = await this.db.payrollRecord.findFirst({ where: { id, ...(u.can('payroll.read') ? {} : { employee: { userId: u.id }, run: { status: { not: 'DRAFT' } } }) }, include: { run: true, employee: { include: { jobTitle: true, department: true } } } });
    if (!r) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Payslip not found.' });
    const s = await this.settings.all();
    const pdf = new Pdf(s, 'PAYSLIP');
    pdf.pairs([['Employee', `${r.employee.firstName} ${r.employee.lastName} (${r.employee.number})`], ['Job title', r.employee.jobTitle?.name ?? '-'], ['Department', r.employee.department?.name ?? '-'], ['Period', r.run.period], ['Status', r.run.status.toLowerCase()]]);
    pdf.doc.moveDown(0.8);
    pdf.table([{ key: 'k', label: 'Item', width: 3 }, { key: 'v', label: `Amount (${s.currency.code})`, money: true }], [{ k: 'Basic salary', v: r.basic }, { k: 'Allowances', v: r.allowances }, { k: 'Gross pay', v: r.gross, bold: true }, { k: 'Less: employee pension', v: D(r.pensionEmployee).neg() }, { k: 'Less: PAYE', v: D(r.paye).neg() }], { k: 'Net pay', v: r.net });
    pdf.text(`Employer pension contribution: ${s.currency.code} ${money(r.pensionEmployer)}`, true);
    return pdfFile(await pdf.end(s.firm.legalName), `Payslip ${r.employee.number} ${r.run.period}`);
  }
}
const Id = () => Param('id', ParseUUIDPipe);
@ApiTags('Payroll') @ApiBearerAuth()
@Controller('payroll')
export class PayrollController {
  constructor(private readonly s: PayrollService) {}
  @Get() @Require('payroll.read') list(@ZQuery(listQuery) q: z.output<typeof listQuery>) { return this.s.list(q); }
  @Get('mine') @SignedIn() mine(@Me() u: AuthUser) { return this.s.mine(u); }
  @Get('records/:id/payslip') @SignedIn() payslip(@Me() u: AuthUser, @Id() id: string) { return this.s.payslip(u, id); }
  @Get(':id') @Require('payroll.read') get(@Id() id: string) { return this.s.get(id); }
  @Post() @Require('payroll.run') create(@Me() u: AuthUser, @ZBody(payrollRunSchema) b: z.output<typeof payrollRunSchema>) { return this.s.create(u, b); }
  @Delete(':id') @Require('payroll.run') remove(@Me() u: AuthUser, @Id() id: string) { return this.s.remove(u, id); }
  @Post(':id/approve') @HttpCode(200) @Require('payroll.approve') approve(@Me() u: AuthUser, @Id() id: string) { return this.s.approve(u, id); }
  @Post(':id/pay') @HttpCode(200) @Require('payroll.approve') pay(@Me() u: AuthUser, @Id() id: string, @ZBody(payrollPaySchema) b: z.output<typeof payrollPaySchema>) { return this.s.pay(u, id, b); }
}
@Module({ controllers: [PayrollController], providers: [PayrollService] })
export class PayrollModule {}
