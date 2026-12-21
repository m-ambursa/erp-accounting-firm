import { SEED_TAX_RULES } from '@ap/shared';
import { PERMISSION_KEYS, ROLES } from '@ap/types';
import { describe, expect, it } from 'vitest';
import { CHART } from '../seed/base.js';
import { ACC } from '../core/ledger-accounts.js';
import { lateStage, stage } from './automation/automation.service.js';
import { workingDays } from './employees/employees.service.js';
import { advance, settle } from './invoices/invoices.service.js';
import { computePay } from './payroll/payroll.module.js';
import { compliance } from './tax/tax.service.js';

const day = (s: string) => new Date(`${s}T00:00:00Z`);

describe('reminder stages', () => {
  it('picks the tightest stage reached, so a missed run still sends', () => {
    expect([20, 14, 10, 7, 3, 1, 0, -1].map((n) => stage(n, [14, 7, 1]))).toEqual([undefined, 14, 14, 7, 7, 1, 1, undefined]);
    expect([0, 1, 13, 14, 60].map((n) => lateStage(n, [1, 14, 30]))).toEqual([undefined, 1, 1, 14, 30]);
  });
});
describe('invoices', () => {
  it('settles status from what was paid and credited', () => {
    const s = (p: number, c: number) => { const r = settle({ total: 100 as never }, p, c); return [r.status, Number(r.balance)]; };
    expect([s(0, 0), s(40, 0), s(0, 10), s(90, 10)]).toEqual([['ISSUED', 100], ['PARTIALLY_PAID', 60], [expect.any(String), 90], ['PAID', 0]]);
  });
  it('moves a schedule on by its frequency across year ends', () => {
    expect(advance(day('2026-11-28'), 'QUARTERLY')).toEqual(day('2027-02-28')); expect(advance(day('2026-12-05'), 'MONTHLY')).toEqual(day('2027-01-05'));
  });
});
describe('people', () => {
  it('counts working days without weekends', () => { expect(workingDays(day('2026-12-18'), day('2026-12-21'))).toBe(2); expect(workingDays(day('2026-12-19'), day('2026-12-20'))).toBe(0); });
  it('works out monthly pay', () => {
    const rules = SEED_TAX_RULES.find((r) => r.taxType === 'PAYE' && r.version === 2)!.config;
    const p = computePay({ basicSalary: 400_000, allowances: 100_000, annualRent: 0 }, rules, { pensionEmployeePct: 8, pensionEmployerPct: 10 });
    // 6,000,000 a year less 480,000 pension on gross pay: 0% to 800k, 15% to 3m, 18% on the rest.
    expect(Number(p.pensionEmployee)).toBe(40_000); expect(Number(p.paye)).toBeCloseTo((2_200_000 * 0.15 + 2_520_000 * 0.18) / 12, 2);
    expect(Number(p.net)).toBeCloseTo(500_000 - 40_000 - Number(p.paye), 2);
  });
});
describe('tax compliance', () => {
  const r = (status: string, dueDate: string, taxDue = 100, amountPaid = 0) => compliance({ status, dueDate: day(dueDate), taxDue, amountPaid } as never, day('2026-06-15'));
  it('separates late returns from filed ones with tax still owed', () => { expect(r('NOT_STARTED', '2026-06-01')).toBe('OVERDUE'); expect(r('FILED', '2026-06-01', 100, 100)).not.toBe('OVERDUE'); expect(r('FILED', '2026-06-01', 100, 0)).not.toBe(r('FILED', '2026-06-01', 100, 100)); });
});
describe('seeded reference data', () => {
  it('the twelve roles use known permissions', () => { expect(ROLES).toHaveLength(12); for (const x of ROLES) for (const p of x.permissions) expect(PERMISSION_KEYS).toContain(p); });
  it('administrators get no financial, payroll or HR access by default', () => {
    const admin = ROLES.find((x) => x.key === 'super_admin')!.permissions;
    expect(admin.filter((p) => /^(accounting|invoices|payments|payables|payroll|hr|tax|audit)\.|financial/.test(p))).toEqual([]);
  });
  it('every account the ledger posts to exists and is not a heading', () => { const parents = new Set(CHART.map((c) => c[4])); for (const code of Object.values(ACC)) { expect(CHART.some((c) => c[0] === code)).toBe(true); expect(parents.has(code)).toBe(false); } });
});
