import { Controller, Get, Module, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { randomUUID } from 'node:crypto';
import { LoggerModule } from 'nestjs-pino';
import { Public } from './core/auth.js';
import { CoreModule } from './core/core.module.js';
import { env } from './core/env.js';
import { PrismaService } from './core/prisma.service.js';
import { AccountingModule } from './modules/accounting/accounting.module.js';
import { AuditLogsModule } from './modules/audit-logs/audit-logs.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { AutomationModule } from './modules/automation/automation.module.js';
import { ClientsModule } from './modules/clients/clients.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { DocumentsModule } from './modules/documents/documents.module.js';
import { EmployeesModule } from './modules/employees/employees.module.js';
import { EngagementsModule } from './modules/engagements/engagements.module.js';
import { InvoicesModule } from './modules/invoices/invoices.module.js';
import { LedgerModule } from './modules/ledger/ledger.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { PayablesModule } from './modules/payables/payables.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { PayrollModule } from './modules/payroll/payroll.module.js';
import { PermissionsModule } from './modules/permissions/permissions.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { RolesModule } from './modules/roles/roles.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';
import { TasksModule } from './modules/tasks/tasks.module.js';
import { TaxModule } from './modules/tax/tax.module.js';
import { UsersModule } from './modules/users/users.module.js';

@ApiTags('Health') @SkipThrottle()
@Controller('health')
class HealthController {
  constructor(private readonly db: PrismaService) {}
  @Get() @Public()
  async check() { try { await this.db.$queryRaw`SELECT 1`; return { status: 'ok' }; } catch { throw new ServiceUnavailableException({ code: 'DATABASE_DOWN', message: 'The database is not reachable.' }); } }
}

@Module({
  imports: [
    LoggerModule.forRoot({ pinoHttp: {
      level: env.NODE_ENV === 'test' ? 'silent' : 'info', genReqId: () => randomUUID(),
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      serializers: { req: (r: { id: string; method: string; url: string }) => ({ id: r.id, method: r.method, url: r.url.split('?')[0] }) },
      autoLogging: { ignore: (r) => r.url?.includes('/health') ?? false },
      transport: env.NODE_ENV === 'development' ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
    } }),
    CoreModule, AuthModule, UsersModule, RolesModule, PermissionsModule, DashboardModule, ClientsModule, EngagementsModule, TasksModule, AccountingModule, LedgerModule, PayablesModule, InvoicesModule, PaymentsModule,
    TaxModule, AuditModule, EmployeesModule, PayrollModule, DocumentsModule, NotificationsModule, ReportsModule, AutomationModule, SettingsModule, AuditLogsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
