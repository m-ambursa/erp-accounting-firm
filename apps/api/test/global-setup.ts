import { execFileSync } from 'node:child_process';
import pg from 'pg';

export const ADMIN_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://ap:ap@localhost:5432/ap_test';
export const TEMPLATE = 'ap_test_template';
export const urlFor = (name: string) => { const u = new URL(ADMIN_URL); u.pathname = `/${name}`; return u.toString(); };

async function admin(sql: string[]) {
  const c = new pg.Client(ADMIN_URL);
  await c.connect();
  try { for (const s of sql) await c.query(s); } finally { await c.end(); }
}
/** Migrates one template; every test file then gets its own copy, so files run in parallel. */
export default async function setup() {
  await admin([`DROP DATABASE IF EXISTS ${TEMPLATE} WITH (FORCE)`, `CREATE DATABASE ${TEMPLATE}`]);
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: urlFor(TEMPLATE) }, stdio: 'pipe' });
  return () => admin([`DROP DATABASE IF EXISTS ${TEMPLATE} WITH (FORCE)`]);
}
