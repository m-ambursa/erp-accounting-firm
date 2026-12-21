import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll } from 'vitest';
import { ADMIN_URL, TEMPLATE, urlFor } from './global-setup.js';

const name = `ap_test_${randomBytes(6).toString('hex')}`;
const storage = join(tmpdir(), name);
const run = async (sql: string) => { const c = new pg.Client(ADMIN_URL); await c.connect(); try { await c.query(sql); } finally { await c.end(); } };
// Copying a template needs it to be idle, so parallel files retry.
for (let i = 0; ; i++) { try { await run(`CREATE DATABASE ${name} TEMPLATE ${TEMPLATE}`); break; } catch (e) { if (i > 100) throw e; await new Promise((r) => setTimeout(r, 100)); } }

Object.assign(process.env, {
  NODE_ENV: 'test', DATABASE_URL: urlFor(name), JWT_SECRET: randomBytes(32).toString('hex'), ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: storage, REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/5', WEB_URL: 'http://localhost:3000',
});
afterAll(async () => { await run(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await rm(storage, { recursive: true, force: true }); });
