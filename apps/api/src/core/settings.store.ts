import { Injectable } from '@nestjs/common';
import { settingSchemas, type SettingKey, type Settings } from '@ap/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from './prisma.service.js';

export const SETTING_DEFAULTS: Settings = {
  firm: { name: 'AM Ambursa & Co', legalName: 'AM Ambursa & Co', address: '', email: '', phone: '', website: '', registrationNumber: '', tin: '' },
  brand: { logoDataUrl: null },
  currency: { code: 'NGN', symbol: '₦' },
  invoicing: { prefix: 'INV', defaultTaxRate: 7.5, paymentInstructions: '', footer: '' },
  accounting: { requireSeparatePoster: true, expensePartnerThreshold: 500_000 },
  payroll: { pensionEmployeePct: 8, pensionEmployerPct: 10 },
  security: { sessionDays: 7, maxFailedLogins: 5, lockoutMinutes: 15, requireTwoFactor: true },
  backup: { enabled: true, hourUtc: 1, keepDays: 30 },
};

@Injectable()
export class SettingsStore {
  constructor(private readonly db: PrismaService) {}
  async get<K extends SettingKey>(key: K): Promise<Settings[K]> {
    const row = await this.db.systemSetting.findUnique({ where: { key } });
    return { ...SETTING_DEFAULTS[key], ...((row?.value ?? {}) as object) };
  }
  async all(): Promise<Settings> {
    const rows = await this.db.systemSetting.findMany();
    return Object.fromEntries((Object.keys(settingSchemas) as SettingKey[]).map((k) => [k, { ...SETTING_DEFAULTS[k], ...((rows.find((r) => r.key === k)?.value ?? {}) as object) }])) as Settings;
  }
  async set(key: SettingKey, value: unknown, userId: string, tx: Tx = this.db) {
    await tx.systemSetting.upsert({ where: { key }, create: { key, value: value as Prisma.InputJsonValue, updatedBy: userId }, update: { value: value as Prisma.InputJsonValue, updatedBy: userId } });
  }
}
