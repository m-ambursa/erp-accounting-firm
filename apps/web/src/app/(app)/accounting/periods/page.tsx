'use client';
import { fiscalYearSchema } from '@ap/shared';
import { Empty, Load, PageHeader, Panel, Pill, useConfirm } from '@/components/app/bits';
import { MiniTable } from '@/components/app/data-table';
import { FormDialog } from '@/components/app/form';
import { Button } from '@/components/ui/button';
import { useUser } from '@/lib/auth';
import { addDays, date } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { Period, Year } from '@/lib/types';

export default function Periods() {
  const { can } = useUser(); const manage = can('accounting.periods'); const r = useGet<Year[]>('/accounting/years'); const confirm = useConfirm(); const send = useSend('Periods updated');
  const last = r.data?.map((y) => y.endDate.slice(0, 10)).sort().at(-1); const next = last ? addDays(last, 1) : `${new Date().getFullYear()}-01-01`;
  const flip = (p: Period) => void confirm(p.status === 'OPEN' ? { title: `Close ${p.name}?`, body: 'Nothing more can be posted with a date in this period until it is reopened.', action: 'Close period' } : { title: `Reopen ${p.name}?`, body: 'Postings dated in this period become possible again, which can change reported figures.', action: 'Reopen' }).then((ok) => ok && send.mutate({ path: `/accounting/periods/${p.id}/${p.status === 'OPEN' ? 'close' : 'reopen'}` }));
  return (
    <>
      <PageHeader title="Accounting periods" description="Entries can only be posted into an open period." actions={manage && r.data && <FormDialog key={next} add="New financial year" title="New financial year" description="Creates twelve monthly periods from the start date." schema={fiscalYearSchema} values={{ startDate: next, name: `FY ${next.slice(0, 4)}` }} fields={[{ name: 'name', label: 'Name', required: true }, { name: 'startDate', label: 'Starts', type: 'date', required: true }]} submit={{ path: '/accounting/years', success: 'Financial year created' }} />} />
      <Load of={r} card rows={12}>{(years) => !years.length ? <div className="card"><Empty title="No financial year yet" body="Create the first one before posting anything." /></div> : <div className="space-y-5">{years.map((y) => (
        <Panel key={y.id} title={y.name} description={`${date(y.startDate)} to ${date(y.endDate)}`} actions={y.closedAt ? <Pill text={`Closed ${date(y.closedAt)}`} /> : manage && <Button size="sm" variant="outline" disabled={send.isPending} onClick={() => void confirm({ title: `Close ${y.name}?`, body: 'Income and expenses are moved to retained earnings and the whole year is locked. This cannot be undone.', action: 'Close the year', danger: true }).then((ok) => ok && send.mutate({ path: `/accounting/years/${y.id}/close` }))}>Close year</Button>}>
          <MiniTable caption={`Periods of ${y.name}`} rows={y.periods} keyOf={(p) => p.id} columns={[{ key: 'n', label: 'Period', cell: (p) => p.name }, { key: 'd', label: 'Dates', cell: (p) => `${date(p.startDate)} to ${date(p.endDate)}` }, { key: 'e', label: 'Entries', right: true, cell: (p) => p._count.entries }, { key: 's', label: 'Status', cell: (p) => <Pill value={p.status} tone={p.status === 'OPEN' ? 'good' : 'plain'} /> }, ...(manage && !y.closedAt ? [{ key: 'a', label: '', right: true, cell: (p: Period) => <Button size="sm" variant="ghost" onClick={() => flip(p)}>{p.status === 'OPEN' ? 'Close' : 'Reopen'}<span className="sr-only"> {p.name}</span></Button> }] : [])]} />
        </Panel>))}</div>}</Load>
    </>
  );
}
