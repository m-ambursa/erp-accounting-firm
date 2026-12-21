'use client';
import { reconcileSchema } from '@ap/shared';
import { FileUp, Link2, Wand2 } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useRef, useState } from 'react';
import { Alert, Empty, Load, PageHeader, Panel, useConfirm } from '@/components/app/bits';
import { MiniTable } from '@/components/app/data-table';
import { FormDialog } from '@/components/app/form';
import { PageTabs } from '@/components/app/tabs';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useUser } from '@/lib/auth';
import { date, figure, money, today } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import { parseStatement, type Parsed } from '@/lib/statement';
import type { StatementLine, Workspace } from '@/lib/types';
import { cn } from '@/lib/utils';

function Import({ base }: { base: string }) {
  const [open, setOpen] = useState(false); const [parsed, setParsed] = useState<Parsed | null>(null); const [name, setName] = useState(''); const input = useRef<HTMLInputElement>(null);
  const send = useSend<{ imported: number; skipped: number }>((r) => `${r.imported} lines imported${r.skipped ? `, ${r.skipped} already there` : ''}`);
  const read = async (f?: File) => { if (!f) return; setName(f.name); setParsed(f.size > 5e6 ? { lines: [], problems: ['The file is larger than 5 MB.'] } : parseStatement(await f.text())); };
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setParsed(null); }}><DialogTrigger asChild><Button variant="outline"><FileUp />Import statement</Button></DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Import a bank statement</DialogTitle><DialogDescription>A CSV file with a date, a description, and either one amount column or separate debit and credit columns. Lines already imported are skipped.</DialogDescription></DialogHeader>
        <input ref={input} type="file" accept=".csv,text/csv" aria-label="Statement file" className="sr-only" onChange={(e) => void read(e.target.files?.[0])} /><div className="flex items-center gap-3"><Button variant="outline" onClick={() => input.current?.click()}>Choose CSV file</Button><span className="truncate text-sm text-muted-foreground">{name}</span></div>
        {parsed && parsed.problems.length > 0 && <Alert tone="bad"><p className="font-medium">{parsed.lines.length ? 'Some rows cannot be read and will be left out:' : 'This file cannot be imported:'}</p><ul className="mt-1 list-inside list-disc">{parsed.problems.slice(0, 5).map((p) => <li key={p}>{p}</li>)}</ul>{parsed.problems.length > 5 && <p>and {parsed.problems.length - 5} more</p>}</Alert>}
        {!!parsed?.lines.length && <><div className="max-h-64 overflow-y-auto"><MiniTable caption="Lines found" rows={parsed.lines.slice(0, 50)} keyOf={(_, i) => String(i)} columns={[{ key: 'd', label: 'Date', cell: (l) => date(l.date) }, { key: 't', label: 'Description', cell: (l) => l.description }, { key: 'a', label: 'Amount', right: true, cell: (l) => figure(l.amount) }]} /></div><div className="flex items-center justify-between gap-3"><p className="text-sm text-muted-foreground">{parsed.lines.length} {parsed.lines.length === 1 ? "line" : "lines"}, net {money(parsed.lines.reduce((s, l) => s + l.amount, 0))}</p><Button disabled={send.isPending || parsed.lines.length > 5000} onClick={() => send.mutate({ path: `${base}/import`, body: { lines: parsed.lines } }, { onSuccess: () => { setOpen(false); setParsed(null); } })}>Import</Button></div></>}
      </DialogContent></Dialog>
  );
}
function Match({ w, base, edit }: { w: Workspace; base: string; edit: boolean }) {
  const [s, setS] = useState<string | null>(null); const [l, setL] = useState<string | null>(null); const send = useSend('Matched');
  const sa = w.statement.find((x) => x.id === s)?.amount; const la = w.ledger.find((x) => x.id === l)?.amount; const equal = sa !== undefined && la !== undefined && Number(sa) === Number(la);
  const row = (on: boolean, off: boolean) => cn('flex w-full items-center gap-3 rounded-2xl bg-strip px-4 py-3 text-left text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', edit && 'hover:bg-accent', on && 'ring-2 ring-primary', off && 'opacity-40');
  const Column = ({ title, empty, items, chosen, pick, other }: { title: string; empty: string; items: { id: string; date: string; text: string; sub: string | null; amount: string }[]; chosen: string | null; pick: (id: string | null) => void; other?: string }) => (
    <Panel title={title} description={`${items.length} open, ${money(items.reduce((a, x) => a + Number(x.amount), 0))}`}>{!items.length ? <Empty title={empty} className="py-8" /> : <ul className="max-h-[30rem] space-y-1 overflow-y-auto p-0.5">{items.map((x) => <li key={x.id}><button disabled={!edit} aria-pressed={chosen === x.id} onClick={() => pick(chosen === x.id ? null : x.id)} className={row(chosen === x.id, other !== undefined && Number(other) !== Number(x.amount))}><span className="min-w-0 flex-1"><span className="block truncate">{x.text}</span><span className="text-xs text-muted-foreground">{date(x.date)}{x.sub ? `, ${x.sub}` : ''}</span></span><span className="nums font-medium">{figure(x.amount)}</span></button></li>)}</ul>}</Panel>);
  return (
    <div className="space-y-4">
      {edit && <div className="card flex flex-wrap items-center justify-between gap-3 px-5 py-4"><p className="text-sm text-muted-foreground" role="status">{s && l ? (equal ? 'The amounts agree.' : 'The amounts differ, so these cannot be matched.') : 'Pick a statement line and the ledger entry it belongs to.'}</p><Button disabled={!equal || send.isPending} onClick={() => send.mutate({ path: `${base}/match`, body: { statementLineId: s, journalLineId: l } }, { onSuccess: () => { setS(null); setL(null); } })}><Link2 />Match</Button></div>}
      <div className="grid gap-5 lg:grid-cols-2">{Column({ title: 'On the statement, not in the books', empty: 'Every statement line is matched', items: w.statement.map((x) => ({ id: x.id, date: x.date, text: x.description, sub: x.reference, amount: x.amount })), chosen: s, pick: setS, other: la })}{Column({ title: 'In the books, not on the statement', empty: 'Every ledger entry is matched', items: w.ledger.map((x) => ({ id: x.id, date: x.date, text: x.description, sub: x.number, amount: x.amount })), chosen: l, pick: setL, other: sa })}</div>
    </div>
  );
}
export default function BankPage() {
  const { id } = useParams<{ id: string }>(); const { can } = useUser(); const base = `/accounting/banks/${id}`; const r = useGet<Workspace>(`${base}/reconciliation`); const edit = can('accounting.reconcile'); const confirm = useConfirm(); const auto = useSend<{ matched: number }>((x) => (x.matched ? `${x.matched} lines matched` : 'No certain matches found')); const undo = useSend('Match removed');
  const unmatch = (x: StatementLine) => void confirm({ title: 'Remove this match?', body: `${x.description}, ${figure(x.amount)}`, action: 'Remove' }).then((ok) => ok && undo.mutate({ method: 'DELETE', path: `${base}/match/${x.id}` }));
  return (
    <Load of={r} card>{(w) => (
      <>
        <PageHeader title={w.bank.accountName} back={{ href: '/accounting/banks', label: 'Bank accounts' }} description={`${w.bank.bankName} · ${w.bank.accountNumber} · ledger ${w.bank.account.code}`} actions={edit && <><Import base={base} /><Button variant="outline" disabled={!w.statement.length || auto.isPending} onClick={() => auto.mutate({ path: `${base}/auto-match` })}><Wand2 />Match automatically</Button><FormDialog title="Complete a reconciliation" description="Every statement line up to this date must be matched, and the closing balance must agree with the books. Reconciled lines are then locked." trigger={<Button>Reconcile</Button>} schema={reconcileSchema} values={{ statementDate: today() }} fields={[{ name: 'statementDate', label: 'Statement date', type: 'date', required: true }, { name: 'statementBalance', label: 'Closing balance on the statement', type: 'money', required: true }]} submitLabel="Reconcile" submit={{ path: `${base}/reconcile`, success: 'Account reconciled' }} /></>} />
        <PageTabs label="Reconciliation" tabs={[
          { key: 'match', label: 'To match', count: w.statement.length, content: <Match w={w} base={base} edit={edit} /> },
          { key: 'matched', label: 'Matched', count: w.matched.length, content: <Panel description="Matched since the last reconciliation." title="Matched lines">{!w.matched.length ? <Empty title="Nothing matched yet" /> : <MiniTable caption="Matched lines" rows={w.matched} keyOf={(x) => x.id} columns={[{ key: 'd', label: 'Date', cell: (x) => date(x.date) }, { key: 's', label: 'Statement', cell: (x) => x.description }, { key: 'l', label: 'Ledger', cell: (x) => x.journalLine && `${x.journalLine.entry.number}, ${x.journalLine.entry.description}` }, { key: 'a', label: 'Amount', right: true, cell: (x) => figure(x.amount) }, ...(edit ? [{ key: 'u', label: '', right: true, cell: (x: StatementLine) => <Button size="sm" variant="ghost" onClick={() => unmatch(x)}>Unmatch</Button> }] : [])]} />}</Panel> },
          { key: 'history', label: 'History', content: <Panel>{!w.history.length ? <Empty title="Never reconciled" /> : <MiniTable caption="Reconciliation history" rows={w.history} keyOf={(h) => h.id} columns={[{ key: 'd', label: 'Statement date', cell: (h) => date(h.statementDate) }, { key: 's', label: 'Statement balance', right: true, cell: (h) => figure(h.statementBalance) }, { key: 'o', label: 'Not yet on statement', right: true, cell: (h) => figure(h.outstanding) }, { key: 'l', label: 'Ledger balance', right: true, cell: (h) => figure(h.ledgerBalance) }, { key: 'c', label: 'Completed', right: true, cell: (h) => date(h.completedAt) }]} />}</Panel> },
        ]} />
      </>)}</Load>
  );
}
