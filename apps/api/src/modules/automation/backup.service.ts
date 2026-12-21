import { Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ActivityService } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { CryptoService, sha256 } from '../../core/crypto.service.js';
import { env } from '../../core/env.js';
import { conflict } from '../../core/http.js';
import { PrismaService } from '../../core/prisma.service.js';
import { SettingsStore } from '../../core/settings.store.js';
import { StorageService } from '../../core/storage.service.js';

const DAY = 86_400_000;

/** Encrypted pg_dump archives in object storage. Restoring is deliberately not possible from the browser. */
@Injectable()
export class BackupService {
  constructor(private readonly db: PrismaService, private readonly storage: StorageService, private readonly crypto: CryptoService, private readonly settings: SettingsStore, private readonly activity: ActivityService) {}
  list() { return this.db.backupRun.findMany({ orderBy: { startedAt: 'desc' }, take: 60 }); }

  /** The schedule is checked hourly, so a worker that was down catches up. */
  async runIfDue(now = new Date()) {
    const s = await this.settings.get('backup');
    if (!s.enabled || now.getUTCHours() < s.hourUtc) return false;
    const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    if (await this.db.backupRun.count({ where: { trigger: 'schedule', startedAt: { gte: since }, status: { not: 'FAILED' } } })) return false;
    await this.run('schedule');
    await this.prune(s.keepDays);
    return true;
  }
  async run(trigger: string) {
    const b = await this.db.backupRun.create({ data: { trigger } });
    const dir = await mkdtemp(join(tmpdir(), 'ap-backup-'));
    try {
      const file = join(dir, 'db.dump');
      const url = new URL(env.DATABASE_URL);
      const password = decodeURIComponent(url.password);
      url.password = ''; url.search = '';
      await new Promise<void>((ok, fail) => {
        // The password goes through the environment, so it never shows in the process list.
        const p = spawn('pg_dump', ['--format=custom', '--no-owner', `--file=${file}`, url.toString()], { env: { PATH: process.env.PATH, PGPASSWORD: password }, stdio: ['ignore', 'ignore', 'pipe'] });
        let err = '';
        p.stderr.on('data', (d: Buffer) => { err += d.toString(); });
        p.on('error', fail);
        p.on('close', (code) => (code === 0 ? ok() : fail(new Error(err.slice(0, 500) || `pg_dump exited with ${code}`))));
      });
      const data = this.crypto.encryptBuffer(await readFile(file));
      const storageKey = `backups/${b.startedAt.toISOString().replace(/[:.]/g, '-')}.dump.enc`;
      await this.storage.put(storageKey, data, 'application/octet-stream');
      return await this.db.backupRun.update({ where: { id: b.id }, data: { status: 'SUCCEEDED', storageKey, size: data.length, sha256: sha256(data), finishedAt: new Date() } });
    } catch (e) {
      await this.db.backupRun.update({ where: { id: b.id }, data: { status: 'FAILED', error: (e instanceof Error ? e.message : String(e)).slice(0, 1000), finishedAt: new Date() } });
      throw e;
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
  /** The most recent good backup is always kept, however old. */
  private async prune(keepDays: number) {
    const [, ...older] = await this.db.backupRun.findMany({ where: { status: 'SUCCEEDED', storageKey: { not: null } }, orderBy: { startedAt: 'desc' } });
    for (const b of older.filter((x) => x.startedAt.getTime() < Date.now() - keepDays * DAY)) {
      await this.storage.remove(b.storageKey!);
      await this.db.backupRun.update({ where: { id: b.id }, data: { storageKey: null } });
    }
  }
  async download(u: AuthUser, id: string) {
    const b = await this.db.backupRun.findUnique({ where: { id } });
    if (!b?.storageKey) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This backup is no longer stored.' });
    const data = await this.storage.get(b.storageKey);
    if (sha256(data) !== b.sha256) throw conflict('The stored backup does not match its recorded fingerprint.', 'INTEGRITY');
    await this.activity.log(u, { module: 'admin', action: 'backup.download', entityType: 'BackupRun', entityId: id, summary: 'Downloaded a database backup' });
    return new StreamableFile(data, { type: 'application/octet-stream', disposition: `attachment; filename="${b.storageKey.split('/').at(-1)}"` });
  }
}
