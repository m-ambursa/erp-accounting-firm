'use client';
import { computeLine, computeTotals, D, type Amount } from '@ap/shared';
import { Plus, Trash2 } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { figure, money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Combo } from './form';
import type { Option, Source } from './options';

/** Text as typed, read as an amount; anything unfinished counts as zero until it is valid. */
const amt = (v: unknown): Amount => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) && n >= 0 ? n : 0; };
export interface LineColumn { name: string; label: string; type?: 'money' | 'number' | 'account'; width: string; source?: Source; options?: Option[]; filter?: (r: Record<string, unknown>) => boolean }

function useRowError(name: string) {
  const { formState } = useFormContext();
  const list = formState.errors[name] as (Record<string, { message?: string }> | undefined)[] & { root?: { message?: string }; message?: string } | undefined;
  return { at: (i: number, k: string) => list?.[i]?.[k]?.message, root: list?.root?.message ?? list?.message };
}
/** Editable rows shared by invoices, bills and journals. On small screens each row becomes a card. */
export function LineItems({ name, columns, blank, min = 1, amountOf, children }: { name: string; columns: LineColumn[]; blank: Record<string, unknown>; min?: number; amountOf?: (l: Record<string, unknown>) => Amount; children?: ReactNode }) {
  const form = useFormContext(); const { fields, append, remove } = useFieldArray({ control: form.control, name }); const rows = (useWatch({ control: form.control, name }) ?? []) as Record<string, unknown>[]; const err = useRowError(name);
  const cols = `${columns.map((c) => c.width).join(' ')}${amountOf ? ' minmax(110px,.9fr)' : ''} 40px`;
  return (
    <section aria-label="Lines">
      <div aria-hidden className="mb-1 hidden gap-2 px-3 text-xs text-muted-foreground md:grid" style={{ gridTemplateColumns: cols }}>{columns.map((c) => <span key={c.name} className={cn(c.type && c.type !== 'account' && 'text-right')}>{c.label}</span>)}{amountOf && <span className="text-right">Amount</span>}<span /></div>
      <ul className="space-y-2">
        {fields.map((f, i) => (
          <li key={f.id} className="grid grid-cols-2 gap-2 rounded-2xl bg-strip p-3 md:items-start md:[grid-template-columns:var(--cols)]" style={{ '--cols': cols } as CSSProperties}>
            {columns.map((c, n) => { const e = err.at(i, c.name); const id = `${name}-${i}-${c.name}`; return (
              <div key={c.name} className={cn('min-w-0', n === 0 && 'col-span-2 md:col-span-1')}>
                <label htmlFor={id} className="mb-1 block text-xs text-muted-foreground md:sr-only">{c.label}, line {i + 1}</label>
                {c.type === 'account' ? <Combo id={id} className="bg-card md:bg-transparent" source={c.options ? undefined : c.source ?? 'accounts'} options={c.options} filter={c.filter} placeholder={c.label} invalid={!!e} describedBy={e ? `${id}-e` : undefined} value={rows[i]?.[c.name] as string} onChange={(v) => form.setValue(`${name}.${i}.${c.name}`, v, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })} />
                  : <Input id={id} className={cn('bg-card', c.type && 'nums text-right')} inputMode={c.type ? 'decimal' : undefined} aria-invalid={e ? true : undefined} aria-describedby={e ? `${id}-e` : undefined} autoComplete="off" {...form.register(`${name}.${i}.${c.name}`)} />}
                {e && <p id={`${id}-e`} className="mt-1 text-xs text-bad">{e}</p>}
              </div>); })}
            {amountOf && <p className="nums self-center text-right text-sm font-medium md:pt-2.5">{figure(D(amountOf(rows[i] ?? {})).toFixed(2))}</p>}
            <Button type="button" variant="ghost" size="icon" className="justify-self-end" aria-label={`Remove line ${i + 1}`} disabled={fields.length <= min} onClick={() => remove(i)}><Trash2 /></Button>
          </li>))}
      </ul>
      {err.root && <p role="alert" className="mt-2 text-sm text-bad">{err.root}</p>}
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4"><Button type="button" variant="outline" size="sm" onClick={() => append(blank)}><Plus />Add line</Button>{children}</div>
    </section>
  );
}
const toLine = (l: Record<string, unknown>) => ({ quantity: amt(l.quantity ?? 1), unitPrice: amt(l.unitPrice ?? l.amount), discountPct: amt(l.discountPct), taxRate: amt(l.taxRate) });
export const netOf = (l: Record<string, unknown>) => { const x = computeLine(toLine(l)); return x.net; };
/** The same arithmetic the API uses, so the total on screen is the total that is posted. */
export function SaleTotals({ name = 'items' }: { name?: string }) {
  const rows = (useWatch({ name }) ?? []) as Record<string, unknown>[]; const t = computeTotals(rows.map(toLine));
  const list: [string, Amount][] = [['Subtotal', t.subtotal], ...(D(t.discountTotal).gt(0) ? [['Discount', D(t.discountTotal).neg()] as [string, Amount]] : []), ['VAT', t.taxTotal]];
  return <dl className="nums ml-auto w-full max-w-64 space-y-1.5 text-sm">{list.map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-muted-foreground">{k}</dt><dd>{figure(D(v).toFixed(2))}</dd></div>)}<div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>Total</dt><dd data-testid="total">{money(D(t.total).toFixed(2))}</dd></div></dl>;
}
export function JournalTotals() {
  const rows = (useWatch({ name: 'lines' }) ?? []) as Record<string, unknown>[]; const s = (k: string) => rows.reduce((a, r) => a.plus(D(amt(r[k]))), D(0)); const [dr, cr] = [s('debit'), s('credit')]; const diff = dr.minus(cr);
  return <dl className="nums ml-auto w-full max-w-72 space-y-1.5 text-sm"><div className="flex justify-between"><dt className="text-muted-foreground">Debits</dt><dd>{figure(dr.toFixed(2))}</dd></div><div className="flex justify-between"><dt className="text-muted-foreground">Credits</dt><dd>{figure(cr.toFixed(2))}</dd></div><div className={cn('flex justify-between border-t pt-2 font-semibold', !diff.isZero() && 'text-bad')} role="status"><dt>{diff.isZero() ? 'In balance' : 'Difference'}</dt><dd>{diff.isZero() ? '' : figure(diff.abs().toFixed(2))}</dd></div></dl>;
}
