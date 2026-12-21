import { PERMISSIONS, PERMISSION_KEYS, ROLES } from '@ap/types';
import { SEED_OBLIGATIONS, SEED_TAX_RULES } from '@ap/shared';
import type { AccountType, CashFlowCategory, Prisma } from '../generated/prisma/client.js';
import { day } from '../core/http.js';
import { ACC } from '../core/ledger-accounts.js';
import type { PrismaService } from '../core/prisma.service.js';
import { randomToken } from '../core/crypto.service.js';
import { hashPassword } from '../modules/auth/auth.service.js';
import { AUTOMATIONS } from '../modules/automation/automation.service.js';

type Row = [code: string, name: string, type: AccountType, category: string, parent?: string, cashFlow?: CashFlowCategory];
/** Headings have no parent and take no postings. "Cash and bank" is the category the cash flow statement follows. */
export const CHART: Row[] = [
  ['1000', 'Current assets', 'ASSET', 'Current assets'],
  ['1010', 'Main operating account', 'ASSET', 'Cash and bank', '1000'], ['1020', 'Tax and payroll account', 'ASSET', 'Cash and bank', '1000'], ['1030', 'Petty cash', 'ASSET', 'Cash and bank', '1000'],
  [ACC.RECEIVABLE, 'Trade receivables', 'ASSET', 'Receivables', '1000'], [ACC.WHT_CREDIT, 'Withholding tax credits', 'ASSET', 'Receivables', '1000'], [ACC.INPUT_VAT, 'Input VAT', 'ASSET', 'Receivables', '1000'], ['1300', 'Prepayments', 'ASSET', 'Receivables', '1000'],
  ['1500', 'Non-current assets', 'ASSET', 'Non-current assets'],
  ['1510', 'Furniture and equipment', 'ASSET', 'Non-current assets', '1500', 'INVESTING'], ['1520', 'Computers', 'ASSET', 'Non-current assets', '1500', 'INVESTING'], ['1530', 'Motor vehicles', 'ASSET', 'Non-current assets', '1500', 'INVESTING'],
  ['1590', 'Accumulated depreciation', 'ASSET', 'Non-current assets', '1500'],
  ['2000', 'Current liabilities', 'LIABILITY', 'Current liabilities'],
  [ACC.PAYABLE, 'Trade payables', 'LIABILITY', 'Current liabilities', '2000'], [ACC.OUTPUT_VAT, 'Output VAT', 'LIABILITY', 'Current liabilities', '2000'], [ACC.PAYE, 'PAYE payable', 'LIABILITY', 'Current liabilities', '2000'],
  [ACC.WHT_PAYABLE, 'Withholding tax payable', 'LIABILITY', 'Current liabilities', '2000'], [ACC.PENSION, 'Pension payable', 'LIABILITY', 'Current liabilities', '2000'], [ACC.NET_PAY, 'Salaries payable', 'LIABILITY', 'Current liabilities', '2000'], ['2400', 'Accruals', 'LIABILITY', 'Current liabilities', '2000'],
  ['2500', 'Non-current liabilities', 'LIABILITY', 'Non-current liabilities'], ['2510', 'Bank loans', 'LIABILITY', 'Non-current liabilities', '2500', 'FINANCING'],
  ['3000', 'Equity', 'EQUITY', 'Equity'], ['3100', 'Partners’ capital', 'EQUITY', 'Equity', '3000', 'FINANCING'], [ACC.RETAINED, 'Retained earnings', 'EQUITY', 'Equity', '3000', 'FINANCING'], ['3300', 'Partners’ drawings', 'EQUITY', 'Equity', '3000', 'FINANCING'],
  ['4000', 'Income', 'INCOME', 'Income'], [ACC.FEES, 'Professional fees', 'INCOME', 'Income', '4000'], ['4900', 'Other income', 'INCOME', 'Income', '4000'],
  ['5000', 'Operating expenses', 'EXPENSE', 'Operating expenses'],
  ...([[ACC.SALARIES, 'Salaries', 'Staff costs'], [ACC.PENSION_EXPENSE, 'Employer pension', 'Staff costs'], ['5120', 'Training and professional dues', 'Staff costs'], ['5200', 'Rent', 'Premises'], ['5210', 'Electricity and fuel', 'Premises'], ['5220', 'Repairs and maintenance', 'Premises'],
    ['5300', 'Travel and transport', 'Operations'], ['5310', 'Internet and telephone', 'Operations'], ['5320', 'Software subscriptions', 'Operations'], ['5330', 'Printing and stationery', 'Operations'], ['5340', 'Professional indemnity insurance', 'Operations'],
    ['5400', 'Marketing and business development', 'Operations'], ['5500', 'Bank charges', 'Finance costs'], ['5600', 'Depreciation', 'Depreciation']] as const).map(([c, n, k]): Row => [c, n, 'EXPENSE', k, '5000']),
];
const SYSTEM = new Set<string>(Object.values(ACC));

