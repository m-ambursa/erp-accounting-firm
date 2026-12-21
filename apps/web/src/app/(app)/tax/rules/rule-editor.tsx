'use client';
import type { TaxTypeKey } from '@ap/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useFormContext, useWatch } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { figure } from '@/lib/format';

type Obj = Record<string, unknown>;
interface Col { key: string; label: string; kind: 'number' | 'text' | 'flag'; open?: string }
interface Shape { scalars: { path: string; label: string; text?: boolean }[]; list?: { key: string; title: string; cols: Col[]; blank: Obj } }
const personal: Shape = {
  list: { key: 'bands', title: 'Bands', blank: { upTo: null, rate: 0 }, cols: [{ key: 'upTo', label: 'Income up to', kind: 'number', open: 'No limit' }, { key: 'rate', label: 'Rate %', kind: 'number' }] },
  scalars: [{ path: 'consolidatedRelief.fixed', label: 'Consolidated relief, fixed amount' }, { path: 'consolidatedRelief.minPct', label: 'or % of gross, if higher' }, { path: 'consolidatedRelief.plusPct', label: 'plus % of gross' }, { path: 'rentRelief.pct', label: 'Rent relief, % of rent' }, { path: 'rentRelief.cap', label: 'Rent relief, most allowed' }],
};
const SHAPES: Record<TaxTypeKey, Shape> = {
  PIT: personal, PAYE: personal, VAT: { scalars: [{ path: 'rate', label: 'Rate %' }] },
  CIT: { scalars: [{ path: 'levyName', label: 'Name of the additional levy', text: true }], list: { key: 'tiers', title: 'Company sizes, smallest first', blank: { name: '', maxTurnover: null, maxFixedAssets: null, excludesProfessionalServices: false, rate: 0, levyRate: 0 }, cols: [{ key: 'name', label: 'Name', kind: 'text' }, { key: 'maxTurnover', label: 'Turnover up to', kind: 'number', open: 'No limit' }, { key: 'maxFixedAssets', label: 'Fixed assets up to', kind: 'number', open: 'No limit' }, { key: 'excludesProfessionalServices', label: 'Not for professional services', kind: 'flag' }, { key: 'rate', label: 'Tax %', kind: 'number' }, { key: 'levyRate', label: 'Levy %', kind: 'number' }] } },
  WHT: { scalars: [], list: { key: 'categories', title: 'Kinds of payment', blank: { key: '', name: '', rate: 0 }, cols: [{ key: 'name', label: 'Name', kind: 'text' }, { key: 'key', label: 'Short code', kind: 'text' }, { key: 'rate', label: 'Rate %', kind: 'number' }] } },
};
export const blankRules: Record<TaxTypeKey, Obj> = {
  PIT: { bands: [{ upTo: null, rate: 0 }], consolidatedRelief: { fixed: 0, minPct: 0, plusPct: 0 }, rentRelief: { pct: 0, cap: 0 } }, PAYE: { bands: [{ upTo: null, rate: 0 }], consolidatedRelief: { fixed: 0, minPct: 0, plusPct: 0 }, rentRelief: { pct: 0, cap: 0 } },
  CIT: { levyName: 'Development levy', tiers: [{ name: 'All companies', maxTurnover: null, maxFixedAssets: null, excludesProfessionalServices: false, rate: 0, levyRate: 0 }] }, VAT: { rate: 0 }, WHT: { categories: [{ key: '', name: '', rate: 0 }] },
};
const read = (o: unknown, path: string) => path.split('.').reduce<unknown>((x, k) => (x as Obj | undefined)?.[k], o);
const messages = (e: unknown): string[] => (!e || typeof e !== 'object' ? [] : typeof (e as { message?: unknown }).message === 'string' ? [(e as { message: string }).message] : Object.values(e).flatMap(messages));
const cell = (col: Col, v: unknown) => (col.kind === 'flag' ? (v ? 'Yes' : 'No') : v === null ? col.open ?? '—' : typeof v === 'number' ? (v >= 1000 ? figure(v).replace(/\.00$/, '') : String(v)) : String(v ?? ''));

