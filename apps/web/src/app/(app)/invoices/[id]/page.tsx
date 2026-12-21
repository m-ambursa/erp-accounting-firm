'use client';
import { creditNoteSchema, paymentSchema, reverseSchema } from '@ap/shared';
import { Download } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Empty, Facts, Figure, Figures, Load, PageHeader, Panel, Pill, useConfirm } from '@/components/app/bits';
import { MiniTable } from '@/components/app/data-table';
import { paymentFields, reverseFields } from '@/components/app/money-fields';
import { FormDialog } from '@/components/app/form';
import { Button } from '@/components/ui/button';
import { useUser } from '@/lib/auth';
import { date, daysUntil, dueIn, figure, label, money, num, today } from '@/lib/format';
import { useDownload, useGet, useSend } from '@/lib/hooks';
import type { InvoiceDetail } from '@/lib/types';

export default function InvoicePage() {
  const { id } = useParams<{ id: string }>(); const { can } = useUser(); const router = useRouter(); const r = useGet<InvoiceDetail>(`/invoices/${id}`); const dl = useDownload(); const confirm = useConfirm(); const issue = useSend<{ number: string }>((x) => `Issued as ${x.number}`); const remove = useSend('Draft deleted');
  return (
    <Load of={r} card>{(i) => {
      const draft = i.status === 'DRAFT'; const open = i.status === 'ISSUED' || i.status === 'PARTIALLY_PAID'; const late = open && daysUntil(i.dueDate) < 0; const untouched = i.status === 'ISSUED' && Number(i.amountPaid) === 0 && Number(i.amountCredited) === 0;
      return (
        <>
          <PageHeader title={draft ? 'Draft invoice' : i.number} badge={<Pill value={late ? 'OVERDUE' : i.status} />} back={{ href: '/invoices', label: 'Invoices' }} description={<><Link href={`/clients/${i.client.id}`} className="hover:underline">{i.client.name}</Link>{i.engagement && <> · <Link href={`/engagements/${i.engagement.id}`} className="hover:underline">{i.engagement.name}</Link></>}</>}
            actions={<>
              <Button variant="outline" disabled={dl.busy} onClick={() => void dl.run(`/invoices/${id}/pdf`)}><Download />PDF</Button>
              {draft && can('invoices.write') && <><Button variant="outline" onClick={() => void confirm({ title: 'Delete this draft?', body: 'Time added to it becomes unbilled again.', action: 'Delete', danger: true }).then((ok) => { if (ok) remove.mutate({ method: 'DELETE', path: `/invoices/${id}` }, { onSuccess: () => router.push('/invoices') }); })}>Delete</Button><Button variant="outline" asChild><Link href={`/invoices/${id}/edit`}>Edit</Link></Button></>}
              {draft && can('invoices.issue') && <Button disabled={issue.isPending} onClick={() => void confirm({ title: `Issue this invoice for ${money(i.total)}?`, body: 'It gets its final number and is posted to the ledger. After that it can only be corrected with a credit note.', action: 'Issue' }).then((ok) => ok && issue.mutate({ path: `/invoices/${id}/issue` }))}>Issue</Button>}
              {untouched && can('invoices.issue') && <FormDialog title={`Void ${i.number}`} description="Use this only when the invoice should never have been raised. The ledger entry is reversed." trigger={<Button variant="outline">Void</Button>} schema={reverseSchema} fields={reverseFields} values={{ date: today() }} submitLabel="Void invoice" submit={{ path: `/invoices/${id}/void`, success: 'Invoice voided' }} />}
              {open && can('invoices.issue') && <FormDialog title="Raise a credit note" description={`Up to ${money(i.balance)}, including VAT.`} trigger={<Button variant="outline">Credit note</Button>} schema={creditNoteSchema} values={{ date: today() }} fields={[{ name: 'date', label: 'Date', type: 'date', required: true }, { name: 'amount', label: 'Amount including VAT', type: 'money', required: true }, { name: 'reason', label: 'Reason', type: 'textarea', rows: 2, required: true }]} submit={{ path: `/invoices/${id}/credit-notes`, success: 'Credit note raised' }} />}
              {open && can('payments.record') && <FormDialog title="Record a payment" description={`${money(i.balance)} is outstanding.`} trigger={<Button>Record payment</Button>} schema={paymentSchema} fields={paymentFields} values={{ invoiceId: id, date: today(), amount: i.balance, whtAmount: '0', method: 'BANK_TRANSFER' }} submit={{ path: '/payments', success: 'Payment recorded' }} />}
            </>} />
          <Figures><Figure label="Total" value={money(i.total)} note={`Issued ${date(i.issueDate)}`} /><Figure label="Paid and withheld" value={money(i.amountPaid)} /><Figure label="Credited" value={money(i.amountCredited)} /><Figure label="Balance" value={money(i.balance)} tone={late ? 'bad' : undefined} note={open ? `Due ${date(i.dueDate)}, ${dueIn(i.dueDate).toLowerCase()}` : `Due ${date(i.dueDate)}`} /></Figures>
          <div className="grid gap-5 xl:grid-cols-3">
            <Panel title="Lines" className="xl:col-span-2">
              <MiniTable caption="Invoice lines" rows={i.items} keyOf={(x) => x.id} columns={[{ key: 'd', label: 'Description', cell: (x) => x.description }, { key: 'q', label: 'Quantity', right: true, cell: (x) => num(x.quantity) }, { key: 'u', label: 'Unit price', right: true, cell: (x) => figure(x.unitPrice) }, { key: 'p', label: 'Discount', right: true, cell: (x) => (Number(x.discountPct) ? `${num(x.discountPct)}%` : '') }, { key: 't', label: 'VAT', right: true, cell: (x) => `${num(x.taxRate)}%` }, { key: 'n', label: 'Net', right: true, cell: (x) => figure(x.netAmount) }]} />
              <dl className="nums mt-4 ml-auto max-w-64 space-y-1.5 text-sm">{([['Subtotal', i.subtotal], ...(Number(i.discountTotal) ? [['Discount', `-${i.discountTotal}`]] : []), ['VAT', i.taxTotal]] as [string, string][]).map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-muted-foreground">{k}</dt><dd>{figure(v)}</dd></div>)}<div className="flex justify-between border-t pt-2 font-semibold"><dt>Total</dt><dd>{money(i.total)}</dd></div></dl>
              {i.notes && <p className="mt-4 border-t pt-4 text-sm whitespace-pre-wrap text-muted-foreground">{i.notes}</p>}
            </Panel>
            <Panel title="Billing details"><Facts className="sm:grid-cols-1" items={[['Billed to', i.client.name], ['Address', i.client.billingAddress ?? i.client.address], ['Email', i.client.billingEmail ?? i.client.email], ['TIN', i.client.tin], ['Ledger entry', i.journalEntryId ? can('accounting.read') ? <Link key="j" className="underline underline-offset-4" href={`/accounting/journals/${i.journalEntryId}`}>View the entry</Link> : 'Posted' : 'Not posted']]} /></Panel>
            <Panel title="Payments" className="xl:col-span-2">{!i.payments.length ? <Empty title="No payments" className="py-6" /> : <MiniTable caption="Payments" rows={i.payments} keyOf={(p) => p.id} columns={[{ key: 'n', label: 'Receipt', cell: (p) => p.number }, { key: 'd', label: 'Date', cell: (p) => date(p.date) }, { key: 'm', label: 'Method', cell: (p) => label(p.method) }, { key: 'a', label: 'Received', right: true, cell: (p) => figure(p.amount) }, { key: 'w', label: 'Withheld', right: true, cell: (p) => figure(p.whtAmount, true) }, { key: 's', label: '', right: true, cell: (p) => (p.reversedAt ? <Pill value="REVERSED" /> : <Button size="sm" variant="ghost" disabled={dl.busy} onClick={() => void dl.run(`/payments/${p.id}/receipt`)}>Receipt</Button>) }]} />}</Panel>
            <Panel title="Credit notes">{!i.creditNotes.length ? <Empty title="No credit notes" className="py-6" /> : <ul className="space-y-1">{i.creditNotes.map((c) => <li key={c.id} className="flex items-center justify-between gap-3 rounded-2xl bg-strip px-4 py-3 text-sm"><div className="min-w-0"><p className="font-medium">{c.number}, {money(c.amount)}</p><p className="text-xs text-muted-foreground">{date(c.date)}, {c.reason}</p></div><Button size="sm" variant="ghost" disabled={dl.busy} onClick={() => void dl.run(`/credit-notes/${c.id}/pdf`)}>PDF</Button></li>)}</ul>}</Panel>
          </div>
        </>);
    }}</Load>
  );
}
