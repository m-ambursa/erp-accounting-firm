'use client';
import { Check, ChevronsUpDown, Loader2, Plus, X } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Controller, FormProvider, useForm, useFormContext, useWatch, type FieldErrors, type FieldValues, type Resolver, type UseFormReturn } from 'react-hook-form';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api';
import { currencySymbol, label as words } from '@/lib/format';
import { errorText, useSend, type Method } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Alert } from './bits';
import { useOptions, type Option, type Source } from './options';

type Schema = z.ZodType;
export const opts = (values: readonly string[]): Option[] => values.map((v) => ({ value: v, label: words(v) }));

// ── validation ──
const at = (o: unknown, path: PropertyKey[]) => path.reduce<unknown>((x, k) => (x as Record<PropertyKey, unknown> | undefined)?.[k], o);
function put(target: Record<PropertyKey, unknown>, path: PropertyKey[], value: unknown) {
  let o = target;
  path.forEach((k, i) => { if (i === path.length - 1) o[k] = o[k] ? { ...(value as object), ...(o[k] as object) } : value; else o = (o[k] ??= {}) as Record<PropertyKey, unknown>; });
}
/** An emptied optional number means "not given", so the schema's default applies. */
const OPTIONAL_CELLS = new Set(['debit', 'credit', 'discountPct', 'taxRate', 'quantity']);
const cleanRow = (row: unknown) => (row && typeof row === 'object' ? Object.fromEntries(Object.entries(row).filter(([k, v]) => !(v === '' && OPTIONAL_CELLS.has(k)))) : row);
const clean = (values: object) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Array.isArray(v) ? v.map(cleanRow) : v]));
/** The same schemas the API enforces, so both sides agree on every rule. */
export const resolverFor = (schema: Schema, blankable: string[] = []): Resolver => async (values) => {
  const input: Record<string, unknown> = clean(values);
  for (const k of blankable) if (input[k] === '') delete input[k];
  const r = await schema.safeParseAsync(input);
  if (r.success) return { values: r.data as FieldValues, errors: {} };
  const errors: Record<PropertyKey, unknown> = {};
  for (const i of r.error.issues) {
    const value = at(input, i.path);
    const message = (value === '' || value === undefined) && !/^(Enter|Choose|Add|Use)/.test(i.message) ? 'Required' : i.message;
    put(errors, Array.isArray(value) ? [...i.path, 'root'] : i.path, { type: i.code ?? 'custom', message });
  }
  return { values: {}, errors: errors as FieldErrors };
};

