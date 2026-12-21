import 'reflect-metadata';
import { Logger as NestLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Worker, type Job } from 'bullmq';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { AutomationService } from './modules/automation/automation.service.js';
import { BackupService } from './modules/automation/backup.service.js';
import { MailerService } from './modules/automation/mailer.service.js';
import { QUEUE, QueueService, redisConnection, type JobName } from './modules/automation/queue.service.js';

const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: true });
app.useLogger(app.get(Logger));
app.enableShutdownHooks();
const log = new NestLogger('Worker');
const [automation, backups, mailer, queue] = [app.get(AutomationService), app.get(BackupService), app.get(MailerService), app.get(QueueService)];

const handlers: Record<JobName, (job: Job) => Promise<unknown>> = {
  automation: (j) => automation.run((j.data as { key?: string }).key),
  emails: () => mailer.flush(),
  backup: () => backups.run('manual'),
  'backup-schedule': () => backups.runIfDue(),
};
// One job at a time: automations must not overlap themselves.
const worker = new Worker(QUEUE, async (job) => handlers[job.name as JobName](job), { connection: { ...redisConnection(), maxRetriesPerRequest: null }, concurrency: 1 });
worker.on('failed', (job, e) => log.error(`${job?.name} failed: ${e.message}`));
worker.on('completed', (job) => { if (job.name !== 'emails') log.log(`${job.name} finished`); });
worker.on('error', (e) => log.error(e.message));

await queue.queue.upsertJobScheduler('automation-daily', { pattern: '0 5 * * *' }, { name: 'automation' });
await queue.queue.upsertJobScheduler('emails-minutely', { every: 60_000 }, { name: 'emails' });
await queue.queue.upsertJobScheduler('backup-hourly', { pattern: '15 * * * *' }, { name: 'backup-schedule' });
log.log('Worker ready');

for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => void worker.close().then(() => app.close()).then(() => process.exit(0)));
