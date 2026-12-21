'use client';
import { Download, Printer } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert, Empty, Load, PageHeader, Panel } from '@/components/app/bits';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { figure, isoDay, today } from '@/lib/format';
import { useDownload, useGet } from '@/lib/hooks';
import type { Report, ReportDef } from '@/lib/types';
import { cn } from '@/lib/utils';

const show = (v: unknown, money?: boolean) => (v === null || v === undefined || v === '' ? '' : money ? figure(v as string) : /^\d{4}-\d\d-\d\dT/.test(String(v)) ? isoDay(String(v)) : String(v));
function Output({ def }: { def: ReportDef }) {
  const router = useRouter(); const s = useSearchParams(); const dl = useDownload(); const from = s.get('from') ?? `${today().slice(0, 4)}-01-01`; const to = s.get('to') ?? today(); const params = { ...(def.dates === 'range' ? { from } : {}), ...(def.dates !== 'none' ? { to } : {}) }; const valid = def.dates !== 'range' || from <= to;
  const r = useGet<Report>(valid ? `/reports/${def.key}` : null, params); const set = (k: string, v: string) => { const n = new URLSearchParams(s); if (v) n.set(k, v); else n.delete(k); router.replace(`/reports?${n}`, { scroll: false }); };
  const url = (format: string) => `/reports/${def.key}?${new URLSearchParams({ ...params, format })}`;
  return (
    <Panel title={def.title} description={r.data?.subtitle ?? def.description} actions={<>
      {def.dates === 'range' && <label className="flex items-center gap-2 text-xs text-muted-foreground">From<Input type="date" className="w-auto" value={from} onChange={(e) => set('from', e.target.value)} /></label>}{def.dates !== 'none' && <label className="flex items-center gap-2 text-xs text-muted-foreground">{def.dates === 'range' ? 'To' : 'As at'}<Input type="date" className="w-auto" value={to} onChange={(e) => set('to', e.target.value)} /></label>}
      <Button size="sm" variant="outline" disabled={dl.busy || !valid} onClick={() => void dl.run(url('csv'))}><Download />CSV</Button><Button size="sm" variant="outline" disabled={dl.busy || !valid} onClick={() => void dl.run(url('pdf'))}><Download />PDF</Button><Button size="sm" variant="outline" onClick={() => window.print()}><Printer />Print</Button></>}>
      {!valid ? <Alert>Choose a start date on or before the end date.</Alert> : <Load of={r} rows={8}>{(d) => !d.rows.length ? <Empty title="Nothing to report" body="There is no data for these dates." /> : (
        <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label={d.title}><table className="w-full text-sm max-md:min-w-[36rem]"><caption className="sr-only">{d.title}</caption><thead><tr className="border-b">{d.columns.map((c) => <th key={c.key} scope="col" className={cn('px-2 py-2 text-left text-xs font-normal whitespace-nowrap text-muted-foreground first:pl-0', (c.money || c.align === 'right') && 'text-right')}>{c.label}</th>)}</tr></thead>
          <tbody>{d.rows.map((row, i) => <tr key={i} className={cn('border-b last:border-0', row.bold && 'font-semibold')}>{d.columns.map((c) => <td key={c.key} className={cn('px-2 py-2.5 first:pl-0', (c.money || c.align === 'right') && 'nums text-right whitespace-nowrap')}>{show(row[c.key], c.money)}</td>)}</tr>)}</tbody>
          {d.totals && <tfoot><tr className="border-t-2 border-foreground/70 font-semibold">{d.columns.map((c) => <td key={c.key} className={cn('px-2 py-2.5 first:pl-0', (c.money || c.align === 'right') && 'nums text-right whitespace-nowrap')}>{show(d.totals![c.key], c.money)}</td>)}</tr></tfoot>}</table></div>)}</Load>}
    </Panel>
  );
}
export default function Reports() {
  const list = useGet<ReportDef[]>('/reports'); const router = useRouter(); const s = useSearchParams();
  return (
    <>
      <PageHeader title="Reports" description="You only see reports your role allows, limited to records you can open." />
      <Load of={list} card>{(defs) => { const def = defs.find((d) => d.key === s.get('report')) ?? defs[0]; const pick = (key: string) => { const n = new URLSearchParams(s); n.set('report', key); router.replace(`/reports?${n}`, { scroll: false }); }; return !def ? <div className="card"><Empty title="No reports available" /></div> : (
        <div className="grid items-start gap-5 xl:grid-cols-[250px_minmax(0,1fr)]">
          <nav aria-label="Reports" className="card p-3" data-chrome>{[...new Set(defs.map((d) => d.group))].map((g) => <div key={g} className="mb-2 last:mb-0"><p className="px-3 pt-2 pb-1 text-xs text-muted-foreground">{g}</p>{defs.filter((d) => d.group === g).map((d) => <button key={d.key} aria-current={d.key === def.key ? 'page' : undefined} onClick={() => pick(d.key)} className={cn('block w-full rounded-full px-3 py-2 text-left text-sm hover:bg-accent', d.key === def.key && 'bg-primary text-primary-foreground hover:bg-primary')}>{d.title}</button>)}</div>)}</nav>
          <Output key={def.key} def={def} />
        </div>); }}</Load>
    </>
  );
}
