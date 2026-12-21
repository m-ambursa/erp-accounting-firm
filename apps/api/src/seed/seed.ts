import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { env } from '../core/env.js';
import { PrismaService } from '../core/prisma.service.js';
import { seedBase } from './base.js';
import { DEMO_PASSWORD, seedDemo } from './demo.js';

/**
 *   seed          reference data and the first administrator (ADMIN_EMAIL, ADMIN_PASSWORD)
 *   seed --demo   the same, plus a fictional firm with a year of activity
 */
const demo = process.argv.includes('--demo');
if (demo && env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_DATA !== 'true') {
  console.error('Refusing to load demo data in production. Set ALLOW_DEMO_DATA=true if this really is a demo server.');
  process.exit(1);
}
const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
try {
  const db = app.get(PrismaService);
  if (demo && (await db.client.count())) { console.log('This database already has clients, so demo data was not loaded.'); }
  else {
    const created = await seedBase(db, { email: process.env.ADMIN_EMAIL ?? 'admin@example.com', password: process.env.ADMIN_PASSWORD || undefined });
    if (created) console.log(`First administrator: ${created.email}\n${process.env.ADMIN_PASSWORD ? 'Password: the one in ADMIN_PASSWORD' : `Temporary password: ${created.password}`}\nYou will be asked to change it when you sign in.`);
    if (demo) { await seedDemo(app); console.log(`Demo data loaded. Every demo account uses the password ${DEMO_PASSWORD}`); }
    else console.log('Reference data is up to date.');
  }
} finally { await app.close(); }
