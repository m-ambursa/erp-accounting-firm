import { Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, ServiceUnavailableException } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { automationSchema } from '@ap/shared';
import type { z } from 'zod';
import { ActivityService } from '../../core/activity.service.js';
import { AuthUser, Me, Require } from '../../core/auth.js';
import { ZBody } from '../../core/http.js';
import { PrismaService } from '../../core/prisma.service.js';
import { InvoicesModule } from '../invoices/invoices.module.js';
import { AutomationService } from './automation.service.js';
import { BackupService } from './backup.service.js';
import { MailerService } from './mailer.service.js';
import { QueueService, type JobName } from './queue.service.js';

const Id = () => Param('id', ParseUUIDPipe);

@ApiTags('Automation and backups') @ApiBearerAuth()
@Controller()
export class AutomationController {
  constructor(private readonly s: AutomationService, private readonly backups: BackupService, private readonly queue: QueueService, private readonly db: PrismaService, private readonly activity: ActivityService) {}
  private async enqueue(name: JobName, data: Record<string, unknown>) {
    if (!(await this.queue.healthy())) throw new ServiceUnavailableException({ code: 'QUEUE_DOWN', message: 'The background queue is not reachable. Check that Redis is running.' });
    await this.queue.add(name, data);
    return { queued: true };
  }
  @Get('automations') @Require('admin.settings') list() { return this.s.list(); }
  @Patch('automations/:id') @Require('admin.settings') update(@Me() u: AuthUser, @Id() id: string, @ZBody(automationSchema) b: z.output<typeof automationSchema>) { return this.s.update(u, id, b); }
  @Post('automations/:id/run') @HttpCode(202) @Require('admin.settings')
  async run(@Me() u: AuthUser, @Id() id: string) {
    const r = await this.db.automationRule.findUniqueOrThrow({ where: { id } });
    await this.activity.log(u, { module: 'admin', action: 'automation.run', entityType: 'AutomationRule', entityId: id, summary: `Ran automation “${r.name}” by hand` });
    return this.enqueue('automation', { key: r.key });
  }
  @Get('backups') @Require('admin.backups') listBackups() { return this.backups.list(); }
  @Post('backups') @HttpCode(202) @Require('admin.backups')
  async backup(@Me() u: AuthUser) { await this.activity.log(u, { module: 'admin', action: 'backup.start', entityType: 'BackupRun', summary: 'Started a backup' }); return this.enqueue('backup', {}); }
  @Get('backups/:id/file') @Require('admin.backups') download(@Me() u: AuthUser, @Id() id: string) { return this.backups.download(u, id); }
}
@Module({ imports: [InvoicesModule], controllers: [AutomationController], providers: [AutomationService, BackupService, MailerService, QueueService], exports: [AutomationService, BackupService, MailerService, QueueService] })
export class AutomationModule {}
