'use client';
import { reverseSchema } from '@ap/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Alert, Facts, Load, PageHeader, Panel, Pill, useConfirm } from '@/components/app/bits';
import { MiniTable } from '@/components/app/data-table';
import { FormDialog } from '@/components/app/form';
import { reverseFields } from '@/components/app/money-fields';
import { Button } from '@/components/ui/button';
import { useUser } from '@/lib/auth';
import { date, figure, label, person, stamp, today } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { JournalDetail } from '@/lib/types';

const SOURCE: Record<string, string> = { Invoice: '/invoices/' };
export default function JournalPage() {
  const { id } = useParams<{ id: string }>(); const { user, can } = useUser(); const router = useRouter(); const r = useGet<JournalDetail>(`/accounting/journals/${id}`); const confirm = useConfirm(); const send = useSend('Done'); const post = useSend<{ number: string }>((x) => `Posted as ${x.number}`); const base = `/accounting/journals/${id}`;
  return (
    <Load of={r} card>{(j) => {
      const draft = j.status === 'DRAFT'; const waiting = j.status === 'SUBMITTED'; const posted = j.status === 'POSTED'; const own = j.createdById === user.id; const total = (k: 'debit' | 'credit') => figure(j.lines.reduce((s, l) => s + Number(l[k]), 0));
      return (
        <>
          <PageHeader title={posted ? j.number : 'Draft journal entry'} badge={<Pill value={j.reversedBy ? 'REVERSED' : j.status} />} back={{ href: '/accounting/journals', label: 'Journal entries' }} description={j.description}
            actions={<>
              {draft && can('accounting.write') && <><Button variant="outline" onClick={() => void confirm({ title: 'Delete this draft?', action: 'Delete', body: 'It was never posted, so no balance changes.', danger: true }).then((ok) => { if (ok) send.mutate({ method: 'DELETE', path: base }, { onSuccess: () => router.push('/accounting/journals') }); })}>Delete</Button><Button variant="outline" asChild><Link href={`${base}/edit`}>Edit</Link></Button><Button variant={can('accounting.post') && !own ? 'outline' : 'default'} disabled={send.isPending} onClick={() => send.mutate({ path: `${base}/submit` })}>Send for posting</Button></>}
              {waiting && can('accounting.write') && <Button variant="outline" onClick={() => send.mutate({ path: `${base}/return` })}>Return to draft</Button>}
              {!posted && can('accounting.post') && !own && <Button disabled={post.isPending} onClick={() => void confirm({ title: 'Post this entry?', body: 'It becomes a permanent part of the ledger. It can be reversed, but never edited or deleted.', action: 'Post' }).then((ok) => ok && post.mutate({ path: `${base}/post` }))}>Post</Button>}
              {posted && !j.reversedBy && !j.reversalOf && can('accounting.post') && <FormDialog title={`Reverse ${j.number}`} description="A mirror entry is posted and linked to this one." trigger={<Button variant="outline">Reverse</Button>} schema={reverseSchema} fields={reverseFields} values={{ date: today() }} submitLabel="Reverse entry" submit={{ path: `${base}/reverse`, success: 'Entry reversed' }} />}
            </>} />
          <div className="space-y-5">
            {!posted && own && can('accounting.post') && <Alert tone="info">Someone else has to post this, because you prepared it.</Alert>}
            {j.reversedBy && <Alert>Reversed by <Link className="underline" href={`/accounting/journals/${j.reversedBy.id}`}>{j.reversedBy.number}</Link>.</Alert>}{j.reversalOf && <Alert tone="info">This reverses <Link className="underline" href={`/accounting/journals/${j.reversalOf.id}`}>{j.reversalOf.number}</Link>.</Alert>}
            <Panel><Facts className="lg:grid-cols-4" items={[['Date', date(j.date)], ['Period', `${j.period.name} (${label(j.period.status).toLowerCase()})`], ['Type', label(j.type)], ['Reference', j.reference], ['Prepared by', `${person(j.createdBy)}, ${stamp(j.createdAt)}`], ['Posted by', j.postedBy ? `${person(j.postedBy)}, ${stamp(j.postedAt)}` : 'Not posted'], ['Raised from', j.sourceType && j.sourceId && SOURCE[j.sourceType] ? <Link key="s" className="underline underline-offset-4" href={SOURCE[j.sourceType]! + j.sourceId}>{j.sourceType}</Link> : j.sourceType?.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase() ?? 'Entered by hand']]} /></Panel>
            <Panel title="Lines"><MiniTable caption="Journal lines" rows={j.lines} keyOf={(l) => l.id} columns={[{ key: 'a', label: 'Account', cell: (l) => <Link href={`/accounting/ledger?account=${l.accountId}`} className="hover:underline">{l.account.code} {l.account.name}</Link> }, { key: 'd', label: 'Note', cell: (l) => l.description }, { key: 'dr', label: 'Debit', right: true, cell: (l) => figure(l.debit, true) }, { key: 'cr', label: 'Credit', right: true, cell: (l) => figure(l.credit, true) }]} footer={<tr><td colSpan={2} className="py-3">Total</td><td className="nums px-2 text-right">{total('debit')}</td><td className="nums pl-2 text-right">{total('credit')}</td></tr>} /></Panel>
          </div>
        </>);
    }}</Load>
  );
}
