'use client';
import { timeEntrySchema } from '@ap/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Load, PageHeader, Panel, Pill, useConfirm } from '@/components/app/bits';
import { DataTable, type Column } from '@/components/app/data-table';
import { FormDialog, opts, type Field } from '@/components/app/form';
import { PageTabs } from '@/components/app/tabs';
import { Button } from '@/components/ui/button';
import { useUser } from '@/lib/auth';
import { addDays, date, num, person, shortDate, today } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { TimeEntry } from '@/lib/types';
import { cn } from '@/lib/utils';

const STATUS = opts(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED']);
const monday = (d: string) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
const columns: Column<TimeEntry>[] = [
  { key: 'date', label: 'Date', sort: 'date', cell: (t) => date(t.date) }, { key: 'what', label: 'Work', className: 'max-w-72', cell: (t) => <span className="line-clamp-2">{t.description}</span> }, { key: 'eng', label: 'Engagement', cell: (t) => t.engagement?.name ?? 'Internal' },
  { key: 'h', label: 'Hours', sort: 'hours', right: true, cell: (t) => num(t.hours) }, { key: 'b', label: 'Billable', cell: (t) => (t.billable ? 'Yes' : 'No') }, { key: 's', label: 'Status', sort: 'status', cell: (t) => <Pill value={t.status} /> },
];
function Mine({ fields }: { fields: Field[] }) {
  const [from, setFrom] = useState(monday(today())); const week = useGet<{ date: string; billable: number; nonBillable: number }[]>('/timesheets/week', { from }); const [edit, setEdit] = useState<TimeEntry | null>(null);
  const confirm = useConfirm(); const send = useSend('Entry deleted'); const submit = useSend<{ count: number }>((r) => (r.count ? `${r.count} ${r.count === 1 ? 'entry' : 'entries'} sent for approval` : 'Nothing to submit'));
  return (
    <div className="space-y-5">
      <Panel title={`Week of ${date(from)}`} actions={<><Button variant="outline" size="icon-sm" aria-label="Previous week" onClick={() => setFrom(addDays(from, -7))}><ChevronLeft /></Button><Button variant="outline" size="sm" onClick={() => setFrom(monday(today()))}>This week</Button><Button variant="outline" size="icon-sm" aria-label="Next week" onClick={() => setFrom(addDays(from, 7))}><ChevronRight /></Button></>}>
        <Load of={week} rows={1}>{(days) => <><div className="grid grid-cols-4 gap-2 sm:grid-cols-7">{days.map((d) => { const total = d.billable + d.nonBillable; return <div key={d.date} className={cn('rounded-2xl bg-strip px-3 py-3 text-center', d.date === today() && 'ring-2 ring-primary')}><p className="text-xs text-muted-foreground">{new Date(d.date).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })} {shortDate(d.date).split(' ')[0]}</p><p className="mt-1 text-lg font-semibold">{total ? num(total) : '–'}</p><p className="text-[11px] text-muted-foreground">{total ? `${num(d.billable)} billable` : ' '}</p></div>; })}</div><p className="mt-3 text-sm text-muted-foreground">{num(days.reduce((s, d) => s + d.billable + d.nonBillable, 0))} hours this week, {num(days.reduce((s, d) => s + d.billable, 0))} billable.</p></>}</Load>
      </Panel>
      <Panel>
        <DataTable<TimeEntry> local caption="My time" path="/timesheets" search="Search my time" columns={columns} filters={[{ key: 'status', label: 'Status', options: STATUS }, { key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }]}
          toolbar={<Button variant="outline" disabled={submit.isPending} onClick={() => void confirm({ title: 'Send all drafts for approval?', body: 'You cannot edit entries while they are waiting for approval.', action: 'Send' }).then((ok) => ok && submit.mutate({ path: '/timesheets/submit' }))}>Submit drafts</Button>}
          actions={(t) => (t.status === 'DRAFT' || t.status === 'REJECTED' ? [{ label: 'Edit', run: () => setEdit(t) }, { label: 'Delete', danger: true, run: () => void confirm({ title: 'Delete this entry?', body: `${num(t.hours)} hours on ${date(t.date)}.`, action: 'Delete', danger: true }).then((ok) => ok && send.mutate({ method: 'DELETE', path: `/timesheets/${t.id}` })) }] : [])}
          empty={{ title: 'No time recorded', body: 'Record time daily, then submit it for approval.' }} />
      </Panel>
      {edit && <FormDialog open onOpenChange={() => setEdit(null)} title="Edit time" schema={timeEntrySchema} fields={fields} values={edit} submit={{ method: 'PUT', path: `/timesheets/${edit.id}`, success: 'Time saved' }} />}
    </div>
  );
}
function Team() {
  const { user, can } = useUser(); const [ids, setIds] = useState<string[]>([]); const send = useSend('Done');
  const decide = (approve: boolean) => send.mutate({ path: '/timesheets/decide', body: { ids, approve } }, { onSuccess: () => setIds([]) });
  return <Panel><DataTable<TimeEntry> local caption="Team time" path="/timesheets" params={{ scope: 'team' }} search="Search team time" columns={[{ key: 'who', label: 'Person', cell: (t) => person(t.user) }, ...columns]} filters={[{ key: 'status', label: 'Status', options: STATUS.filter((s) => s.value !== 'DRAFT') }, { key: 'engagementId', label: 'Engagement', source: 'engagements' }, { key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }]}
    select={{ ids, onChange: setIds, can: (t) => t.status === 'SUBMITTED' && (t.userId !== user.id || can('engagements.read_all')) }} toolbar={<><Button size="sm" disabled={!ids.length || send.isPending} onClick={() => decide(true)}>Approve{ids.length ? ` ${ids.length}` : ''}</Button><Button size="sm" variant="outline" disabled={!ids.length || send.isPending} onClick={() => decide(false)}>Reject</Button></>} empty={{ title: 'No team time', body: 'Submitted time for your engagements appears here.' }} /></Panel>;
}
export default function Timesheets() {
  const { can } = useUser();
  const fields: Field[] = [{ name: 'date', label: 'Date', type: 'date', required: true }, { name: 'hours', label: 'Hours', type: 'number', step: '0.25', required: true, help: 'In quarter hours.' }, ...(can('engagements.read') ? [{ name: 'engagementId', label: 'Engagement', type: 'combo', source: 'engagements', wide: true, help: 'Leave empty for internal time.' } satisfies Field] : []), { name: 'description', label: 'What you did', type: 'textarea', rows: 3, required: true }, { name: 'billable', label: 'Billable to the client', type: 'switch' }];
  return (
    <>
      <PageHeader title="Timesheets" description="Record your time and send it for approval." actions={<FormDialog add="Record time" title="Record time" schema={timeEntrySchema} fields={fields} values={{ date: today(), billable: can('engagements.read') }} submit={{ path: '/timesheets', success: 'Time recorded' }} />} />
      <PageTabs label="Timesheets" tabs={[{ key: 'mine', label: 'My time', content: <Mine fields={fields} /> }, can('time.approve') && { key: 'team', label: 'Team approvals', content: <Team /> }]} />
    </>
  );
}
