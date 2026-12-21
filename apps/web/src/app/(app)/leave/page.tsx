'use client';
import { decisionSchema, LEAVE_TYPES, leaveSchema } from '@ap/shared';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { PageHeader, Panel, Pill, useConfirm } from '@/components/app/bits';
import { DataTable, type Column } from '@/components/app/data-table';
import { FormDialog, opts } from '@/components/app/form';
import { Button } from '@/components/ui/button';
import { date, person } from '@/lib/format';
import { useSend } from '@/lib/hooks';
import type { Leave } from '@/lib/types';

const STATUS = [{ key: 'status', label: 'Status', options: opts(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']) }];
const columns: Column<Leave>[] = [{ key: 't', label: 'Type', cell: (l) => l.type }, { key: 'd', label: 'Dates', cell: (l) => `${date(l.startDate)} to ${date(l.endDate)}` }, { key: 'n', label: 'Working days', right: true, cell: (l) => l.days }, { key: 'r', label: 'Reason', className: 'max-w-72', cell: (l) => <span className="line-clamp-2">{l.reason || '—'}</span> }, { key: 's', label: 'Status', cell: (l) => <Pill value={l.status} /> }];
export default function LeavePage() {
  const router = useRouter(); const team = useSearchParams().get('scope') === 'team'; const confirm = useConfirm(); const cancel = useSend('Request cancelled'); const [decide, setDecide] = useState<{ l: Leave; approve: boolean } | null>(null);
  const add = <FormDialog add="Request leave" title="Request leave" description="Weekends are not counted." schema={leaveSchema} values={{ type: 'Annual' }} submitLabel="Send request" submit={{ path: '/leave', success: 'Request sent' }} fields={[{ name: 'type', label: 'Type', type: 'select', wide: true, options: LEAVE_TYPES.map((t) => ({ value: t, label: t })) }, { name: 'startDate', label: 'First day', type: 'date', required: true }, { name: 'endDate', label: 'Last day', type: 'date', required: true }, { name: 'reason', label: 'Reason', type: 'textarea', rows: 2 }]} />;
  return (
    <>
      <PageHeader title="Leave" description="Requests go to your line manager, or to HR if you have none." actions={add} />
      <div className="mb-4 flex w-fit gap-1 rounded-full border bg-card p-1" role="group" aria-label="Whose leave">{([['My leave', false], ['Team', true]] as const).map(([t, on]) => <Button key={t} size="sm" variant={team === on ? 'default' : 'ghost'} aria-pressed={team === on} onClick={() => router.replace(on ? '/leave?scope=team' : '/leave', { scroll: false })}>{t}</Button>)}</div>
      <Panel>{team
        ? <DataTable<Leave> key="team" local search={false} path="/leave" params={{ scope: 'team' }} caption="Team leave" filters={STATUS} columns={[{ key: 'w', label: 'Person', cell: (l) => person(l.employee) }, ...columns]} actions={(l) => (l.status === 'PENDING' ? [{ label: 'Approve', run: () => setDecide({ l, approve: true }) }, { label: 'Decline', danger: true, run: () => setDecide({ l, approve: false }) }] : [])} empty={{ title: 'No team requests', body: 'Requests from people you manage appear here.' }} />
        : <DataTable<Leave> key="mine" local search={false} path="/leave" params={{ scope: 'mine' }} caption="My leave" filters={STATUS} columns={columns} actions={(l) => (l.status === 'PENDING' || l.status === 'APPROVED' ? [{ label: 'Cancel', danger: true, run: () => void confirm({ title: 'Cancel this request?', body: `${l.type}, ${date(l.startDate)} to ${date(l.endDate)}`, action: 'Cancel leave', danger: true }).then((ok) => ok && cancel.mutate({ path: `/leave/${l.id}/cancel` })) }] : [])} empty={{ title: 'No leave requested', action: add }} />}</Panel>
      {decide && <FormDialog open onOpenChange={() => setDecide(null)} title={`${decide.approve ? 'Approve' : 'Decline'} leave for ${person(decide.l.employee)}`} description={`${decide.l.type}, ${date(decide.l.startDate)} to ${date(decide.l.endDate)}, ${decide.l.days} working days`} schema={decisionSchema} values={{ approve: decide.approve }} fields={[{ name: 'note', label: 'Note to them', type: 'textarea', rows: 2 }]} submitLabel={decide.approve ? 'Approve' : 'Decline'} submit={{ path: `/leave/${decide.l.id}/decide`, success: decide.approve ? 'Leave approved' : 'Leave declined' }} />}
    </>
  );
}