// ── pickers ──
export function Combo({ id, value, onChange, source, options: fixed, placeholder = 'Choose…', filter, invalid, clearable, disabled, className, onPick, describedBy, ariaLabel }: {
  id?: string; value: string | null | undefined; onChange: (v: string) => void; source?: Source; options?: Option[]; placeholder?: string; filter?: (r: Record<string, unknown>) => boolean; invalid?: boolean; clearable?: boolean; disabled?: boolean; className?: string; onPick?: (o: Option | null) => void; describedBy?: string; ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Option | null>(null);
  const r = useOptions(source, search, filter);
  const list = fixed ?? r.options;
  const current = list.find((o) => o.value === value) ?? (picked?.value === value ? picked : null);
  const choose = (o: Option | null) => { setPicked(o); onChange(o?.value ?? ''); onPick?.(o); setOpen(false); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className={cn('relative min-w-0', className)}>
        <PopoverTrigger asChild>
          <button id={id} type="button" role="combobox" aria-expanded={open} aria-invalid={invalid || undefined} aria-describedby={describedBy} aria-label={ariaLabel ? `${ariaLabel}: ${current?.label ?? placeholder}` : undefined} disabled={disabled}
            className="flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input px-3 text-left text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive dark:bg-input/10">
            <span className={cn('truncate', !current && 'text-muted-foreground')}>{current?.label ?? (value && r.loading ? 'Loading…' : placeholder)}</span>
            <ChevronsUpDown className={cn('size-4 shrink-0 opacity-50', clearable && value && 'invisible')} />
          </button>
        </PopoverTrigger>
        {clearable && value && !disabled && <button type="button" aria-label="Clear" onClick={() => choose(null)} className="absolute top-2.5 right-2.5 rounded-full p-0.5 text-muted-foreground hover:text-foreground"><X className="size-4" /></button>}
      </div>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command shouldFilter={!r.remote || !!fixed}>
          <CommandInput placeholder="Search…" value={search} onValueChange={setSearch} />
          <CommandList>
            <CommandEmpty>{r.failed ? 'The list could not be loaded.' : r.loading && !fixed ? 'Loading…' : 'No matches.'}</CommandEmpty>
            <CommandGroup>
              {list.map((o) => <CommandItem key={o.value} value={`${o.label} ${o.hint ?? ''} ${o.value}`} onSelect={() => choose(o)}><Check className={cn('size-4', o.value === value ? 'opacity-100' : 'opacity-0')} /><span className="min-w-0"><span className="block truncate">{o.label}</span>{o.hint && <span className="block truncate text-xs text-muted-foreground">{o.hint}</span>}</span></CommandItem>)}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
export function Pick({ id, value, onChange, options, placeholder = 'Choose…', invalid, disabled, describedBy, className, ariaLabel }: { id?: string; value: string; onChange: (v: string) => void; options: Option[]; placeholder?: string; invalid?: boolean; disabled?: boolean; describedBy?: string; className?: string; ariaLabel?: string }) {
  return (
    <Select value={value || undefined} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id} aria-invalid={invalid || undefined} aria-describedby={describedBy} aria-label={ariaLabel} className={cn('h-10! w-full', className)}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}

// ── fields ──
export interface Field {
  name: string; label: string; type?: 'text' | 'email' | 'password' | 'number' | 'money' | 'date' | 'month' | 'textarea' | 'switch' | 'select' | 'combo' | 'checks';
  options?: Option[]; source?: Source; filter?: (r: Record<string, unknown>) => boolean; required?: boolean; help?: ReactNode; placeholder?: string; wide?: boolean; rows?: number; step?: string; autoComplete?: string;
  show?: (v: FieldValues) => boolean; onPick?: (value: string, form: UseFormReturn) => void;
}
const errorAt = (errors: FieldErrors, name: string) => { const e = at(errors, name.split('.')) as { message?: string; root?: { message?: string } } | undefined; return e?.message ?? e?.root?.message; };

export function FormField({ f }: { f: Field }) {
  const form = useFormContext();
  const values = useWatch({ control: form.control });
  const uid = useId();
  if (f.show && !f.show(values)) return null;
  const error = errorAt(form.formState.errors, f.name);
  const describedBy = error ? `${uid}-e` : f.help ? `${uid}-h` : undefined;
  const common = { id: uid, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy, 'aria-required': f.required || undefined } as const;
  const note = error ? <p id={`${uid}-e`} className="text-xs text-bad">{error}</p> : f.help ? <p id={`${uid}-h`} className="text-xs text-muted-foreground">{f.help}</p> : null;

  if (f.type === 'switch') return (
    <Controller control={form.control} name={f.name} render={({ field }) => (
      <div className={cn('flex items-start justify-between gap-4 rounded-xl bg-strip px-4 py-3', f.wide !== false && 'sm:col-span-2')}>
        <div><Label htmlFor={uid}>{f.label}</Label>{note}</div><Switch id={uid} checked={!!field.value} onCheckedChange={field.onChange} />
      </div>)} />
  );
  const control = () => {
    switch (f.type) {
      case 'textarea': return <Textarea {...common} rows={f.rows ?? 4} placeholder={f.placeholder} {...form.register(f.name)} />;
      case 'select': return <Controller control={form.control} name={f.name} render={({ field }) => <Pick id={uid} describedBy={describedBy} invalid={!!error} value={String(field.value ?? '')} onChange={(v) => { field.onChange(v); f.onPick?.(v, form); }} options={f.options ?? []} placeholder={f.placeholder} />} />;
      case 'combo': return <Controller control={form.control} name={f.name} render={({ field }) => <Combo id={uid} describedBy={describedBy} invalid={!!error} value={field.value as string} onChange={(v) => { field.onChange(v); f.onPick?.(v, form); }} source={f.source} options={f.options} filter={f.filter} placeholder={f.placeholder} clearable={!f.required} />} />;
      case 'checks': return (
        <Controller control={form.control} name={f.name} render={({ field }) => { const v = (field.value ?? []) as string[]; return (
          <div role="group" aria-label={f.label} className="grid max-h-56 gap-1 overflow-y-auto rounded-md border border-input p-2 sm:grid-cols-2">
            {(f.options ?? []).map((o) => <label key={o.value} className="flex items-start gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-accent"><Checkbox className="mt-0.5" checked={v.includes(o.value)} onCheckedChange={(c) => field.onChange(c ? [...v, o.value] : v.filter((x) => x !== o.value))} /><span>{o.label}{o.hint && <span className="block text-xs text-muted-foreground">{o.hint}</span>}</span></label>)}
            {!f.options?.length && <p className="px-2 py-1.5 text-sm text-muted-foreground">Nothing to choose from.</p>}
          </div>); }} />);
      case 'money': return <div className="relative"><span aria-hidden className="absolute top-2.5 left-3 text-sm text-muted-foreground">{currencySymbol()}</span><Input {...common} inputMode="decimal" className="nums pl-7" placeholder={f.placeholder} {...form.register(f.name)} /></div>;
      default: return <Input {...common} type={f.type ?? 'text'} step={f.step ?? (f.type === 'number' ? 'any' : undefined)} inputMode={f.type === 'number' ? 'decimal' : undefined} autoComplete={f.autoComplete ?? 'off'} placeholder={f.placeholder} {...form.register(f.name)} />;
    }
  };
  return <div className={cn('min-w-0 space-y-1.5', (f.wide || f.type === 'textarea' || f.type === 'checks') && 'sm:col-span-2')}><Label htmlFor={uid}>{f.label}{f.required && <span aria-hidden className="text-bad">*</span>}</Label>{control()}{note}</div>;
}
export const Fields = ({ fields }: { fields: Field[] }) => <div className="grid gap-4 sm:grid-cols-2">{fields.map((f) => <FormField key={f.name} f={f} />)}</div>;

const blankFor = (f: Field) => (f.type === 'switch' ? false : f.type === 'checks' ? [] : '');
export const defaultsFor = (fields: Field[], given: object = {}) => {
  const g = given as Record<string, unknown>;
  return Object.fromEntries([...fields.map((f) => { const v = g[f.name]; return [f.name, v === null || v === undefined ? blankFor(f) : f.type === 'date' && typeof v === 'string' ? v.slice(0, 10) : v] as const; }), ...Object.entries(g).filter(([k]) => !fields.some((f) => f.name === k))]);
};

/** Puts the API's own messages beside the fields they are about, and returns what is left to show. */
export function applyErrors(e: unknown, form: UseFormReturn) {
  if (!(e instanceof ApiError) || !e.details?.length) return errorText(e);
  const names = new Set(Object.keys(form.getValues()));
  const rest = e.details.filter((d) => { const known = names.has(d.path.split('.')[0]!); if (known) form.setError(d.path, { message: d.message }); return !known; });
  return rest.length ? rest.map((d) => `${d.path}: ${d.message}`).join('. ') : 'Check the highlighted fields.';
}

export interface Submit { path: string; method?: Method; success?: string }
export function RecordForm<T = unknown>({ schema, fields, values, submit, submitLabel = 'Save', onDone, onCancel, children, transform, footer }: {
  schema: Schema; fields: Field[]; values?: object; submit: Submit; submitLabel?: string; onDone?: (r: T) => void; onCancel?: () => void; children?: ReactNode; transform?: (v: Record<string, unknown>) => unknown; footer?: ReactNode;
}) {
  const form = useForm({ resolver: resolverFor(schema, fields.filter((f) => (f.type === 'number' || f.type === 'money') && !f.required).map((f) => f.name)), defaultValues: defaultsFor(fields, values), mode: 'onTouched' });
  const send = useSend<T>(submit.success, { quiet: true });
  const [failure, setFailure] = useState('');
  const go = form.handleSubmit(async (v) => {
    setFailure('');
    try { const saved = await send.mutateAsync({ method: submit.method, path: submit.path, body: transform ? transform(v) : v }); onDone?.(saved); } catch (e) { setFailure(applyErrors(e, form)); }
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={(e) => { e.stopPropagation(); void go(e); }} noValidate className="space-y-5">
        <Fields fields={fields} />
        {children}
        {failure && <Alert tone="bad">{failure}</Alert>}
        <div className="flex flex-wrap items-center justify-end gap-2">{footer}{onCancel && <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>}<Button type="submit" disabled={send.isPending}>{send.isPending && <Loader2 className="animate-spin" />}{submitLabel}</Button></div>
      </form>
    </FormProvider>
  );
}

type FormProps<T> = Omit<Parameters<typeof RecordForm<T>>[0], 'onCancel'>;
export function FormDialog<T = unknown>({ title, description, trigger, add, open, onOpenChange, wide, onDone, ...form }: FormProps<T> & { title: string; description?: ReactNode; trigger?: ReactNode; add?: string; open?: boolean; onOpenChange?: (o: boolean) => void; wide?: boolean }) {
  const [own, setOwn] = useState(false);
  const shown = open ?? own;
  const set = (o: boolean) => { setOwn(o); onOpenChange?.(o); };
  return (
    <Dialog open={shown} onOpenChange={set}>
      {(trigger || add) && <DialogTrigger asChild>{trigger ?? <Button><Plus />{add}</Button>}</DialogTrigger>}
      <DialogContent className={cn('max-h-[92dvh] overflow-y-auto', wide ? 'sm:max-w-3xl' : 'sm:max-w-xl')}>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription className={description ? undefined : 'sr-only'}>{description ?? `${title}. Fields marked with a star are required.`}</DialogDescription></DialogHeader>
        <RecordForm<T> {...form} onCancel={() => set(false)} onDone={(r) => { set(false); onDone?.(r); }} />
      </DialogContent>
    </Dialog>
  );
}
/** Warns before a half-finished page form is lost to a reload or closed tab. */
export function useLeaveGuard(dirty: boolean) {
  useEffect(() => { if (!dirty) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener('beforeunload', f); return () => window.removeEventListener('beforeunload', f); }, [dirty]);
}
