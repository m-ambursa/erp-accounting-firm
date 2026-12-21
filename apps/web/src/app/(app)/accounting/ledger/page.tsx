'use client';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Alert, Empty, Failed, Loading, PageHeader, Panel, Pill } from '@/components/app/bits';
import { MiniTable } from '@/components/app/data-table';
import { Combo } from '@/components/app/form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { date, figure, label, money, today } from '@/lib/format';
import { useGet, usePage } from '@/lib/hooks';
import type { AccountLedger, TrialBalance } from '@/lib/types';
import { useDownload } from '@/lib/hooks';
import { useUser } from '@/lib/auth';

/** With no account chosen this is the trial balance; choosing one opens its postings. */
export default function GeneralLedger() {
  const router = useRouter(); const path = usePathname(); const s = useSearchParams(); const { can } = useUser(); const dl = useDownload();
  const account = s.get('account'); const from = s.get('from') ?? ''; const to = s.get('to') ?? ''; const page = Number(s.get('page')) || 1;
  const set = (p: Record<string, string>) => { const n = new URLSearchParams(s); n.delete('page'); for (const [k, v] of Object.entries(p)) if (v) n.set(k, v); else n.delete(k); router.replace(`${path}${n.size ? `?${n}` : ''}`, { scroll: false }); };
  const tb = useGet<TrialBalance>(account ? null : '/ledger/trial-balance', { asOf: to || today() });
  const led = usePage<never>(account ? `/ledger/accounts/${account}` : null, { from, to, page, pageSize: 50 }); const d = led.data?.data as unknown as AccountLedger | undefined; const meta = led.data?.meta;
  return (
    <>
      <PageHeader title="General ledger" description="Posted entries only. Choose an account to see what makes up its balance." actions={!account && can('reports.financial') && <Button variant="outline" disabled={dl.busy} onClick={() => void dl.run(`/reports/trial-balance?format=csv&to=${to || today()}`)}><Download />Export</Button>} />
      <Panel>
        <div className="mb-5 flex flex-wrap items-center gap-3" data-chrome>
          <Combo className="w-full sm:w-80" ariaLabel="Account" source="accounts" clearable placeholder="All accounts (trial balance)" value={account} onChange={(v) => set({ account: v })} />
          {account && <label className="flex items-center gap-2 text-xs text-muted-foreground">From<Input type="date" className="w-auto" value={from} onChange={(e) => set({ from: e.target.value })} /></label>}
          <label className="flex items-center gap-2 text-xs text-muted-foreground">{account ? 'To' : 'As at'}<Input type="date" className="w-auto" value={to} onChange={(e) => set({ to: e.target.value })} /></label>
        </div>
        {!account ? (tb.error ? <Failed error={tb.error} retry={() => void tb.refetch()} /> : !tb.data ? <Loading rows={10} /> : <>
          <div className="mb-3 flex flex-wrap items-center gap-3"><h2 className="font-semibold">Trial balance as at {date(tb.data.asOf)}</h2><Pill tone={tb.data.balanced ? 'good' : 'bad'} text={tb.data.balanced ? 'In balance' : 'Out of balance'} /></div>
          {!tb.data.rows.length ? <Empty title="Nothing has been posted yet" /> : <MiniTable caption="Trial balance" rows={tb.data.rows} keyOf={(r) => r.id} columns={[{ key: 'c', label: 'Code', cell: (r) => <span className="nums">{r.code}</span> }, { key: 'n', label: 'Account', cell: (r) => <button className="text-left hover:underline" onClick={() => set({ account: r.id })}>{r.name}</button> }, { key: 't', label: 'Type', cell: (r) => label(r.type) }, { key: 'd', label: 'Debit', right: true, cell: (r) => figure(r.debit, true) }, { key: 'k', label: 'Credit', right: true, cell: (r) => figure(r.credit, true) }]} footer={<tr><td colSpan={3} className="py-3">Total</td><td className="nums px-2 text-right">{figure(tb.data.totals.debit)}</td><td className="nums pl-2 text-right">{figure(tb.data.totals.credit)}</td></tr>} />}
        </>) : led.error ? <Failed error={led.error} retry={() => void led.refetch()} /> : !d ? <Loading rows={10} /> : <>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3"><h2 className="font-semibold">{d.account.code} {d.account.name}</h2><p className="text-sm">Closing balance <b className="nums font-semibold">{money(d.closing)}</b></p></div>
          {!d.rows.length && <Alert tone="info" className="mb-3">No postings in this period.</Alert>}
          <MiniTable caption={`${d.account.name} postings`} rows={d.rows} keyOf={(r) => r.id} columns={[{ key: 'd', label: 'Date', cell: (r) => <span className="whitespace-nowrap">{date(r.date)}</span> }, { key: 'e', label: 'Entry', cell: (r) => <Link className="whitespace-nowrap hover:underline" href={`/accounting/journals/${r.entryId}`}>{r.number}</Link> }, { key: 't', label: 'Description', cell: (r) => r.description }, { key: 'r', label: 'Reference', cell: (r) => r.reference ?? '' }, { key: 'dr', label: 'Debit', right: true, cell: (r) => figure(r.debit, true) }, { key: 'cr', label: 'Credit', right: true, cell: (r) => figure(r.credit, true) }, { key: 'b', label: 'Balance', right: true, cell: (r) => figure(r.balance) }]}
            footer={<tr><td colSpan={4} className="py-3">Opening balance {figure(d.opening)}. Movement for the period</td><td className="nums px-2 text-right">{figure(d.totals.debit)}</td><td className="nums px-2 text-right">{figure(d.totals.credit)}</td><td className="nums pl-2 text-right">{figure(d.closing)}</td></tr>} />
          {meta && meta.pageCount > 1 && <nav aria-label="Pages" className="mt-4 flex items-center justify-end gap-2 text-xs text-muted-foreground"><Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={page <= 1} onClick={() => set({ page: String(page - 1) })}><ChevronLeft /></Button>Page {meta.page} of {meta.pageCount}<Button variant="outline" size="icon-sm" aria-label="Next page" disabled={page >= meta.pageCount} onClick={() => set({ page: String(page + 1) })}><ChevronRight /></Button></nav>}
        </>}
      </Panel>
    </>
  );
}
