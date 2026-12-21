import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import { env } from '../../core/env.js';

export const QUEUE = 'system';
export type JobName = 'automation' | 'emails' | 'backup' | 'backup-schedule';
export function redisConnection() {
  const u = new URL(env.REDIS_URL);
  return { host: u.hostname, port: Number(u.port || 6379), username: u.username || undefined, password: u.password ? decodeURIComponent(u.password) : undefined, db: Number(u.pathname.slice(1) || 0), tls: u.protocol === 'rediss:' ? {} : undefined };
}

@Injectable()
export class QueueService implements OnModuleDestroy {
  readonly queue = new Queue(QUEUE, { connection: { ...redisConnection(), maxRetriesPerRequest: 1 }, defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: 200, removeOnFail: 500 } });
  constructor() { this.queue.on('error', () => undefined); }
  add(name: JobName, data: Record<string, unknown> = {}) { return this.queue.add(name, data, name === 'backup' ? { attempts: 1 } : {}); }
  async healthy() {
    try { await Promise.race([this.queue.getJobCounts('waiting'), new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 1500))]); return true; } catch { return false; }
  }
  async onModuleDestroy() { await this.queue.close().catch(() => undefined); }
}
