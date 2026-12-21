'use client';
import { E, generateCalendarSchema, taxRecordSchema } from '@ap/shared';
import { useRouter } from 'next/navigation';
import { PageHeader, Pill } from '@/components/app/bits';
import { DataTable } from '@/components/app/data-table';
import { FormDialog, opts } from '@/components/app/form';
import { Button } from '@/components/ui/button';
import { useUser } from '@/lib/auth';
import { date, label, money, person, today } from '@/lib/format';
import { useGet } from '@/lib/hooks';
import type { Obligation, TaxRecord } from '@/lib/types';

export default function Tax() {
  const { can } = useUser(); const router = useRouter(); const write = can('tax.write'); const ob = useGet<Obligation[]>(write ? '/tax/obligations' : null);
  const add = write && <FormDialog<TaxRecord> wide add="New return" title="New tax return" schema={taxRecordSchema} submit={{ path: '/tax/records', success: 'Return created' }} onDone={(t) => router.push(`/tax/${t.id}`)}
    fields={[{ name: 'clientId', label: 'Client', type: 'combo', source: 'clients', required: true }, { name: 'taxType', label: 'Tax', type: 'select', options: opts(E.taxType), required: true }, { name: 'period', label: 'Period name', required: true, placeholder: '2026 or Mar 2026' }, { name: 'dueDate', label: 'Due', type: 'date', help: 'Left empty, it follows the filing calendar.' }, { name: 'periodStart', label: 'Period starts', type: 'date', required: true }, { name: 'periodEnd', label: 'Period ends', type: 'date', required: true }, { name: 'preparerId', label: 'Preparer', type: 'combo', source: 'users' }, ...(can('engagements.read') ? [{ name: 'engagementId', label: 'Engagement', type: 'combo' as const, source: 'engagements' as const }] : []), { name: 'notes', label: 'Notes', type: 'textarea', rows: 2 }]} />;
  return (
    <>
      <PageHeader title="Tax returns" description="Deadlines, computations, filings and payments for each client." actions={<>{write && <FormDialog<{ created: number }> title="Create a year of returns" description="Adds each return in the filing calendar for one client. Returns that exist already are skipped." trigger={<Button variant="outline">Create year</Button>} schema={generateCalendarSchema} values={{ year: Number(today().slice(0, 4)) }} submitLabel="Create returns" submit={{ path: '/tax/records/generate', success: 'Returns created' }} fields={[{ name: 'clientId', label: 'Client', type: 'combo', source: 'clients', required: true }, { name: 'year', label: 'Year', type: 'number', required: true }, { name: 'obligationIds', label: 'Returns', type: 'checks', options: ob.data?.filter((o) => o.isActive).map((o) => ({ value: o.id, label: o.name, hint: label(o.frequency) })) ?? [] }]} />}{add}</>} />
      <div className="card p-5 md:p-6"><DataTable<TaxRecord> path="/tax/records" caption="Tax returns" search="Client, period or reference" href={(t) => `/tax/${t.id}`} filters={[{ key: 'taxType', label: 'Tax', options: opts(E.taxType) }, { key: 'status', label: 'Status', options: [{ value: 'OPEN', label: 'Not filed' }, { value: 'OVERDUE', label: 'Overdue' }, ...opts(E.taxStatus)] }, { key: 'clientId', label: 'Client', source: 'clients' }, { key: 'from', label: 'Due from', type: 'date' }, { key: 'to', label: 'to', type: 'date' }]}
        columns={[{ key: 'c', label: 'Client', sort: 'client.name', cell: (t) => t.client.name }, { key: 't', label: 'Tax', sort: 'taxType', cell: (t) => label(t.taxType) }, { key: 'p', label: 'Period', cell: (t) => t.period }, { key: 'd', label: 'Due', sort: 'dueDate', cell: (t) => date(t.dueDate) }, { key: 'w', label: 'Preparer', cell: (t) => person(t.preparer) }, { key: 'a', label: 'Tax due', sort: 'taxDue', right: true, cell: (t) => money(t.taxDue) }, { key: 's', label: 'Status', sort: 'status', cell: (t) => <Pill value={t.status} /> }, { key: 'k', label: 'Compliance', cell: (t) => <Pill value={t.compliance} tone={t.compliance === 'PAYMENT_DUE' ? 'warn' : undefined} /> }]} empty={{ title: 'No tax returns', body: write ? 'Create a year of returns for a client to fill the calendar.' : undefined, action: add }} /></div>
    </>
  );
}
