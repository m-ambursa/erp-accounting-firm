import { z } from 'zod';
import { Decimal } from 'decimal.js';
import { D, round2 } from './money.js';

/**
 * Tax arithmetic. Rates, bands and thresholds never appear here: they come from
 * a versioned rule set, whose shape for each tax type is defined below.
 */
const rate = z.number().min(0).max(100);
const naira = z.number().min(0);
export const bandSchema = z.object({ upTo: naira.nullable(), rate });
const bands = z.array(bandSchema).min(1).refine(
  (b) => b.every((x, i) => (i === b.length - 1 ? x.upTo === null : x.upTo !== null && x.upTo > (b[i - 1]?.upTo ?? 0))),
  'Bands must rise, and only the last may be open-ended',
);

const personalRules = z.object({
  bands,
  /** Consolidated relief: the higher of a fixed sum or a % of gross, plus a further % of gross. Zero when abolished. */
  consolidatedRelief: z.object({ fixed: naira, minPct: rate, plusPct: rate }),
  rentRelief: z.object({ pct: rate, cap: naira }),
});

export const taxRuleSchemas = {
  PIT: personalRules,
  PAYE: personalRules,
  CIT: z.object({
    /** First tier whose limits the company meets applies; the last has none. */
    tiers: z.array(z.object({
      name: z.string(), maxTurnover: naira.nullable(), maxFixedAssets: naira.nullable(),
      excludesProfessionalServices: z.boolean(), rate, levyRate: rate,
    })).min(1),
    levyName: z.string(),
  }),
  VAT: z.object({ rate }),
  WHT: z.object({ categories: z.array(z.object({ key: z.string(), name: z.string(), rate })).min(1) }),
} as const;
export type TaxTypeKey = keyof typeof taxRuleSchemas;

/** Figures may arrive as typed, with thousands separators. */
const money = z.preprocess((v) => (typeof v === 'string' ? (v.trim() === '' ? undefined : Number(v.replace(/,/g, ''))) : v), z.number('Enter an amount').min(0, 'Cannot be negative').max(1e15));
export const taxInputSchemas = {
  PIT: z.object({ grossIncome: money, pension: money.default(0), otherReliefs: money.default(0), annualRent: money.default(0), taxCredits: money.default(0) }),
  PAYE: z.object({ grossIncome: money, pension: money.default(0), otherReliefs: money.default(0), annualRent: money.default(0), taxCredits: money.default(0) }),
  CIT: z.object({ turnover: money, fixedAssets: money.default(0), assessableProfit: money, capitalAllowances: money.default(0), lossesBroughtForward: money.default(0), professionalServices: z.coerce.boolean().default(false), taxCredits: money.default(0) }),
  VAT: z.object({ taxableSupplies: money, exemptSupplies: money.default(0), inputVat: money.default(0) }),
  WHT: z.object({ items: z.array(z.object({ category: z.string(), amount: money })).min(1) }),
} as const;

export interface TaxLine { label: string; amount: string }
export interface TaxResult { lines: TaxLine[]; taxDue: string; notes: string[] }

export function progressiveTax(income: Decimal, table: z.infer<typeof bandSchema>[]) {
  let lower = new Decimal(0);
  let tax = new Decimal(0);
  const parts: { rate: number; amount: Decimal; tax: Decimal }[] = [];
  for (const b of table) {
    const top = b.upTo === null ? income : Decimal.min(income, b.upTo);
    const slice = Decimal.max(0, top.minus(lower));
    if (slice.gt(0)) {
      const t = round2(slice.times(b.rate).div(100));
      parts.push({ rate: b.rate, amount: slice, tax: t });
      tax = tax.plus(t);
    }
    if (b.upTo !== null) lower = D(b.upTo);
  }
  return { tax, parts };
}

const line = (label: string, v: Decimal): TaxLine => ({ label, amount: round2(v).toFixed(2) });
const floor0 = (v: Decimal) => Decimal.max(0, v);

