'use client';
import { E, recurringSchema } from '@ap/shared';
import { useState } from 'react';
import { Load, PageHeader, Pill } from '@/components/app/bits';
import { DataTable } from '@/components/app/data-table';
import { opts, RecordForm } from '@/components/app/form';
import { LineItems, netOf, SaleTotals } from '@/components/app/lines';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useUser } from '@/lib/auth';
import { addDays, date, label, today } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { Recurring } from '@/lib/types';
import { saleColumns, useSaleFields } from '../invoice-form';

function Editor({ item, onClose }: { item: Recurring | null; onClose: () => void }) {
  const defaults = useGet<{ taxRate: number }>('/invoices/defaults');
  const fields = useSaleFields([{ name: 'name', label: 'Name', required: true }, { name: 'frequency', label: 'Repeats', type: 'select', options: opts(E.frequency), required: true }, { name: 'nextRunDate', label: 'Next invoice date', type: 'date', required: true, help: 'Between the 1st and 28th.' }, { name: 'endDate', label: 'Stop after', type: 'date' }, { name: 'autoIssue', label: 'Issue automatically', type: 'switch', help: 'Otherwise each invoice waits as a draft for review.' }, { name: 'notes', label: 'Notes on the invoice', type: 'textarea', rows: 2 }]);
  const start = addDays(today(), 1); const next = Number(start.slice(8)) > 28 ? `${addDays(start, 5).slice(0, 7)}-01` : start;
  return (
    <Dialog open onOpenChange={onClose}><DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-4xl"><DialogHeader><DialogTitle>{item ? 'Edit recurring invoice' : 'New recurring invoice'}</DialogTitle><DialogDescription>Invoices are prepared on schedule from these lines.</DialogDescription></DialogHeader>
      <Load of={defaults}>{({ taxRate }) => { const blank = { description: '', quantity: '1', unitPrice: '', discountPct: '0', taxRate: String(taxRate) }; return <RecordForm schema={recurringSchema} fields={fields} onCancel={onClose} onDone={onClose} submit={item ? { method: 'PUT', path: `/recurring-invoices/${item.id}`, success: 'Schedule saved' } : { path: '/recurring-invoices', success: 'Schedule created' }} values={item ?? { frequency: 'MONTHLY', nextRunDate: next, items: [blank] }}><LineItems name="items" columns={saleColumns} blank={blank} amountOf={netOf}><SaleTotals /></LineItems></RecordForm>; }}</Load>
    </DialogContent></Dialog>
  );
}
export default function RecurringInvoices() {
  const { can } = useUser(); const [edit, setEdit] = useState<Recurring | 'new' | null>(null); const send = useSend('Schedule updated'); const write = can('invoices.write'); const add = write && <Button onClick={() => setEdit('new')}>New schedule</Button>;
  return (
    <>
      <PageHeader title="Recurring invoices" description="Retainers and other fees billed on a schedule." actions={add} />
      <div className="card p-5 md:p-6"><DataTable<Recurring> path="/recurring-invoices" caption="Recurring invoices" search="Name or client"
        columns={[{ key: 'n', label: 'Name', cell: (r) => r.name }, { key: 'c', label: 'Client', cell: (r) => r.client.name }, { key: 'f', label: 'Repeats', cell: (r) => label(r.frequency) }, { key: 'd', label: 'Next invoice', cell: (r) => (r.isActive ? date(r.nextRunDate) : '—') }, { key: 'e', label: 'Ends', cell: (r) => date(r.endDate) }, { key: 'a', label: 'Issued', cell: (r) => (r.autoIssue ? 'Automatically' : 'After review') }, { key: 'k', label: 'Raised so far', right: true, cell: (r) => r._count.invoices }, { key: 's', label: 'Status', cell: (r) => <Pill value={r.isActive ? 'ACTIVE' : 'PAUSED'} /> }]}
        actions={write ? (r) => [{ label: 'Edit', run: () => setEdit(r) }, { label: r.isActive ? 'Pause' : 'Resume', run: () => send.mutate({ path: `/recurring-invoices/${r.id}/toggle` }) }] : undefined} empty={{ title: 'No recurring invoices', action: add }} /></div>
      {edit && <Editor item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}
