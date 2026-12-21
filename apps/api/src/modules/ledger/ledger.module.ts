import { Controller, ForbiddenException, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { dateOnly, decisionSchema, listQuery, statementPackageSchema } from '@ap/shared';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { ActivityService } from '../../core/activity.service.js';
import { AuthUser, Me, Require } from '../../core/auth.js';
import { conflict, day, page, paging, today, ZBody, ZQuery } from '../../core/http.js';
import { NotifyService } from '../../core/notify.service.js';
import { PrismaService } from '../../core/prisma.service.js';
import { LedgerService } from './ledger.service.js';

const asOfQuery = z.object({ asOf: dateOnly.optional() });
const periodQuery = z.object({ from: dateOnly, to: dateOnly });
const accountQuery = listQuery.extend({ from: dateOnly.optional(), to: dateOnly.optional() });

@Injectable()
export class StatementPackagesService {
  constructor(private readonly db: PrismaService, private readonly ledger: LedgerService, private readonly activity: ActivityService, private readonly notify: NotifyService) {}
  list(q: z.output<typeof listQuery>) { return page(q, this.db.statementPackage.findMany({ ...paging(q), omit: { snapshot: true }, orderBy: { submittedAt: 'desc' } }), this.db.statementPackage.count()); }
  get(id: string) { return this.db.statementPackage.findUniqueOrThrow({ where: { id } }); }
  /** Freezes the figures, so what a partner approves is exactly what was submitted. */
  async submit(u: AuthUser, b: z.output<typeof statementPackageSchema>) {
    const snapshot = await this.ledger.statements(day(b.startDate), day(b.endDate));
    if (!snapshot.trialBalance.balanced || !snapshot.balanceSheet.balanced) throw conflict('The ledger does not balance, so statements cannot be submitted.');
    const p = await this.db.statementPackage.create({ data: { title: b.title, startDate: day(b.startDate), endDate: day(b.endDate), snapshot: snapshot as unknown as Prisma.InputJsonValue, submittedById: u.id } });
    await this.activity.log(u, { module: 'accounting', action: 'statements.submit', entityType: 'StatementPackage', entityId: p.id, summary: `Submitted “${p.title}” for approval` });
    await this.notify.send(await this.notify.holders('accounting.approve_statements', u.id), { type: 'approval', title: `Financial statements to approve: ${p.title}`, link: '/accounting/statements?tab=approvals' });
    return p;
  }
  async decide(u: AuthUser, id: string, b: z.output<typeof decisionSchema>) {
    const p = await this.get(id);
    if (p.submittedById === u.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot approve statements you submitted.' });
    const { count } = await this.db.statementPackage.updateMany({ where: { id, status: 'SUBMITTED' }, data: { status: b.approve ? 'APPROVED' : 'REJECTED', decidedById: u.id, decidedAt: new Date(), decisionNote: b.note } });
    if (!count) throw conflict('These statements were already decided.');
    await this.activity.log(u, { module: 'accounting', action: b.approve ? 'statements.approve' : 'statements.reject', entityType: 'StatementPackage', entityId: id, summary: `${b.approve ? 'Approved' : 'Rejected'} “${p.title}”` });
    await this.notify.send([p.submittedById], { type: 'approval', title: `${p.title}: ${b.approve ? 'approved' : 'rejected'}`, body: b.note ?? '', link: '/accounting/statements?tab=approvals' });
  }
}

@ApiTags('Ledger') @ApiBearerAuth()
@Controller('ledger')
export class LedgerController {
  constructor(private readonly s: LedgerService, private readonly packages: StatementPackagesService) {}
  @Get('trial-balance') @Require('accounting.read') tb(@ZQuery(asOfQuery) q: z.output<typeof asOfQuery>) { return this.s.trialBalance(q.asOf ? day(q.asOf) : today()); }
  @Get('statements') @Require('accounting.read') statements(@ZQuery(periodQuery) q: z.output<typeof periodQuery>) { return this.s.statements(day(q.from), day(q.to)); }
  @Get('accounts/:id') @Require('accounting.read')
  async account(@Param('id', ParseUUIDPipe) id: string, @ZQuery(accountQuery) q: z.output<typeof accountQuery>) {
    const { total, ...data } = await this.s.accountLedger(id, q.from ? day(q.from) : undefined, q.to ? day(q.to) : undefined, (q.page - 1) * q.pageSize, q.pageSize);
    return { data, meta: { page: q.page, pageSize: q.pageSize, total, pageCount: Math.max(1, Math.ceil(total / q.pageSize)) } };
  }
  @Get('packages') @Require('accounting.read') list(@ZQuery(listQuery) q: z.output<typeof listQuery>) { return this.packages.list(q); }
  @Get('packages/:id') @Require('accounting.read') get(@Param('id', ParseUUIDPipe) id: string) { return this.packages.get(id); }
  @Post('packages') @Require('accounting.post') submit(@Me() u: AuthUser, @ZBody(statementPackageSchema) b: z.output<typeof statementPackageSchema>) { return this.packages.submit(u, b); }
  @Post('packages/:id/decide') @HttpCode(200) @Require('accounting.approve_statements') decide(@Me() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ZBody(decisionSchema) b: z.output<typeof decisionSchema>) { return this.packages.decide(u, id, b); }
}
@Module({ controllers: [LedgerController], providers: [LedgerService, StatementPackagesService], exports: [LedgerService] })
export class LedgerModule {}
