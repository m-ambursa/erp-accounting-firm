'use client';
import { ArrowUpRight, BriefcaseBusiness, CircleAlert, HandCoins, Receipt, TrendingDown, TrendingUp, Users, UsersRound, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { Failed, Load, Meter, Panel, Pill } from '@/components/app/bits';
import { CountChart, Donut, RevenueChart } from '@/components/app/charts';
import { Pick } from '@/components/app/form';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useUser } from '@/lib/auth';
import { addDays, change, compact, date, dueIn, daysUntil, num, person, shortDate, time, today } from '@/lib/format';
import { useGet, usePage } from '@/lib/hooks';
import type { Activity, Dashboard } from '@/lib/types';
import { cn } from '@/lib/utils';

const RANGES = [{ value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: 'quarter', label: 'This quarter' }, { value: 'year', label: 'This year' }];
function rangeFor(key: string) {
  const to = today(); const [y, m] = to.split('-').map(Number) as [number, number];
  const first = (mm: number) => new Date(Date.UTC(y, mm - 1, 1)).toISOString().slice(0, 10);
  if (key === 'last') return { from: first(m - 1), to: addDays(first(m), -1) };
  if (key === 'quarter') return { from: first(m - ((m - 1) % 3)), to };
  return { from: key === 'year' ? first(1) : first(m), to };
}
function Delta({ now, before, goodWhenUp = true }: { now: string; before: string; goodWhenUp?: boolean }) {
  const c = change(now, before);
  if (c === null) return <span className="text-xs text-muted-foreground">No earlier figure</span>;
  const up = c >= 0;
  return <span title="Compared with the same stretch before"><Pill tone={c === 0 ? 'plain' : up === goodWhenUp ? 'good' : 'bad'} text={`${up ? '↑' : '↓'} ${Math.abs(c) >= 1000 ? '999+' : Math.abs(c).toFixed(1)}%`} /></span>;
}
function Kpi({ icon: Icon, value, label, note, href, strong }: { icon: LucideIcon; value: string; label: string; note?: ReactNode; href?: string; strong?: boolean }) {
  return (
    <div className="card relative flex min-h-44 flex-col items-center px-3 pt-5 pb-7 text-center">
      <span className={cn('mb-3 grid size-12 place-items-center rounded-full border shadow-chip', strong ? 'bg-brand border-transparent text-primary-foreground' : 'bg-chip')}><Icon className="size-5" aria-hidden /></span>
      <p className="text-xl font-semibold tracking-tight">{value}</p><p className="mt-0.5 text-xs text-muted-foreground">{label}</p>{note && <div className="mt-2">{note}</div>}
      {href && <Link href={href} aria-label={`Open ${label.toLowerCase()}`} className="absolute -bottom-4 grid size-9 place-items-center rounded-full border bg-card shadow-chip hover:bg-accent"><ArrowUpRight className="size-4" /></Link>}
    </div>
  );
}
const Line = ({ href, title, detail, end }: { href: string; title: string; detail: string; end: ReactNode }) => (
  <li><Link href={href} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-accent"><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{title}</span><span className="block truncate text-xs text-muted-foreground">{detail}</span></span>{end}</Link></li>
);
const Nothing = ({ children }: { children: string }) => <p className="py-10 text-center text-sm text-muted-foreground">{children}</p>;

