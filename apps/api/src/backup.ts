/** Makes a database backup now, as the "Back up now" button does: node dist/backup.js */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { BackupService } from './modules/automation/backup.service.js';

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
try { const b = await app.get(BackupService).run('command'); console.log(b.storageKey); } catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; } finally { await app.close(); }
