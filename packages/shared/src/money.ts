import { Decimal } from 'decimal.js';

export type Amount = Decimal.Value | { toString(): string };
export const D = (v: Amount) => new Decimal(typeof v === 'object' ? v.toString() : v);
/** Half-up to 2 places: the rounding used on invoices and in the ledger. */
export const round2 = (v: Amount) => D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
export const sum = (vs: Amount[]) => vs.reduce<Decimal>((a, v) => a.plus(D(v)), new Decimal(0));

export interface LineInput { quantity: Amount; unitPrice: Amount; discountPct?: Amount; taxRate?: Amount }

export function computeLine(l: LineInput) {
  const gross = round2(D(l.quantity).times(D(l.unitPrice)));
  const discount = round2(gross.times(D(l.discountPct ?? 0)).div(100));
  const net = gross.minus(discount);
  return { gross, discount, net, tax: round2(net.times(D(l.taxRate ?? 0)).div(100)) };
}

/** Tax is rounded per line, so the lines shown always add up to the totals. */
export function computeTotals(lines: LineInput[]) {
  const rows = lines.map(computeLine);
  const subtotal = sum(rows.map((r) => r.gross));
  const discountTotal = sum(rows.map((r) => r.discount));
  const taxTotal = sum(rows.map((r) => r.tax));
  return { rows, subtotal, discountTotal, taxTotal, total: subtotal.minus(discountTotal).plus(taxTotal) };
}

export function isBalanced(lines: { debit: Amount; credit: Amount }[]) {
  const debit = sum(lines.map((l) => l.debit));
  const credit = sum(lines.map((l) => l.credit));
  return { debit, credit, difference: debit.minus(credit), balanced: debit.equals(credit) && debit.gt(0) };
}

export const AGEING_BUCKETS = ['current', '1-30', '31-60', '61-90', '90+'] as const;
export type AgeingBucket = (typeof AGEING_BUCKETS)[number];
export function ageingBucket(dueDate: Date, asOf: Date): AgeingBucket {
  const days = Math.floor((asOf.getTime() - dueDate.getTime()) / 86_400_000);
  return days <= 0 ? 'current' : days <= 30 ? '1-30' : days <= 60 ? '31-60' : days <= 90 ? '61-90' : '90+';
}