export function RuleView({ type, config }: { type: TaxTypeKey; config: unknown }) {
  const s = SHAPES[type]; const rows = (s.list ? read(config, s.list.key) : []) as Obj[];
  return (
    <div className="space-y-4 text-sm">
      {s.list && <div className="relative overflow-x-auto"><table className="w-full"><caption className="sr-only">{s.list.title}</caption><thead><tr className="border-b text-left text-xs text-muted-foreground">{s.list.cols.filter((c) => c.key !== 'key').map((c) => <th key={c.key} scope="col" className="py-1.5 pr-4 font-normal">{c.label}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i} className="border-b last:border-0">{s.list!.cols.filter((c) => c.key !== 'key').map((c) => <td key={c.key} className="nums py-1.5 pr-4">{cell(c, r[c.key])}</td>)}</tr>)}</tbody></table></div>}
      {s.scalars.length > 0 && <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">{s.scalars.map((x) => <div key={x.path} className="flex justify-between gap-4"><dt className="text-muted-foreground">{x.label}</dt><dd className="nums">{cell({ key: '', label: '', kind: 'number' }, read(config, x.path))}</dd></div>)}</dl>}
    </div>
  );
}
function Cell({ label, value, onChange, col }: { label: string; value: unknown; onChange: (v: unknown) => void; col: Pick<Col, 'kind' | 'open'> }) {
  if (col.kind === 'flag') return <label className="flex h-10 items-center gap-2 text-xs"><Checkbox aria-label={label} checked={!!value} onCheckedChange={(c) => onChange(!!c)} /><span className="md:hidden">{label}</span></label>;
  return <Input aria-label={label} className="bg-card" type={col.kind === 'number' ? 'number' : 'text'} step="any" min={0} placeholder={col.open ?? (col.kind === 'text' ? label : undefined)} value={(value as string | number | null) ?? ''} onChange={(e) => onChange(col.kind === 'text' ? e.target.value : e.target.value === '' ? (col.open ? null : undefined) : Number(e.target.value))} />;
}
/** Edits the figures of a new rule version. Nothing takes effect until the version is activated. */
export function RuleEditor({ type }: { type: TaxTypeKey }) {
  const form = useFormContext(); const config = useWatch({ name: 'config' }) as Obj; const s = SHAPES[type]; const rows = (s.list ? (config[s.list.key] as Obj[]) : []) ?? [];
  const set = (path: string, v: unknown) => form.setValue(`config.${path}`, v, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
  const errors = [...new Set(messages(form.formState.errors.config))];
  return (
    <section className="space-y-4" aria-label="Rates and thresholds">
      {s.list && <div><h3 className="mb-2 text-sm font-semibold">{s.list.title}</h3><ul className="space-y-2">{rows.map((r, i) => <li key={i} className="flex flex-wrap items-end gap-2 rounded-2xl bg-strip p-3">{s.list!.cols.map((c) => <div key={c.key} className="min-w-28 flex-1"><span className="mb-1 block text-xs text-muted-foreground" aria-hidden>{c.label}</span><Cell label={`${c.label}, row ${i + 1}`} col={c} value={r[c.key]} onChange={(v) => set(`${s.list!.key}.${i}.${c.key}`, v)} /></div>)}<Button type="button" variant="ghost" size="icon" aria-label={`Remove row ${i + 1}`} disabled={rows.length < 2} onClick={() => set(s.list!.key, rows.filter((_, x) => x !== i))}><Trash2 /></Button></li>)}</ul><Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => set(s.list!.key, [...rows, s.list!.blank])}><Plus />Add row</Button></div>}
      {s.scalars.length > 0 && <div className="grid gap-4 sm:grid-cols-2">{s.scalars.map((x) => <div key={x.path} className="space-y-1.5"><Label htmlFor={x.path}>{x.label}</Label><Input id={x.path} type={x.text ? 'text' : 'number'} step="any" min={0} value={(read(config, x.path) as string | number | undefined) ?? ''} onChange={(e) => set(x.path, x.text ? e.target.value : e.target.value === '' ? undefined : Number(e.target.value))} /></div>)}</div>}
      {errors.length > 0 && <p role="alert" className="text-sm text-bad">Check the rates: {errors.join('. ')}.</p>}
    </section>
  );
}
