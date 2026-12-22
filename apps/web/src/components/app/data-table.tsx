'use client';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, MoreHorizontal, Search, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { patchAddress, type AddressPatch } from '@/lib/address';
import type { Params } from '@/lib/api';
import { usePage } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Empty, Failed, Loading } from './bits';
import { Combo, Pick } from './form';
import type { Option, Source } from './options';

export interface Column<T> { key: string; label: string; sort?: string; right?: boolean; cell: (r: T) => ReactNode; className?: string }
export interface Filter { key: string; label: string; options?: Option[]; source?: Source; type?: 'date' }
export interface RowAction { label: string; run: () => void; danger?: boolean }

/** List state lives in the address bar, so a filtered view can be bookmarked, shared and returned to. */
function useListState(local: boolean) {
  const search = useSearchParams();
  const [own, setOwn] = useState<Record<string, string>>({});
  const state = useMemo(() => (local ? own : Object.fromEntries(search.entries())), [local, own, search]);
  const set = (patch: AddressPatch) => {
    const change: AddressPatch = { page: undefined, ...patch };
    if (local) setOwn((now) => Object.fromEntries(Object.entries({ ...now, ...change }).filter((e): e is [string, string] => !!e[1]))); else patchAddress(change);
  };
  return [state, set] as const;
}

