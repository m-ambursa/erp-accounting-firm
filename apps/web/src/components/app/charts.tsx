'use client';
import { ChartColumn, Table2 } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { compact, money, monthName } from '@/lib/format';
import { Panel } from './bits';
import { MiniTable } from './data-table';

const tick = { fill: 'var(--muted-foreground)', fontSize: 12 };
function Tip({ active, label, payload, format }: { active?: boolean; label?: string; payload?: readonly { name?: string | number; value?: unknown; payload?: { name?: string } }[]; format: (n: number) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl bg-brand px-3.5 py-2.5 text-xs text-primary-foreground shadow-lg">
      <p className="mb-1 opacity-80">{label ?? payload[0]?.payload?.name}</p>
      {payload.map((p) => <p key={String(p.name)} className="nums flex justify-between gap-4"><span>{label ? p.name : 'Amount'}</span><b className="font-semibold">{format(Number(p.value))}</b></p>)}
    </div>
  );
}
function Hatch({ id }: { id: string }) {
  return <defs><pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="var(--chart-b)" fillOpacity=".35" /><rect width="2.4" height="5" fill="var(--chart-b)" /></pattern></defs>;
}
const Swatch = ({ hatched }: { hatched?: boolean }) => <svg width="12" height="12" aria-hidden><circle cx="6" cy="6" r="5.5" fill={hatched ? 'var(--chart-b)' : 'var(--chart-a)'} fillOpacity={hatched ? 0.35 : 1} />{hatched && <path d="M1.5 8.5l7-7M3.5 10.5l7-7" stroke="var(--chart-b)" strokeWidth="1.8" />}</svg>;

/** A chart card that can always be read as a table instead. */
function ChartPanel({ title, legend, table, children, className, actions }: { title: string; legend?: ReactNode; table: ReactNode; children: ReactNode; className?: string; actions?: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Panel title={title} className={className} actions={<>{legend}{actions}<Button variant="ghost" size="icon-sm" aria-label={asTable ? 'Show chart' : 'Show as table'} title={asTable ? 'Show chart' : 'Show as table'} onClick={() => setAsTable(!asTable)}>{asTable ? <ChartColumn /> : <Table2 />}</Button></>}>
      {asTable ? <div className="max-h-72 overflow-y-auto">{table}</div> : children}
    </Panel>
  );
}
export function RevenueChart({ data, className }: { data: { month: string; revenue: number; expenses: number }[]; className?: string }) {
  const id = useId().replaceAll(':', '');
  return (
    <ChartPanel title="Revenue and expenses" className={className}
      legend={<ul className="flex gap-4 text-xs text-muted-foreground"><li className="flex items-center gap-1.5"><Swatch />Revenue</li><li className="flex items-center gap-1.5"><Swatch hatched />Expenses</li></ul>}
      table={<MiniTable caption="Revenue and expenses by month" rows={data} keyOf={(r) => r.month} columns={[{ key: 'm', label: 'Month', cell: (r) => `${monthName(r.month)} ${r.month.slice(0, 4)}` }, { key: 'r', label: 'Revenue', right: true, cell: (r) => money(r.revenue) }, { key: 'e', label: 'Expenses', right: true, cell: (r) => money(r.expenses) }]} />}>
      <div className="h-64" role="img" aria-label="Revenue and expenses for the last twelve months. The table view lists every figure.">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barGap={3} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
            <Hatch id={id} />
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 4" />
            <XAxis dataKey="month" tickFormatter={monthName} tick={tick} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={4} />
            <YAxis tickFormatter={(v: number) => compact(v, false)} tick={tick} axisLine={false} tickLine={false} width={44} />
            <Tooltip cursor={{ fill: 'var(--accent)', radius: 8 }} content={(p) => <Tip active={p.active} label={p.label ? `${monthName(String(p.label))} ${String(p.label).slice(0, 4)}` : undefined} payload={p.payload} format={money} />} />
            <Bar dataKey="revenue" name="Revenue" fill="var(--chart-a)" radius={[5, 5, 5, 5]} maxBarSize={9} isAnimationActive={false} />
            <Bar dataKey="expenses" name="Expenses" fill={`url(#${id})`} radius={[5, 5, 5, 5]} maxBarSize={9} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartPanel>
  );
}
export function Donut({ title, data, className }: { title: string; data: { name: string; amount: string }[]; className?: string }) {
  const rows = data.map((d) => ({ name: d.name, value: Number(d.amount) })).filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  const top = rows.length > 6 ? [...rows.slice(0, 5), { name: 'Other', value: rows.slice(5).reduce((s, r) => s + r.value, 0) }] : rows;
  const total = rows.reduce((s, r) => s + r.value, 0);
  return (
    <Panel title={title} className={className}>
      {!top.length ? <p className="py-10 text-center text-sm text-muted-foreground">No expenses in this period.</p> : (
        <div className="space-y-5">
          <div className="relative mx-auto h-[150px] w-[150px]" role="img" aria-label={`${title}. The list beside this chart gives every figure.`}>
            <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={top} dataKey="value" nameKey="name" innerRadius={52} outerRadius={72} startAngle={90} endAngle={-270} stroke="var(--card)" strokeWidth={2} isAnimationActive={false}>{top.map((r, i) => <Cell key={r.name} fill={`var(--ramp-${i + 1})`} />)}</Pie><Tooltip content={(p) => <Tip active={p.active} payload={p.payload} format={money} />} /></PieChart></ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 grid place-content-center text-center"><span className="font-semibold">{compact(total)}</span><span className="text-xs text-muted-foreground">Total</span></div>
          </div>
          <ul className="min-w-0 space-y-2 text-sm">{top.map((r, i) => <li key={r.name} className="flex items-center gap-2"><span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: `var(--ramp-${i + 1})` }} /><span className="min-w-0 truncate text-muted-foreground" title={r.name}>{r.name}</span><span className="nums ml-auto pl-2 font-medium">{compact(r.value)}</span></li>)}</ul>
        </div>)}
    </Panel>
  );
}
export function CountChart({ title, data, unit, className }: { title: string; data: { month: string; clients: number }[]; unit: string; className?: string }) {
  return (
    <ChartPanel title={title} className={className} table={<MiniTable caption={title} rows={data} keyOf={(r) => r.month} columns={[{ key: 'm', label: 'Month', cell: (r) => `${monthName(r.month)} ${r.month.slice(0, 4)}` }, { key: 'c', label: unit, right: true, cell: (r) => r.clients }]} />}>
      <div className="h-40" role="img" aria-label={`${title}. The table view lists every figure.`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 4" />
            <XAxis dataKey="month" tickFormatter={monthName} tick={tick} axisLine={false} tickLine={false} minTickGap={4} /><YAxis allowDecimals={false} tick={tick} axisLine={false} tickLine={false} width={22} />
            <Tooltip cursor={{ fill: 'var(--accent)' }} content={(p) => <Tip active={p.active} label={p.label ? monthName(String(p.label)) : undefined} payload={p.payload} format={String} />} />
            <Bar dataKey="clients" name={unit} fill="var(--chart-a)" radius={[5, 5, 5, 5]} maxBarSize={12} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartPanel>
  );
}