/** Reference data every installation needs. Safe to run again: it adds what is missing and never undoes the firm's own changes. */
export async function seedBase(db: PrismaService, admin: { email: string; password?: string }) {
  for (const key of PERMISSION_KEYS) await db.permission.upsert({ where: { key }, create: { key, module: key.split('.')[0]!, description: PERMISSIONS[key] }, update: { description: PERMISSIONS[key] } });
  await db.permission.deleteMany({ where: { key: { notIn: PERMISSION_KEYS } } });
  const ids = new Map((await db.permission.findMany()).map((p) => [p.key, p.id]));
  for (const r of ROLES) {
    if (await db.role.count({ where: { key: r.key } })) continue;
    await db.role.create({ data: { key: r.key, name: r.name, description: r.description, isSystem: true, permissions: { create: r.permissions.map((p) => ({ permissionId: ids.get(p)! })) } } });
  }
  const have = new Map((await db.account.findMany({ select: { id: true, code: true } })).map((a) => [a.code, a.id]));
  for (const [code, name, type, category, parent, cashFlow] of CHART) {
    if (have.has(code) || (have.size > CHART.length && !SYSTEM.has(code))) continue;
    const a = await db.account.create({ data: { code, name, type, category, cashFlow: cashFlow ?? 'OPERATING', parentId: parent ? have.get(parent) : null, isSystem: SYSTEM.has(code) } });
    have.set(code, a.id);
  }
  for (const r of SEED_TAX_RULES) {
    await db.taxRuleSet.upsert({ where: { taxType_version: { taxType: r.taxType, version: r.version } }, update: {}, create: { taxType: r.taxType, version: r.version, name: r.name, effectiveFrom: day(r.effectiveFrom), effectiveTo: r.effectiveTo ? day(r.effectiveTo) : null, status: 'ACTIVE', source: r.source, config: r.config as Prisma.InputJsonValue } });
  }
  if (!(await db.taxObligation.count())) await db.taxObligation.createMany({ data: SEED_OBLIGATIONS.map((o) => ({ ...o })) });
  for (const a of AUTOMATIONS) await db.automationRule.upsert({ where: { key: a.key }, update: { name: a.name, description: a.description }, create: { ...a, config: a.config as Prisma.InputJsonValue } });
  if (!(await db.department.count())) for (const name of ['Audit and assurance', 'Tax', 'Accounting and advisory', 'Finance', 'People', 'Administration']) await db.department.create({ data: { name } });

  if (await db.user.count({ where: { roles: { some: { role: { key: 'super_admin' } } } } })) return null;
  const password = admin.password ?? `${randomToken().slice(0, 18)}aA1`;
  const role = await db.role.findUniqueOrThrow({ where: { key: 'super_admin' } });
  await db.user.create({ data: { email: admin.email.toLowerCase(), firstName: 'System', lastName: 'Administrator', passwordHash: await hashPassword(password), mustChangePassword: true, roles: { create: { roleId: role.id } } } });
  return { email: admin.email, password };
}
