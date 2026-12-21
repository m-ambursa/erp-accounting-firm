'use client';
import { E, paymentSchema, reverseSchema } from '@ap/shared';
import { useState } from 'react';
import { PageHeader, Pill } from '@/components/app/bits';
import { DataTable } from '@/components/app/data-table';
import { FormDialog, opts } from '@/components/app/form';
import { paymentFields, reverseFields } from '@/components/app/money-fields';
import { useUser } from '@/lib/auth';
import { date, label, money, today } from '@/lib/format';
import { useDownload, usePage } from '@/lib/hooks';
import type { Invoice, Payment } from '@/lib/types';

export default function Payments() {
  const { can } = useUser(); const [reverse, setReverse] = useState<Payment | null>(null); const dl = useDownload(); const write = can('payments.record');
  const open = usePage<Invoice>(write ? '/invoices' : null, { status: 'OPEN', pageSize: 100, sort: 'dueDate', order: 'asc' });
  const add = write && <FormDialog add="Record payment" title="Record a payment" schema={paymentSchema} values={{ date: today(), method: 'BANK_TRANSFER', whtAmount: '0' }} submit={{ path: '/payments', success: 'Payment recorded' }}
    fields={[{ name: 'invoiceId', label: 'Invoice', type: 'combo', required: true, wide: true, options: open.data?.data.map((i) => ({ value: i.id, label: `${i.number}, ${i.client.name}`, hint: `${money(i.balance)} outstanding` })) ?? [], onPick: (v, f) => { const i = open.data?.data.find((x) => x.id === v); if (i) f.setValue('amount', i.balance); }, help: 'Lists the 100 oldest unpaid. For others, open the invoice.' }, ...paymentFields]} />;
  return (
    <>
      <PageHeader title="Payments" description="Money received from clients, with receipts." actions={add} />
      <div className="card p-5 md:p-6"><DataTable<Payment> path="/payments" caption="Payments" search="Receipt, reference or client"
        filters={[{ key: 'clientId', label: 'Client', source: 'clients' }, { key: 'method', label: 'Method', options: opts(E.paymentMethod) }, { key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }]}
        columns={[{ key: 'n', label: 'Receipt', sort: 'number', cell: (p) => p.number }, { key: 'd', label: 'Date', sort: 'date', cell: (p) => date(p.date) }, { key: 'c', label: 'Client', sort: 'client.name', cell: (p) => p.client.name }, { key: 'i', label: 'Invoice', cell: (p) => p.invoice?.number ?? '—' }, { key: 'm', label: 'Method', sort: 'method', cell: (p) => label(p.method) }, { key: 'r', label: 'Reference', cell: (p) => p.reference ?? '—' }, { key: 'a', label: 'Received', sort: 'amount', right: true, cell: (p) => money(p.amount) }, { key: 'w', label: 'Withheld', right: true, cell: (p) => (Number(p.whtAmount) ? money(p.whtAmount) : '—') }, { key: 's', label: 'Status', cell: (p) => (p.reversedAt ? <Pill value="REVERSED" /> : <Pill value="RECEIVED" tone="good" />) }]}
        actions={(p) => [{ label: 'Download receipt', run: () => void dl.run(`/payments/${p.id}/receipt`) }, ...(write && !p.reversedAt ? [{ label: 'Reverse', danger: true, run: () => setReverse(p) }] : [])]} empty={{ title: 'No payments yet', action: add }} /></div>
      {reverse && <FormDialog open onOpenChange={() => setReverse(null)} title={`Reverse ${reverse.number}`} description="Use this for a bounced or misposted payment. The invoice becomes unpaid again and the ledger entry is reversed." schema={reverseSchema} fields={reverseFields} values={{ date: today() }} submitLabel="Reverse payment" submit={{ path: `/payments/${reverse.id}/reverse`, success: 'Payment reversed' }} />}
    </>
  );
}