export function DataTable<T extends { id: string }>({ path, columns, params, filters = [], search = 'Search…', local = false, href, onOpen, actions, empty, toolbar, select, pageSize = 20, caption }: {
  path: string; columns: Column<T>[]; params?: Params; filters?: Filter[]; search?: string | false; local?: boolean; href?: (r: T) => string; onOpen?: (r: T) => void; actions?: (r: T) => RowAction[];
  empty: { title: string; body?: ReactNode; action?: ReactNode }; toolbar?: ReactNode; select?: { ids: string[]; onChange: (ids: string[]) => void; can?: (r: T) => boolean }; pageSize?: number; caption: string;
}) {
  const [state, set] = useListState(local);
  const router = useRouter(); const pathname = usePathname();
  const [text, setText] = useState(state.q ?? '');
  const latest = useRef(set); latest.current = set;
  const waiting = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (text === (state.q ?? '')) return;
    // Someone may have moved on to another page by the time this runs.
    const t = setTimeout(() => { waiting.current = null; if (local || window.location.pathname === pathname) latest.current({ q: text || undefined }); }, 300);
    waiting.current = t; return () => { clearTimeout(t); waiting.current = null; };
  }, [text, state.q, local, pathname]);
  /** Applies a search still waiting, so that going back returns to it. */
  const settle = () => { if (!waiting.current) return; clearTimeout(waiting.current); waiting.current = null; set({ q: text || undefined }); };

  const own = Object.fromEntries(filters.map((f) => [f.key, state[f.key]]));
  const page = Math.max(1, Number(state.page) || 1);
  const r = usePage<T>(path, { ...params, ...own, q: search === false ? undefined : state.q, sort: state.sort, order: state.order, page, pageSize });
  const rows = r.data?.data ?? []; const meta = r.data?.meta;
  const filtered = !!state.q || filters.some((f) => state[f.key]);
  const clear = () => { setText(''); set(Object.fromEntries([...filters.map((f) => [f.key, undefined]), ['q', undefined]])); };
  useEffect(() => { if (meta && page > meta.pageCount) latest.current({ page: undefined }); }, [meta, page]);
  const open = (row: T) => { if (href) router.push(href(row)); else onOpen?.(row); };
  const pickable = rows.filter((x) => select?.can?.(x) ?? true);
  const allPicked = !!select && pickable.length > 0 && pickable.every((x) => select.ids.includes(x.id));

  return (
    <div className="min-w-0">
      {(search !== false || filters.length > 0 || toolbar) && (
        <div className="mb-4 flex flex-wrap items-center gap-2" data-chrome>
          {search !== false && <div className="relative w-full sm:w-64"><Search aria-hidden className="absolute top-3 left-3.5 size-4 text-muted-foreground" /><Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={search} aria-label={search} className="rounded-full pl-10" /></div>}
          {filters.map((f) => f.type === 'date' ? <label key={f.key} className="flex items-center gap-2 text-xs text-muted-foreground">{f.label}<Input type="date" className="w-auto rounded-full" value={state[f.key] ?? ''} onChange={(e) => set({ [f.key]: e.target.value || undefined })} /></label>
            : f.source ? <Combo key={f.key} ariaLabel={f.label} className="w-full sm:w-52 [&_button[role=combobox]]:rounded-full" source={f.source} placeholder={f.label} clearable value={state[f.key]} onChange={(v) => set({ [f.key]: v || undefined })} />
            : <Pick key={f.key} ariaLabel={f.label} className="w-auto min-w-32 rounded-full" value={state[f.key] ?? 'all'} onChange={(v) => set({ [f.key]: v === 'all' ? undefined : v })} options={[{ value: 'all', label: `${f.label}: all` }, ...(f.options ?? [])]} />)}
          {filtered && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
          {toolbar && <div className="ml-auto flex flex-wrap items-center gap-2">{toolbar}</div>}
        </div>
      )}
      {r.isPending ? <Loading rows={6} /> : r.error && !r.data ? <Failed error={r.error} retry={() => void r.refetch()} /> : rows.length === 0 ? (
        filtered ? <Empty title="Nothing matches" body="Try fewer or different filters." action={<Button variant="outline" size="sm" onClick={clear}>Clear filters</Button>} /> : <Empty {...empty} />
      ) : (
        <>
          <div className="relative -mx-1 relative overflow-x-auto px-1" tabIndex={0} role="region" aria-label={caption} aria-busy={r.isFetching} onClickCapture={settle}>
            <table className={cn('w-full border-separate border-spacing-y-1 text-sm transition-opacity max-md:min-w-[46rem]', r.isPlaceholderData && 'opacity-60')}>
              <caption className="sr-only">{caption}</caption>
              <thead>
                <tr>
                  {select && <th className="w-10 px-3 text-left"><Checkbox aria-label="Select all on this page" checked={allPicked} onCheckedChange={(c) => select.onChange(c ? [...new Set([...select.ids, ...pickable.map((x) => x.id)])] : select.ids.filter((id) => !rows.some((x) => x.id === id)))} /></th>}
                  {columns.map((c) => {
                    const on = state.sort === c.sort && !!c.sort; const asc = state.order === 'asc';
                    return (
                      <th key={c.key} scope="col" aria-sort={on ? (asc ? 'ascending' : 'descending') : undefined} className={cn('px-3 pb-1.5 text-left text-xs font-normal whitespace-nowrap text-muted-foreground', c.right && 'text-right')}>
                        {c.sort ? <button className={cn('inline-flex items-center gap-1 rounded hover:text-foreground', on && 'font-medium text-foreground')} onClick={() => set({ sort: c.sort, order: on && asc ? 'desc' : 'asc' })}>{c.label}{on ? asc ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" /> : <ChevronsUpDown className="size-3 opacity-50" />}</button> : c.label}
                      </th>);
                  })}
                  {actions && <th className="w-10"><span className="sr-only">Actions</span></th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const menu = actions?.(row) ?? [];
                  const clickable = !!href || !!onOpen;
                  return (
                    <tr key={row.id} className={cn('[&>td]:bg-strip [&>td:first-child]:rounded-l-2xl [&>td:last-child]:rounded-r-2xl', clickable && 'cursor-pointer hover:[&>td]:bg-accent')} onClick={(e) => { if (clickable && !(e.target as HTMLElement).closest('a,button,input,label,[role=menuitem]') && !window.getSelection()?.toString()) open(row); }}>
                      {select && <td className="px-3"><Checkbox aria-label="Select row" disabled={!(select.can?.(row) ?? true)} checked={select.ids.includes(row.id)} onCheckedChange={(c) => select.onChange(c ? [...select.ids, row.id] : select.ids.filter((x) => x !== row.id))} /></td>}
                      {columns.map((c, i) => <td key={c.key} className={cn('h-13 px-3 py-2', c.right && 'nums text-right whitespace-nowrap', c.className)}>{i === 0 && href ? <Link href={href(row)} className="rounded font-medium hover:underline">{c.cell(row)}</Link> : i === 0 && onOpen ? <button className="rounded text-left font-medium hover:underline" onClick={() => onOpen(row)}>{c.cell(row)}</button> : c.cell(row)}</td>)}
                      {actions && <td className="px-2 text-right">{menu.length > 0 && <RowMenu items={menu} />}</td>}
                    </tr>);
                })}
              </tbody>
            </table>
          </div>
          {meta && (
            <nav aria-label="Pages" className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>{(meta.page - 1) * meta.pageSize + 1} to {Math.min(meta.page * meta.pageSize, meta.total)} of {meta.total.toLocaleString()}</span>
              {meta.pageCount > 1 && <span className="flex items-center gap-2"><Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={page <= 1} onClick={() => set({ page: String(page - 1) })}><ChevronLeft /></Button><span className="nums">Page {meta.page} of {meta.pageCount}</span><Button variant="outline" size="icon-sm" aria-label="Next page" disabled={page >= meta.pageCount} onClick={() => set({ page: String(page + 1) })}><ChevronRight /></Button></span>}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
export function RowMenu({ items, label = 'Actions' }: { items: RowAction[]; label?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={label}><MoreHorizontal /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">{items.map((a) => <DropdownMenuItem key={a.label} variant={a.danger ? 'destructive' : 'default'} onSelect={() => a.run()}>{a.label}</DropdownMenuItem>)}</DropdownMenuContent>
    </DropdownMenu>
  );
}
/** A plain table for small sets already on the page. */
export function MiniTable<T>({ columns, rows, keyOf, footer, caption }: { columns: Column<T>[]; rows: T[]; keyOf: (r: T, i: number) => string; footer?: ReactNode; caption: string }) {
  return (
    <div className="w-full min-w-0 relative overflow-x-auto" tabIndex={0} role="region" aria-label={caption}>
      <table className={cn('w-full text-sm', columns.length > 3 && 'max-md:min-w-[36rem]')}><caption className="sr-only">{caption}</caption>
        <thead><tr className="border-b">{columns.map((c) => <th key={c.key} scope="col" className={cn('px-2 py-2 text-left text-xs font-normal whitespace-nowrap text-muted-foreground first:pl-0 last:pr-0', c.right && 'text-right')}>{c.label}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={keyOf(r, i)} className="border-b last:border-0">{columns.map((c) => <td key={c.key} className={cn('h-11 px-2 py-2 align-middle first:pl-0 last:pr-0', c.right && 'nums text-right whitespace-nowrap', c.className)}>{c.cell(r)}</td>)}</tr>)}</tbody>
        {footer && <tfoot className="border-t font-medium">{footer}</tfoot>}
      </table>
    </div>
  );
}
