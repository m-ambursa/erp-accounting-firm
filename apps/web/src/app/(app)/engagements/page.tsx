'use client';
import { E, engagementSchema } from '@ap/shared';
import { useRouter } from 'next/navigation';
import { PageHeader, Pill } from '@/components/app/bits';
import { DataTable, type Column } from '@/components/app/data-table';
import { FormDialog, opts } from '@/components/app/form';
import { useUser } from '@/lib/auth';
import { date, label, money, person, today } from '@/lib/format';
import type { Engagement } from '@/lib/types';
import { engagementFields } from './form';

export default function Engagements() {
  const { can } = useUser(); const router = useRouter(); const fees = can('engagements.financials');
  const add = can('engagements.write') && <FormDialog<Engagement> wide add="New engagement" title="New engagement" schema={engagementSchema} fields={engagementFields(fees)} values={{ status: 'PLANNED', startDate: today() }} submit={{ path: '/engagements', success: 'Engagement created' }} onDone={(e) => router.push(`/engagements/${e.id}`)} />;
  const columns: Column<Engagement>[] = [
    { key: 'name', label: 'Engagement', sort: 'name', cell: (e) => e.name }, { key: 'client', label: 'Client', sort: 'client.name', cell: (e) => e.client.name }, { key: 'service', label: 'Service', cell: (e) => label(e.serviceType) }, { key: 'partner', label: 'Partner', cell: (e) => person(e.partner) },
    { key: 'tasks', label: 'Tasks', right: true, cell: (e) => `${e.tasksDone} / ${e._count.tasks}` }, { key: 'end', label: 'Ends', sort: 'endDate', cell: (e) => date(e.endDate) },
    ...(fees ? [{ key: 'fee', label: 'Fee', sort: 'feeAmount', right: true, cell: (e: Engagement) => money(e.feeAmount) }] : []), { key: 'status', label: 'Status', sort: 'status', cell: (e) => <Pill value={e.status} /> },
  ];
  return (
    <>
      <PageHeader title="Engagements" description="Client work, with its team, plan, time and budget." actions={add} />
      <div className="card p-5 md:p-6"><DataTable<Engagement> path="/engagements" caption="Engagements" search="Name, code or client" href={(e) => `/engagements/${e.id}`} columns={columns}
        filters={[{ key: 'status', label: 'Status', options: opts(E.engagementStatus) }, { key: 'serviceType', label: 'Service', options: opts(E.serviceType) }, { key: 'clientId', label: 'Client', source: 'clients' }]} empty={{ title: 'No engagements', body: can('engagements.write') ? 'Create one to plan work and record time.' : 'You have not been added to an engagement yet.', action: add }} /></div>
    </>
  );
}
