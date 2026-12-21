import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { dateOnly, listQuery } from '@ap/shared';
import type { PermissionKey } from '@ap/types';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { AccessService } from '../../core/access.service.js';
import { AuthUser, Me, Require, SignedIn } from '../../core/auth.js';
import { day, like, page, paging, ZQuery } from '../../core/http.js';
import { PrismaService } from '../../core/prisma.service.js';

const logQuery = listQuery.extend({ module: z.string().max(30).optional(), userId: z.uuid().optional(), entityId: z.string().max(60).optional(), from: dateOnly.optional(), to: dateOnly.optional() });
type LogQuery = z.output<typeof logQuery>;
const who = { user: { select: { id: true, firstName: true, lastName: true } } };

/** Which permission reveals each module's entries in the everyday activity feed. */
const FEED: Record<string, PermissionKey> = {
  clients: 'clients.read', engagements: 'engagements.read', invoices: 'invoices.read', payments: 'invoices.read', accounting: 'accounting.read', payables: 'payables.read',
  tax: 'tax.read', audit: 'audit.read', hr: 'hr.read', payroll: 'payroll.read', documents: 'documents.read', admin: 'admin.logs',
};

@Injectable()
export class AuditLogsService {
  constructor(private readonly db: PrismaService, private readonly access: AccessService) {}
  private range(q: LogQuery) { return q.from || q.to ? { gte: q.from ? day(q.from) : undefined, lt: q.to ? new Date(day(q.to).getTime() + 86_400_000) : undefined } : undefined; }

  list(q: LogQuery) {
    const where: Prisma.ActivityLogWhereInput = { module: q.module, userId: q.userId, entityId: q.entityId, createdAt: this.range(q), ...(q.q ? { summary: like(q.q) } : {}) };
    return page(q, this.db.activityLog.findMany({ where, include: who, ...paging(q), orderBy: { createdAt: 'desc' } }), this.db.activityLog.count({ where }));
  }
  logins(q: LogQuery) {
    const where: Prisma.LoginEventWhereInput = { userId: q.userId, createdAt: this.range(q), ...(q.q ? { email: like(q.q) } : {}) };
    return page(q, this.db.loginEvent.findMany({ where, ...paging(q), orderBy: { createdAt: 'desc' } }), this.db.loginEvent.count({ where }));
  }
  /** Recent activity, limited to modules and clients the reader can already see. */
  async feed(u: AuthUser, q: LogQuery) {
    const modules = Object.keys(FEED).filter((m) => u.can(FEED[m]!));
    const scope: Prisma.ActivityLogWhereInput = u.can('clients.read_all') ? {} : {
      OR: [{ clientId: null, module: { in: ['accounting', 'payables', 'hr', 'payroll', 'admin'] } }, { userId: u.id }, { clientId: { in: (await this.db.client.findMany({ where: this.access.clients(u), select: { id: true } })).map((c) => c.id) } }],
    };
    const where: Prisma.ActivityLogWhereInput = { AND: [{ module: { in: modules } }, scope, q.entityId ? { entityId: q.entityId } : {}] };
    return page(q, this.db.activityLog.findMany({ where, select: { id: true, module: true, action: true, entityType: true, entityId: true, summary: true, createdAt: true, ...who }, ...paging(q), orderBy: { createdAt: 'desc' } }), this.db.activityLog.count({ where }));
  }
}
@ApiTags('Audit logs') @ApiBearerAuth()
@Controller()
export class AuditLogsController {
  constructor(private readonly logs: AuditLogsService) {}
  @Get('audit-logs') @Require('admin.logs') list(@ZQuery(logQuery) q: LogQuery) { return this.logs.list(q); }
  @Get('audit-logs/logins') @Require('admin.logs') logins(@ZQuery(logQuery) q: LogQuery) { return this.logs.logins(q); }
  @Get('activity') @SignedIn() feed(@Me() u: AuthUser, @ZQuery(logQuery) q: LogQuery) { return this.logs.feed(u, q); }
}
@Module({ controllers: [AuditLogsController], providers: [AuditLogsService] })
export class AuditLogsModule {}
