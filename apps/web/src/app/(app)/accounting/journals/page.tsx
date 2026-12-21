'use client';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { PageHeader, Pill } from '@/components/app/bits';
import { DataTable } from '@/components/app/data-table';
import { opts } from '@/components/app/form';
import { Button } from '@/components/ui/button';
import { useUser } from '@/lib/auth';
import { date, label, money, person } from '@/lib/format';
import type { Journal } from '@/lib/types';

export default function Journals() {
  const { can } = useUser(); const add = can('accounting.write') && <Button asChild><Link href="/accounting/journals/new"><Plus />New entry</Link></Button>;
  return (
    <>
      <PageHeader title="Journal entries" description="Drafts wait for a second person to post them. Posted entries are permanent and corrected by reversal." actions={add} />
      <div className="card p-5 md:p-6"><DataTable<Journal> path="/accounting/journals" caption="Journal entries" search="Number, description or reference" href={(j) => `/accounting/journals/${j.id}`}
        filters={[{ key: 'status', label: 'Status', options: opts(['DRAFT', 'SUBMITTED', 'POSTED']) }, { key: 'type', label: 'Type', options: opts(['GENERAL', 'ADJUSTING', 'SYSTEM', 'REVERSAL', 'CLOSING']) }, { key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }]}
        columns={[{ key: 'n', label: 'Entry', sort: 'number', cell: (j) => j.number }, { key: 'd', label: 'Date', sort: 'date', cell: (j) => date(j.date) }, { key: 't', label: 'Description', className: 'max-w-80', cell: (j) => <span className="line-clamp-2">{j.description}</span> }, { key: 'ty', label: 'Type', sort: 'type', cell: (j) => label(j.type) }, { key: 'by', label: 'Prepared by', cell: (j) => person(j.createdBy) }, { key: 'a', label: 'Amount', right: true, cell: (j) => money(j.amount) }, { key: 's', label: 'Status', sort: 'status', cell: (j) => (j.reversedBy ? <Pill value="REVERSED" /> : <Pill value={j.status} />) }]} empty={{ title: 'No journal entries', action: add }} /></div>
    </>
  );
}
