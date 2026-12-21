import { describe, expect, it } from 'vitest';
import { ageingBucket, computeTax, computeTotals, dueDateFor, isBalanced, journalSchema, amount, passwordSchema, ruleSetSchema, taskUpdateSchema, SEED_TAX_RULES, taxRuleSchemas } from './index.js';

const rule = (t: string, v: number) => SEED_TAX_RULES.find((r) => r.taxType === t && r.version === v)!.config;
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';

describe('invoice totals', () => {
  it('applies discount before tax and rounds each line', () => {
    const t = computeTotals([{ quantity: 3, unitPrice: '33.33', discountPct: 10, taxRate: 7.5 }, { quantity: 1, unitPrice: 100, taxRate: 7.5 }]);
    expect(t.subtotal.toFixed(2)).toBe('199.99');
    expect(t.discountTotal.toFixed(2)).toBe('10.00');
    expect(t.taxTotal.toFixed(2)).toBe('14.25'); // 6.75 (6.74925) + 7.50
    expect(t.total.toFixed(2)).toBe('204.24');
  });
  it('avoids floating point drift', () => expect(computeTotals([{ quantity: 1, unitPrice: 0.1 }, { quantity: 1, unitPrice: 0.2 }]).total.toFixed(2)).toBe('0.30'));
});

describe('double entry', () => {
  it('balances exactly', () => {
    expect(isBalanced([{ debit: '0.1', credit: 0 }, { debit: '0.2', credit: 0 }, { debit: 0, credit: '0.3' }]).balanced).toBe(true);
    expect(isBalanced([{ debit: 100, credit: 0 }, { debit: 0, credit: 99.99 }]).balanced).toBe(false);
    expect(isBalanced([]).balanced).toBe(false);
  });
  const j = (d: number, c: number) => journalSchema.safeParse({ date: '2026-01-31', description: 'x', lines: [{ accountId: A, debit: d }, { accountId: B, credit: c }] });
  it('rejects unbalanced journals', () => { expect(j(100, 100).success).toBe(true); expect(j(100, 100.01).success).toBe(false); });
  it('rejects a line with both sides', () => expect(journalSchema.safeParse({ date: '2026-01-31', description: 'x', lines: [{ accountId: A, debit: 5, credit: 5 }, { accountId: B, debit: 5, credit: 5 }] }).success).toBe(false));
});

describe('amounts', () => {
  it('accepts large and small 2-decimal values only', () => {
    for (const ok of [0.01, 1234.56, 999_999_999.99, '1,250.50', 70_000_000_000.35]) expect(amount.safeParse(ok).success, String(ok)).toBe(true);
    for (const bad of [0.001, 1234.567, -1, '', 'abc']) expect(amount.safeParse(bad).success, String(bad)).toBe(false);
  });
});

describe('tax engine', () => {
  it('every seeded rule matches its schema', () => SEED_TAX_RULES.forEach((r) => expect(taxRuleSchemas[r.taxType].safeParse(r.config).success).toBe(true)));
  it('personal tax, 2026 rules', () => {
    // 10m gross, 800k pension, 2m rent → relief 400k → taxable 8.8m: 0 + 2.2m@15% + 5.8m@18%
    expect(computeTax('PIT', rule('PIT', 2), { grossIncome: 10_000_000, pension: 800_000, annualRent: 2_000_000 }).taxDue).toBe('1374000.00');
    expect(computeTax('PIT', rule('PIT', 2), { grossIncome: 800_000 }).taxDue).toBe('0.00');
  });
  it('personal tax, earlier rules', () => {
    // 5m gross: relief 200k + 1m → taxable 3.8m → 21k+33k+75k+95k+336k+144k
    expect(computeTax('PIT', rule('PIT', 1), { grossIncome: 5_000_000 }).taxDue).toBe('704000.00');
  });
  it('company tax by size and sector', () => {
    const base = { turnover: 80_000_000, fixedAssets: 10_000_000, assessableProfit: 10_000_000, capitalAllowances: 2_000_000 };
    expect(computeTax('CIT', rule('CIT', 2), base).taxDue).toBe('0.00');
    expect(computeTax('CIT', rule('CIT', 2), { ...base, professionalServices: true }).taxDue).toBe('2800000.00');
    expect(computeTax('CIT', rule('CIT', 2), { ...base, turnover: 200_000_000, taxCredits: 5_000_000 }).taxDue).toBe('0.00');
  });
  it('VAT nets input tax and reports credits', () => {
    expect(computeTax('VAT', { rate: 7.5 }, { taxableSupplies: 1_000_000, inputVat: 25_000 }).taxDue).toBe('50000.00');
    expect(computeTax('VAT', { rate: 7.5 }, { taxableSupplies: 100_000, inputVat: 25_000 }).notes[0]).toContain('17500.00');
  });
  it('withholding by category', () => {
    expect(computeTax('WHT', rule('WHT', 1), { items: [{ category: 'professional', amount: 1_000_000 }, { category: 'rent', amount: 500_000 }] }).taxDue).toBe('100000.00');
    expect(() => computeTax('WHT', rule('WHT', 1), { items: [{ category: 'nope', amount: 1 }] })).toThrow();
  });
  it('rejects malformed rule sets', () => expect(ruleSetSchema.safeParse({ taxType: 'PIT', name: 'x', effectiveFrom: '2027-01-01', source: 'x', config: { bands: [{ upTo: 100, rate: 5 }] } }).success).toBe(false));
});

it('due dates clamp to month end', () => {
  expect(dueDateFor(new Date('2026-01-31'), 1, 31).toISOString().slice(0, 10)).toBe('2026-02-28');
  expect(dueDateFor(new Date('2025-12-31'), 6, 31).toISOString().slice(0, 10)).toBe('2026-06-30');
});
it('ages by days overdue', () => {
  const on = new Date('2026-06-30');
  expect(['2026-07-01', '2026-06-30', '2026-06-29', '2026-05-30', '2026-04-01', '2026-01-01'].map((d) => ageingBucket(new Date(d), on))).toEqual(['current', 'current', '1-30', '31-60', '61-90', '90+']);
});
it('partial task updates do not reset other fields', () => expect(taskUpdateSchema.parse({ status: 'DONE' })).toEqual({ status: 'DONE' }));
it('password policy', () => { expect(passwordSchema.safeParse('short1A').success).toBe(false); expect(passwordSchema.safeParse('LongEnough123').success).toBe(true); });
