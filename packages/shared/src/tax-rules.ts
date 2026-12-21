import type { TaxTypeKey } from './tax.js';

/**
 * Starting rule sets. They are seeded as unverified: a tax lead must check each
 * against the current law before the firm relies on it.
 */
export interface SeedRule { taxType: TaxTypeKey; version: number; name: string; effectiveFrom: string; effectiveTo: string | null; source: string; config: unknown }

const pita = { bands: [{ upTo: 300_000, rate: 7 }, { upTo: 600_000, rate: 11 }, { upTo: 1_100_000, rate: 15 }, { upTo: 1_600_000, rate: 19 }, { upTo: 3_200_000, rate: 21 }, { upTo: null, rate: 24 }], consolidatedRelief: { fixed: 200_000, minPct: 1, plusPct: 20 }, rentRelief: { pct: 0, cap: 0 } };
const nta = { bands: [{ upTo: 800_000, rate: 0 }, { upTo: 3_000_000, rate: 15 }, { upTo: 12_000_000, rate: 18 }, { upTo: 25_000_000, rate: 21 }, { upTo: 50_000_000, rate: 23 }, { upTo: null, rate: 25 }], consolidatedRelief: { fixed: 0, minPct: 0, plusPct: 0 }, rentRelief: { pct: 20, cap: 500_000 } };
const oldSrc = 'Pre-2026 law (PITA / CITA as amended). Confirm before use.';
const newSrc = 'Nigeria Tax Act 2025, effective 1 January 2026. Confirm before use.';

export const SEED_TAX_RULES: SeedRule[] = [
  ...(['PIT', 'PAYE'] as const).flatMap((taxType): SeedRule[] => [
    { taxType, version: 1, name: 'Personal income tax (pre-2026)', effectiveFrom: '2020-01-01', effectiveTo: '2025-12-31', source: oldSrc, config: pita },
    { taxType, version: 2, name: 'Personal income tax (2026 onwards)', effectiveFrom: '2026-01-01', effectiveTo: null, source: newSrc, config: nta },
  ]),
  { taxType: 'CIT', version: 1, name: 'Companies income tax (pre-2026)', effectiveFrom: '2020-01-01', effectiveTo: '2025-12-31', source: oldSrc, config: { levyName: 'Tertiary education tax', tiers: [
    { name: 'Small company', maxTurnover: 25_000_000, maxFixedAssets: null, excludesProfessionalServices: false, rate: 0, levyRate: 0 },
    { name: 'Medium company', maxTurnover: 100_000_000, maxFixedAssets: null, excludesProfessionalServices: false, rate: 20, levyRate: 3 },
    { name: 'Large company', maxTurnover: null, maxFixedAssets: null, excludesProfessionalServices: false, rate: 30, levyRate: 3 }] } },
  { taxType: 'CIT', version: 2, name: 'Companies income tax (2026 onwards)', effectiveFrom: '2026-01-01', effectiveTo: null, source: newSrc, config: { levyName: 'Development levy', tiers: [
    { name: 'Small company', maxTurnover: 100_000_000, maxFixedAssets: 250_000_000, excludesProfessionalServices: true, rate: 0, levyRate: 0 },
    { name: 'Other company', maxTurnover: null, maxFixedAssets: null, excludesProfessionalServices: false, rate: 30, levyRate: 4 }] } },
  { taxType: 'VAT', version: 1, name: 'Value added tax', effectiveFrom: '2020-02-01', effectiveTo: null, source: 'VAT at 7.5%. Confirm before use.', config: { rate: 7.5 } },
  { taxType: 'WHT', version: 1, name: 'Withholding tax (companies)', effectiveFrom: '2025-01-01', effectiveTo: null, source: 'Deduction of Tax at Source (Withholding) Regulations 2024. Resident companies with a TIN. Confirm before use.', config: { categories: [
    { key: 'professional', name: 'Professional, management and technical fees', rate: 5 }, { key: 'goods', name: 'Supply of goods', rate: 2 }, { key: 'construction', name: 'Construction', rate: 2 },
    { key: 'services', name: 'Other services', rate: 2 }, { key: 'rent', name: 'Rent and hire', rate: 10 }, { key: 'dividend', name: 'Dividends and interest', rate: 10 }, { key: 'director', name: 'Directors’ fees', rate: 15 }] } },
];

export const SEED_OBLIGATIONS = [
  { taxType: 'VAT', name: 'Monthly VAT return', frequency: 'MONTHLY', dueMonths: 1, dueDay: 21 },
  { taxType: 'PAYE', name: 'Monthly PAYE remittance', frequency: 'MONTHLY', dueMonths: 1, dueDay: 10 },
  { taxType: 'WHT', name: 'Monthly withholding tax remittance', frequency: 'MONTHLY', dueMonths: 1, dueDay: 21 },
  { taxType: 'CIT', name: 'Annual companies income tax return', frequency: 'ANNUALLY', dueMonths: 6, dueDay: 31 },
  { taxType: 'PIT', name: 'Annual personal income tax return', frequency: 'ANNUALLY', dueMonths: 3, dueDay: 31 },
] as const;
