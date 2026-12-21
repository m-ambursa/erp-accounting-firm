'use client';
import { auditSchema, E } from '@ap/shared';
import { useRouter } from 'next/navigation';
import { PageHeader, Pill } from '@/components/app/bits';
import { DataTable } from '@/components/app/data-table';
import { FormDialog, opts } from '@/components/app/form';
import { useUser } from '@/lib/auth';
import { date } from '@/lib/format';
import type { AuditRow } from '@/lib/types';

export default function Audits() {
  const { can } = useUser(); const router = useRouter();
  const add = can('audit.write') && <FormDialog<{ id: string }> add="New audit file" title="New audit file" description="Opens planning, checklist and working papers for an audit engagement." schema={auditSchema} values={{ framework: 'IFRS' }} submit={{ path: '/audits', success: 'Audit file opened' }} onDone={(a) => router.push(`/audit/${a.id}`)} fields={[{ name: 'engagementId', label: 'Audit engagement', type: 'combo', source: 'engagements', filter: (e) => e.serviceType === 'AUDIT', required: true, wide: true }, { name: 'framework', label: 'Reporting framework', required: true }, { name: 'periodEnd', label: 'Period end', type: 'date', required: true }]} />;
  return (
    <>
      <PageHeader title="Audit and assurance" description="Audit files from planning to completion." actions={add} />
      <div className="card p-5 md:p-6"><DataTable<AuditRow> path="/audits" caption="Audits" search="Client or engagement" href={(a) => `/audit/${a.id}`} filters={[{ key: 'stage', label: 'Stage', options: opts(E.auditStage) }]}
        columns={[{ key: 'e', label: 'Engagement', cell: (a) => a.engagement.name }, { key: 'c', label: 'Client', cell: (a) => a.engagement.client.name }, { key: 'p', label: 'Period end', cell: (a) => date(a.periodEnd) }, { key: 'l', label: 'Checklist', right: true, cell: (a) => `${a.checklistDone} / ${a.checklistTotal}` }, { key: 'w', label: 'Papers approved', right: true, cell: (a) => `${a.papersApproved} / ${a.papersTotal}` }, { key: 'f', label: 'Open findings', right: true, cell: (a) => a.openFindings }, { key: 'd', label: 'Deadline', cell: (a) => date(a.engagement.endDate) }, { key: 's', label: 'Stage', cell: (a) => <Pill value={a.stage} /> }]} empty={{ title: 'No audits', body: 'Audit files open from an audit engagement.', action: add }} /></div>
    </>
  );
}
