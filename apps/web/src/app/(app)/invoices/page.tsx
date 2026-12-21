'use client';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { PageHeader, Pill } from '@/components/app/bits';
import { DataTable } from '@/components/app/data-table';
import { opts } from '@/components/app/form';
import { Button } from '@/components/ui/button';
import { useUser } from '@/lib/auth';
import { date, daysUntil, money } from '@/lib/format';
import type { Invoice } from '@/lib/types';

const late = (i: Invoice) => (i.status === 'ISSUED' || i.status === 'PARTIALLY_PAID') && daysUntil(i.dueDate) < 0;
export default function Invoices() {
  const { can } = useUser(); const add = can('invoices.write') && <Button asChild><Link href="/invoices/new"><Plus />New invoice</Link></Button>;
  return (
    <>
      <PageHeader title="Invoices" description="Bills to clients, from draft to paid." actions={add} />
      <div className="card p-5 md:p-6"><DataTable<Invoice> path="/invoices" caption="Invoices" search="Number or client" href={(i) => `/invoices/${i.id}`}
        filters={[{ key: 'status', label: 'Status', options: [{ value: 'OPEN', label: 'All unpaid' }, { value: 'OVERDUE', label: 'Overdue' }, ...opts(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID'])] }, { key: 'clientId', label: 'Client', source: 'clients' }, { key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }]}
        columns={[{ key: 'number', label: 'Invoice', sort: 'number', cell: (i) => i.number }, { key: 'client', label: 'Client', sort: 'client.name', cell: (i) => i.client.name }, { key: 'issue', label: 'Issued', sort: 'issueDate', cell: (i) => date(i.issueDate) }, { key: 'due', label: 'Due', sort: 'dueDate', cell: (i) => date(i.dueDate) }, { key: 'total', label: 'Total', sort: 'total', right: true, cell: (i) => money(i.total) }, { key: 'balance', label: 'Balance', sort: 'balance', right: true, cell: (i) => money(i.balance) }, { key: 'status', label: 'Status', sort: 'status', cell: (i) => (late(i) ? <Pill value="OVERDUE" /> : <Pill value={i.status} />) }]}
        empty={{ title: 'No invoices yet', body: 'Create an invoice from agreed fees or approved time.', action: add }} /></div>
    </>
  );
}