function RecentActivity({ className }: { className?: string }) {
  const r = usePage<Activity>('/activity', { pageSize: 12 });
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-CA');
  return (
    <Panel title="Recent activity" className={className}>
      <Load of={r}>{({ data }) => !data.length ? <Nothing>Nothing yet.</Nothing> : (
        <div className="max-h-64 space-y-4 overflow-y-auto pr-1" tabIndex={0} role="region" aria-label="Recent activity">
          {[...new Set(data.map((a) => day(a.createdAt)))].map((d) => <div key={d}><h3 className="mb-1.5 text-xs font-semibold">{d === today() ? 'Today' : d === addDays(today(), -1) ? 'Yesterday' : date(d)}</h3><ul className="space-y-2.5">{data.filter((a) => day(a.createdAt) === d).map((a) => <li key={a.id} className="border-l-2 pl-3"><p className="text-sm break-words">{a.summary}</p><p className="text-xs text-muted-foreground">{a.user ? person(a.user) : 'System'}, {time(a.createdAt)}</p></li>)}</ul></div>)}
        </div>)}</Load>
    </Panel>
  );
}
export default function DashboardPage() {
  const { user, can } = useUser(); const [key, setKey] = useState('month');
  const range = rangeFor(key); const r = useGet<Dashboard>('/dashboard', range);
  useEffect(() => { document.title = 'Dashboard'; }, []);
  const d = r.data; const f = d?.financial;
  const kpis = !d ? null : f ? [
    <Kpi key="r" strong icon={TrendingUp} value={compact(f.revenue)} label="Revenue" note={<Delta now={f.revenue} before={f.previousRevenue} />} href={can('accounting.read') ? '/accounting/statements' : undefined} />,
    <Kpi key="e" icon={TrendingDown} value={compact(f.expenses)} label="Expenses" note={<Delta now={f.expenses} before={f.previousExpenses} goodWhenUp={false} />} />,
    <Kpi key="p" icon={HandCoins} value={compact(f.received)} label="Payments received" note={<Delta now={f.received} before={f.previousReceived} />} href={can('invoices.read') ? '/payments' : undefined} />,
    <Kpi key="o" icon={Receipt} value={compact(f.outstanding.amount)} label="Outstanding invoices" note={<Pill text={`${f.outstanding.count} open`} />} href={can('invoices.read') ? '/invoices?status=OPEN' : undefined} />,
    <Kpi key="v" icon={CircleAlert} value={compact(f.overdue.amount)} label="Overdue" note={<Pill tone={f.overdue.count ? 'bad' : 'plain'} text={`${f.overdue.count} late`} />} href={can('invoices.read') ? '/invoices?status=OVERDUE' : undefined} />,
    <Kpi key="n" icon={BriefcaseBusiness} value={num(d.activeEngagements)} label="Active engagements" note={<Pill text={`${num(d.totalClients)} clients`} />} href="/engagements?status=ACTIVE" />,
  ] : [
    <Kpi key="t" strong icon={CircleAlert} value={num(d.tasks.count)} label="My open tasks" href="/tasks?mine=true&status=OPEN" />,
    d.activeEngagements !== null && <Kpi key="n" icon={BriefcaseBusiness} value={num(d.activeEngagements)} label="Active engagements" href="/engagements?status=ACTIVE" />,
    d.totalClients !== null && <Kpi key="c" icon={Users} value={num(d.totalClients)} label="Clients" note={d.newClients ? <Pill text={`${d.newClients} new`} /> : undefined} href="/clients" />,
    d.activeEmployees !== null && <Kpi key="s" icon={UsersRound} value={num(d.activeEmployees)} label="Active staff" href={can('hr.read') ? '/employees' : undefined} />,
    <Kpi key="a" icon={Receipt} value={num(d.approvals.length)} label="Waiting for me" />,
  ];
  return (
    <>
      <h1 className="sr-only">Dashboard</h1>
      {r.error && !d ? <div className="card"><Failed error={r.error} retry={() => void r.refetch()} /></div> : (
        <div className={cn('space-y-5 transition-opacity', r.isFetching && d && 'opacity-80')}>
          <div className="grid gap-4 xl:grid-cols-[180px_1fr]">
            <div className="flex flex-row flex-wrap items-center justify-between gap-3 px-2 xl:flex-col xl:items-start xl:justify-center">
              <div><h2 className="text-xl font-semibold tracking-tight">Welcome, {user.firstName}</h2><p className="mt-1 text-sm text-muted-foreground">{shortDate(range.from)} to {date(range.to)}</p></div>
              <Pick ariaLabel="Period" className="w-36 rounded-full bg-card" value={key} onChange={setKey} options={RANGES} />
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-7 pb-4 sm:grid-cols-3 xl:grid-cols-6 2xl:gap-4">{kpis ?? Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-44 rounded-3xl" />)}</div>
          </div>
          {!d ? <div className="grid gap-5 lg:grid-cols-3"><Skeleton className="h-80 rounded-3xl lg:col-span-2" /><Skeleton className="h-80 rounded-3xl" /></div> : (
            <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
              {f && <RevenueChart data={f.series} className="xl:col-span-2" />}
              <Panel title="Pending approvals" className={f ? undefined : 'xl:col-span-2'}>{!d.approvals.length ? <Nothing>Nothing is waiting for you.</Nothing> : <ul className="max-h-72 overflow-y-auto pr-1">{d.approvals.map((a) => <Line key={a.kind + a.id} href={a.link} title={a.title} detail={`Since ${date(a.date)}`} end={<Pill text={a.kind} />} />)}</ul>}</Panel>
              {f && <Donut title="Expense breakdown" data={f.breakdown} />}
              <Panel title="Upcoming deadlines">{!d.deadlines.length ? <Nothing>No deadlines ahead.</Nothing> : <ul className="max-h-72 overflow-y-auto pr-1">{d.deadlines.map((x) => <Line key={x.kind + x.id} href={x.link} title={x.title} detail={`${x.detail}, ${date(x.date)}`} end={<Pill tone={daysUntil(x.date) < 0 ? 'bad' : daysUntil(x.date) <= 7 ? 'warn' : 'plain'} text={dueIn(x.date)} />} />)}</ul>}</Panel>
              <Panel title="My tasks" actions={<Button variant="outline" size="sm" asChild><Link href="/tasks?mine=true&status=OPEN">See all</Link></Button>}>{!d.tasks.items.length ? <Nothing>No open tasks.</Nothing> : <ul>{d.tasks.items.map((t) => <Line key={t.id} href={`/tasks?task=${t.id}`} title={t.title} detail={t.engagement?.name ?? 'No engagement'} end={t.dueDate && <Pill tone={daysUntil(t.dueDate) < 0 ? 'bad' : 'plain'} text={dueIn(t.dueDate)} />} />)}</ul>}</Panel>
              {!!d.performance?.length && <Panel title="Engagement performance" description="Hours used against budget" className="xl:col-span-2"><ul className="grid gap-x-8 gap-y-4 md:grid-cols-2">{d.performance.map((e) => { const over = e.budgetHours > 0 && e.hours > e.budgetHours; return <li key={e.id}><Link href={`/engagements/${e.id}`} className="block rounded-xl hover:bg-accent"><div className="mb-1.5 flex items-baseline justify-between gap-3"><span className="min-w-0"><span className="block truncate text-sm font-medium">{e.name}</span><span className="block truncate text-xs text-muted-foreground">{e.client}, {e.tasksDone} of {e.tasksTotal} tasks done</span></span><span className={cn('nums shrink-0 text-xs', over && 'font-medium text-bad')}>{num(e.hours)} / {num(e.budgetHours)} h{over && ' over'}</span></div><Meter value={e.hours} max={e.budgetHours} label={`Hours used on ${e.name}`} /></Link></li>; })}</ul></Panel>}
              <RecentActivity />
              {d.acquisition && <CountChart title="New clients" unit="Clients" data={d.acquisition} className={d.performance?.length ? 'xl:col-span-3' : 'xl:col-span-2'} />}
            </div>)}
        </div>)}
    </>
  );
}
