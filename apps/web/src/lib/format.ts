import { D } from '@ap/shared';

type Num = string | number | null | undefined;
let symbol = '₦';
export const setCurrency = (s: string) => { symbol = s; };
export const currencySymbol = () => symbol;

const fixed = new Intl.NumberFormat('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat('en-NG', { maximumFractionDigits: 2 });
const sign = (n: number, s: string) => (n < 0 ? `−${s}` : s);
export const money = (v: Num) => { const n = Number(v ?? 0); return sign(n, symbol + fixed.format(Math.abs(n))); };
/** Ledger style: no symbol, blank for zero. */
export const figure = (v: Num, blank = false) => { const n = Number(v ?? 0); return blank && n === 0 ? '' : sign(n, fixed.format(Math.abs(n))); };
export const compact = (v: Num, withSymbol = true) => {
  const n = Number(v ?? 0); const a = Math.abs(n);
  const [d, u] = a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'K'] : [1, ''];
  return sign(n, `${withSymbol ? symbol : ''}${(a / d).toLocaleString('en-NG', { maximumFractionDigits: a / d >= 100 || u === '' ? 0 : 1 })}${u}`);
};
export const num = (v: Num) => whole.format(Number(v ?? 0));
/** Change against a previous figure, or null when there is nothing to compare with. */
export const change = (now: Num, before: Num) => { const b = D(before ?? 0); return b.isZero() ? null : D(now ?? 0).minus(b).div(b.abs()).times(100).toNumber(); };

// Date-only values arrive as midnight UTC, so they are read as UTC. Timestamps show in local time.
const dayFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const shortFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthFmt = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });
const stampFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
export const date = (v: string | null | undefined) => (v ? dayFmt.format(new Date(v)) : '—');
export const shortDate = (v: string) => shortFmt.format(new Date(v));
export const monthName = (ym: string) => monthFmt.format(new Date(`${ym}-01T00:00:00Z`));
export const stamp = (v: string | null | undefined) => (v ? stampFmt.format(new Date(v)) : '—');
export const time = (v: string | null | undefined) => (v ? timeFmt.format(new Date(v)) : '—');
export const isoDay = (v: string | null | undefined) => (v ? v.slice(0, 10) : '');
export const today = () => new Date().toLocaleDateString('en-CA');
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const daysUntil = (v: string) => Math.round((Date.parse(isoDay(v)) - Date.parse(today())) / 86_400_000);
export const dueIn = (v: string) => { const n = daysUntil(v); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n > 0 ? `In ${n} days` : `${-n} ${n === -1 ? 'day' : 'days'} late`; };

const WORDS: Record<string, string> = { TODO: 'To do', CIT: 'Companies income tax', PIT: 'Personal income tax', VAT: 'VAT', WHT: 'Withholding tax', PAYE: 'PAYE' };
export const label = (v: string | null | undefined) => (v ? WORDS[v] ?? v.charAt(0).toUpperCase() + v.slice(1).toLowerCase().replaceAll('_', ' ') : '—');
export const person = (p: { firstName: string; lastName: string } | null | undefined) => (p ? `${p.firstName} ${p.lastName}` : '—');
export const initials = (n: string) => n.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
export const fileSize = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
