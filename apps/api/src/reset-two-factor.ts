/** For when the only administrator has lost their phone and recovery codes: node dist/reset-two-factor.js <email> */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { PrismaService } from './core/prisma.service.js';
import { TwoFactorService } from './modules/auth/two-factor.service.js';

const email = process.argv[2]?.trim().toLowerCase();
if (!email) { console.error('Usage: node dist/reset-two-factor.js <email>'); process.exit(2); }
const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
try {
  const user = await app.get(PrismaService).user.findUnique({ where: { email }, select: { id: true, email: true } });
  if (!user) throw new Error(`No user has the email ${email}.`);
  await app.get(TwoFactorService).reset(user, null);
  console.log(`Two-factor sign-in was reset for ${email}. They can sign in with their password and set it up again.`);
} catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; } finally { await app.close(); }
