import { Controller, Get, HttpCode, Injectable, Module, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { settingSchemas, type SettingKey } from '@ap/shared';
import { z } from 'zod';
import { ActivityService, diff } from '../../core/activity.service.js';
import { AuthUser, Me, Public, Require } from '../../core/auth.js';
import { env } from '../../core/env.js';
import { invalid, ZBody } from '../../core/http.js';
import { PrismaService } from '../../core/prisma.service.js';
import { SettingsStore } from '../../core/settings.store.js';
import { StorageService } from '../../core/storage.service.js';
import { AutomationModule } from '../automation/automation.module.js';
import { MailerService } from '../automation/mailer.service.js';
import { QueueService } from '../automation/queue.service.js';

@Injectable()
export class SettingsService {
  constructor(private readonly db: PrismaService, private readonly store: SettingsStore, private readonly activity: ActivityService, private readonly mailer: MailerService, private readonly queue: QueueService, private readonly storage: StorageService) {}
  /** Shown on the sign-in page, so it holds nothing beyond the firm's name, logo and currency. */
  async branding() { const s = await this.store.all(); return { name: s.firm.name, logoDataUrl: s.brand.logoDataUrl, currency: s.currency }; }
  all() { return this.store.all(); }
  async set(u: AuthUser, key: string, value: unknown) {
    if (!Object.hasOwn(settingSchemas, key)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Setting not found.' });
    const k = key as SettingKey;
    const r = settingSchemas[k].safeParse(value);
    if (!r.success) throw invalid(`${r.error.issues[0]!.path.join('.')}: ${r.error.issues[0]!.message}`);
    const before = await this.store.get(k);
    if (k === 'currency' && (before as { code: string }).code !== (r.data as { code: string }).code && (await this.db.journalEntry.count({ where: { status: 'POSTED' } }))) throw invalid('The currency cannot change once entries are posted.');
    await this.db.$transaction(async (tx) => {
      await this.store.set(k, r.data, u.id, tx);
      await this.activity.log(u, { module: 'admin', action: 'settings.update', entityType: 'Setting', entityId: key, summary: `Changed ${key} settings`, changes: diff(before, r.data) }, tx);
    });
    return this.store.get(k);
  }
  async integrations() {
    const [queue, storage, waiting, failed] = await Promise.all([this.queue.healthy(), this.storage.healthy(), this.db.emailMessage.count({ where: { status: 'QUEUED' } }), this.db.emailMessage.count({ where: { status: 'FAILED' } })]);
    return { email: { configured: this.mailer.configured, host: env.SMTP_HOST ?? null, from: env.SMTP_FROM, waiting, failed }, storage: { driver: this.storage.driver, healthy: storage, bucket: env.S3_BUCKET ?? null, encryptedAtRest: this.storage.driver === 'local' || env.S3_SSE }, queue: { healthy: queue } };
  }
  async testEmail(u: AuthUser) {
    if (!this.mailer.configured) throw invalid('Email is not configured. Set SMTP_HOST on the server.');
    const { email } = await this.db.user.findUniqueOrThrow({ where: { id: u.id } });
    try { await this.mailer.send(email, 'Test email', 'Email from your practice management system is working.'); } catch (e) { throw invalid(`The mail server refused the message: ${e instanceof Error ? e.message : 'unknown error'}`); }
    return { to: email };
  }
}
const anyValue = z.unknown();

@ApiTags('Settings') @ApiBearerAuth()
@Controller('settings')
export class SettingsController {
  constructor(private readonly s: SettingsService) {}
  @Get('branding') @Public() branding() { return this.s.branding(); }
  @Get() @Require('admin.settings') all() { return this.s.all(); }
  @Get('integrations') @Require('admin.settings') integrations() { return this.s.integrations(); }
  @Post('integrations/test-email') @HttpCode(200) @Require('admin.settings') test(@Me() u: AuthUser) { return this.s.testEmail(u); }
  @Put(':key') @Require('admin.settings') set(@Me() u: AuthUser, @Param('key') key: string, @ZBody(anyValue) b: unknown) { return this.s.set(u, key, b); }
}
@Module({ imports: [AutomationModule], controllers: [SettingsController], providers: [SettingsService] })
export class SettingsModule {}
