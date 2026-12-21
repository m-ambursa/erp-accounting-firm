/**
 * Restores an encrypted backup into a database.
 *   node dist/restore.js --from backups/2026-….dump.enc --to postgresql://…/new_database
 * --from is a storage key, or a path to a file downloaded from Settings → Backups.
 * The target must be empty unless --overwrite is given.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { CryptoService } from './core/crypto.service.js';
import { StorageService } from './core/storage.service.js';

export async function restore(o: { from: string; to: string; overwrite?: boolean }) {
  const c = new pg.Client(o.to);
  await c.connect();
  const { rows } = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'`);
  await c.end();
  if (rows[0]!.n && !o.overwrite) throw new Error(`The target database already has ${rows[0]!.n} tables. Use an empty database, or pass --overwrite to replace everything in it.`);
  const dump = new CryptoService().decryptBuffer(existsSync(o.from) ? await readFile(o.from) : await new StorageService().get(o.from));
  const dir = await mkdtemp(join(tmpdir(), 'ap-restore-'));
  try {
    const file = join(dir, 'db.dump');
    await writeFile(file, dump, { mode: 0o600 });
    const url = new URL(o.to);
    const password = decodeURIComponent(url.password);
    url.password = ''; url.search = '';
    await new Promise<void>((ok, fail) => {
      const p = spawn('pg_restore', ['--no-owner', '--exit-on-error', '--single-transaction', ...(o.overwrite ? ['--clean', '--if-exists'] : []), `--dbname=${url.toString()}`, file], { env: { PATH: process.env.PATH, PGPASSWORD: password }, stdio: ['ignore', 'inherit', 'pipe'] });
      let err = '';
      p.stderr.on('data', (d: Buffer) => { err += d.toString(); });
      p.on('error', fail);
      p.on('close', (code) => (code === 0 ? ok() : fail(new Error(err || `pg_restore exited with ${code}`))));
    });
  } finally { await rm(dir, { recursive: true, force: true }); }
}

if (process.argv[1]?.endsWith('restore.js')) {
  const { values: v } = parseArgs({ options: { from: { type: 'string' }, to: { type: 'string' }, overwrite: { type: 'boolean' } } });
  if (!v.from || !v.to) { console.error('Usage: node dist/restore.js --from <storage key or file> --to <postgres url> [--overwrite]'); process.exit(2); }
  try { await restore({ from: v.from, to: v.to, overwrite: v.overwrite }); console.log('Restored. Point DATABASE_URL at this database and start the services.'); } catch (e) { console.error(e instanceof Error ? e.message : e); process.exit(1); }
}