export function computeTax(type: TaxTypeKey, rawRules: unknown, rawInputs: unknown): TaxResult {
  switch (type) {
    case 'PIT':
    case 'PAYE': {
      const r = personalRules.parse(rawRules);
      const i = taxInputSchemas[type].parse(rawInputs);
      const gross = D(i.grossIncome);
      const cr = r.consolidatedRelief;
      const consolidated = Decimal.max(cr.fixed, gross.times(cr.minPct).div(100)).plus(gross.times(cr.plusPct).div(100));
      const rent = Decimal.min(r.rentRelief.cap, D(i.annualRent).times(r.rentRelief.pct).div(100));
      const taxable = round2(floor0(gross.minus(i.pension).minus(i.otherReliefs).minus(consolidated).minus(rent)));
      const { tax, parts } = progressiveTax(taxable, r.bands);
      const due = floor0(tax.minus(i.taxCredits));
      return {
        lines: [
          line('Gross income', gross), line('Less: pension contributions', D(i.pension).neg()), line('Less: other reliefs', D(i.otherReliefs).neg()),
          line('Less: consolidated relief', consolidated.neg()), line('Less: rent relief', rent.neg()), line('Taxable income', taxable),
          ...parts.map((p) => line(`${p.amount.toNumber().toLocaleString('en-NG')} at ${p.rate}%`, p.tax)),
          line('Less: credits', D(i.taxCredits).neg()), line('Tax due', due),
        ],
        taxDue: due.toFixed(2), notes: [],
      };
    }
    case 'CIT': {
      const r = taxRuleSchemas.CIT.parse(rawRules);
      const i = taxInputSchemas.CIT.parse(rawInputs);
      const tier = r.tiers.find((t) =>
        (t.maxTurnover === null || i.turnover <= t.maxTurnover) && (t.maxFixedAssets === null || i.fixedAssets <= t.maxFixedAssets) &&
        !(t.excludesProfessionalServices && i.professionalServices)) ?? r.tiers[r.tiers.length - 1]!;
      const assessable = D(i.assessableProfit);
      const total = round2(floor0(assessable.minus(i.lossesBroughtForward).minus(i.capitalAllowances)));
      const tax = round2(total.times(tier.rate).div(100));
      const levy = round2(assessable.times(tier.levyRate).div(100));
      const due = floor0(tax.plus(levy).minus(i.taxCredits));
      return {
        lines: [
          line('Assessable profit', assessable), line('Less: losses brought forward', D(i.lossesBroughtForward).neg()), line('Less: capital allowances', D(i.capitalAllowances).neg()),
          line('Total profit', total), line(`Income tax at ${tier.rate}%`, tax), line(`${r.levyName} at ${tier.levyRate}% of assessable profit`, levy),
          line('Less: withholding tax credits', D(i.taxCredits).neg()), line('Tax due', due),
        ],
        taxDue: due.toFixed(2), notes: [`Classified as: ${tier.name}`],
      };
    }
    case 'VAT': {
      const r = taxRuleSchemas.VAT.parse(rawRules);
      const i = taxInputSchemas.VAT.parse(rawInputs);
      const output = round2(D(i.taxableSupplies).times(r.rate).div(100));
      const net = output.minus(i.inputVat);
      return {
        lines: [line('Taxable supplies', D(i.taxableSupplies)), line('Exempt and zero-rated supplies', D(i.exemptSupplies)), line(`Output VAT at ${r.rate}%`, output), line('Less: input VAT', D(i.inputVat).neg()), line('VAT payable', floor0(net))],
        taxDue: floor0(net).toFixed(2),
        notes: net.lt(0) ? [`Credit of ${net.abs().toFixed(2)} to carry forward`] : [],
      };
    }
    case 'WHT': {
      const r = taxRuleSchemas.WHT.parse(rawRules);
      const i = taxInputSchemas.WHT.parse(rawInputs);
      let due = new Decimal(0);
      const lines = i.items.map((it) => {
        const c = r.categories.find((x) => x.key === it.category);
        if (!c) throw new Error(`Unknown withholding category: ${it.category}`);
        const t = round2(D(it.amount).times(c.rate).div(100));
        due = due.plus(t);
        return line(`${c.name}: ${it.amount.toLocaleString('en-NG')} at ${c.rate}%`, t);
      });
      return { lines: [...lines, line('Tax to remit', due)], taxDue: due.toFixed(2), notes: [] };
    }
  }
}

/** Due date from a calendar rule: day N of the Mth month after the period ends. */
export function dueDateFor(periodEnd: Date, dueMonths: number, dueDay: number) {
  const y = periodEnd.getUTCFullYear();
  const m = periodEnd.getUTCMonth() + dueMonths;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(dueDay, last)));
}
