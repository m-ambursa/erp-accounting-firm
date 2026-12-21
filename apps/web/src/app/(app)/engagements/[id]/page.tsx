'use client';
import { E, engagementSchema, memberSchema, milestoneSchema, projectSchema } from '@ap/shared';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import Link from 'next/link';
import { Checkbox } from '@/components/ui/checkbox';
import { Empty, Facts, Figure, Figures, Load, Meter, PageHeader, Panel, Pill, useConfirm } from '@/components/app/bits';
import { MiniTable, RowMenu } from '@/components/app/data-table';
import { Discussion } from '@/components/app/discussion';
import { DocumentsTable } from '@/components/app/documents-table';
import { FormDialog, opts, type Field } from '@/components/app/form';
import { PageTabs } from '@/components/app/tabs';
import { TasksTable } from '@/components/app/tasks';
import { Button } from '@/components/ui/button';
import { useUser } from '@/lib/auth';
import { date, daysUntil, label, money, num, person } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { EngagementDetail, Profitability } from '@/lib/types';
import { engagementFields } from '../form';

const projectFields: Field[] = [{ name: 'name', label: 'Name', required: true }, { name: 'status', label: 'Status', type: 'select', options: opts(E.engagementStatus) }, { name: 'startDate', label: 'Starts', type: 'date', required: true }, { name: 'endDate', label: 'Ends', type: 'date', required: true }];

function Plan({ e, edit, fees }: { e: EngagementDetail; edit: boolean; fees: boolean }) {
  const send = useSend('Saved'); const confirm = useConfirm(); const [project, setProject] = useState<EngagementDetail['projects'][number] | null>(null); const [member, setMember] = useState<EngagementDetail['members'][number] | null>(null);
  const base = `/engagements/${e.id}`;
  const drop = (title: string, path: string) => void confirm({ title, body: 'This cannot be undone.', action: 'Remove', danger: true }).then((ok) => { if (ok) send.mutate({ method: 'DELETE', path }); });
  const memberFields: Field[] = [...(member ? [] : [{ name: 'userId', label: 'Person', type: 'combo', source: 'users', required: true, wide: true } satisfies Field]), { name: 'roleTitle', label: 'Role on the engagement' }, ...(fees ? [{ name: 'billRate', label: 'Hourly billing rate', type: 'money' } satisfies Field] : [])];
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Details" className="lg:col-span-2"><Facts className="lg:grid-cols-4" items={[['Client', <Link key="c" className="hover:underline" href={`/clients/${e.client.id}`}>{e.client.name}</Link>], ['Service', label(e.serviceType)], ['Partner in charge', person(e.partner)], ['Dates', `${date(e.startDate)} to ${date(e.endDate)}`]]} />{e.description && <p className="mt-4 text-sm whitespace-pre-wrap text-muted-foreground">{e.description}</p>}{e.audit && <p className="mt-4 text-sm"><Link href={`/audit/${e.audit.id}`} className="font-medium underline underline-offset-4">Open the audit file</Link> <Pill value={e.audit.stage} /></p>}</Panel>
      <Panel title="Team" actions={edit && <FormDialog title="Add to the team" trigger={<Button size="sm" variant="outline">Add</Button>} schema={memberSchema} fields={memberFields} values={{ roleTitle: 'Team member', billRate: '0' }} submit={{ method: 'PUT', path: `${base}/members`, success: 'Team updated' }} />}>
        {!e.members.length ? <Empty title="No one assigned" body="People see this engagement once they are on the team." className="py-6" /> : <MiniTable caption="Team" rows={e.members} keyOf={(m) => m.userId} columns={[{ key: 'n', label: 'Person', cell: (m) => person(m.user) }, { key: 'r', label: 'Role', cell: (m) => m.roleTitle }, ...(fees ? [{ key: 'b', label: 'Rate per hour', right: true, cell: (m: EngagementDetail['members'][number]) => money(m.billRate) }] : []), ...(edit ? [{ key: 'x', label: '', right: true, cell: (m: EngagementDetail['members'][number]) => <RowMenu label={`Actions for ${person(m.user)}`} items={[{ label: 'Change role or rate', run: () => setMember(m) }, { label: 'Remove', danger: true, run: () => drop(`Remove ${person(m.user)} from the team?`, `${base}/members/${m.userId}`) }]} /> }] : [])]} />}
        {member && <FormDialog open onOpenChange={() => setMember(null)} title={person(member.user)} schema={memberSchema} fields={memberFields} values={{ userId: member.userId, roleTitle: member.roleTitle, billRate: member.billRate }} submit={{ method: 'PUT', path: `${base}/members`, success: 'Team updated' }} />}
      </Panel>
      <Panel title="Milestones" actions={edit && <FormDialog title="New milestone" trigger={<Button size="sm" variant="outline">Add</Button>} schema={milestoneSchema} fields={[{ name: 'name', label: 'Name', required: true }, { name: 'dueDate', label: 'Due', type: 'date', required: true }]} submit={{ path: `${base}/milestones`, success: 'Milestone added' }} />}>
        {!e.milestones.length ? <Empty title="No milestones" className="py-6" /> : <ul className="space-y-1">{e.milestones.map((m) => <li key={m.id} className="flex items-center gap-3 rounded-xl bg-strip px-3 py-2.5 text-sm"><Checkbox aria-label={`Mark ${m.name} complete`} disabled={!edit || send.isPending} checked={!!m.completedAt} onCheckedChange={() => send.mutate({ path: `${base}/milestones/${m.id}/toggle` })} /><span className="min-w-0 flex-1">{m.name}</span><span className={!m.completedAt && daysUntil(m.dueDate) < 0 ? 'text-xs text-bad' : 'text-xs text-muted-foreground'}>{date(m.dueDate)}{!m.completedAt && daysUntil(m.dueDate) < 0 && ' (late)'}</span>{edit && <RowMenu label={`Actions for ${m.name}`} items={[{ label: 'Remove', danger: true, run: () => drop(`Remove “${m.name}”?`, `${base}/milestones/${m.id}`) }]} />}</li>)}</ul>}
      </Panel>
      <Panel title="Projects" className="lg:col-span-2" actions={edit && <FormDialog title="New project" trigger={<Button size="sm" variant="outline">Add</Button>} schema={projectSchema} fields={projectFields} values={{ status: 'PLANNED', startDate: e.startDate, endDate: e.endDate }} submit={{ path: `${base}/projects`, success: 'Project added' }} />}>
        {!e.projects.length ? <Empty title="No projects" body="Split larger engagements into projects and link tasks to them." className="py-6" /> : <MiniTable caption="Projects" rows={e.projects} keyOf={(p) => p.id} columns={[{ key: 'n', label: 'Project', cell: (p) => p.name }, { key: 'd', label: 'Dates', cell: (p) => `${date(p.startDate)} to ${date(p.endDate)}` }, { key: 's', label: 'Status', cell: (p) => <Pill value={p.status} /> }, ...(edit ? [{ key: 'x', label: '', right: true, cell: (p: EngagementDetail['projects'][number]) => <RowMenu label={`Actions for ${p.name}`} items={[{ label: 'Edit', run: () => setProject(p) }, { label: 'Remove', danger: true, run: () => drop(`Remove “${p.name}”?`, `${base}/projects/${p.id}`) }]} /> }] : [])]} />}
        {project && <FormDialog open onOpenChange={() => setProject(null)} title="Edit project" schema={projectSchema} fields={projectFields} values={project} submit={{ method: 'PUT', path: `${base}/projects/${project.id}`, success: 'Project saved' }} />}
      </Panel>
    </div>
  );
}
function Money({ id }: { id: string }) {
  const r = useGet<Profitability>(`/engagements/${id}/profitability`);
  return (
    <Load of={r} card>{(p) => (
      <div className="space-y-5">
        <Figures><Figure label="Invoiced" value={money(p.revenue)} /><Figure label="Cost so far" value={money(p.cost)} /><Figure label="Profit" value={money(p.profit)} tone={Number(p.profit) < 0 ? 'bad' : undefined} /><Figure label="Margin" value={p.margin === null ? '—' : `${p.margin}%`} /></Figures>
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Budget"><div className="space-y-5">{([['Hours', p.hours, p.budgetHours, num], ['Cost', p.cost, p.budgetCost, money]] as const).map(([k, v, m, f]) => <div key={k}><div className="mb-1.5 flex justify-between text-sm"><span>{k}</span><span className="nums text-muted-foreground">{f(v)} of {f(m)}{Number(v) > Number(m) && Number(m) > 0 ? ', over budget' : ''}</span></div><Meter value={Number(v)} max={Number(m)} label={`${k} used`} /></div>)}</div></Panel>
          <Panel title="How it is made up"><Facts items={[['Agreed fee', money(p.fee)], ['Unbilled time at billing rates', money(p.unbilled)], ['Staff time at cost', money(p.timeCost)], ['Approved expenses', money(p.expenses)], ['Hours recorded', num(p.hours)], ['Billable hours', num(p.billableHours)]]} /></Panel>
        </div>
      </div>)}</Load>
  );
}
export default function EngagementPage() {
  const { id } = useParams<{ id: string }>(); const { can } = useUser(); const r = useGet<EngagementDetail>(`/engagements/${id}`); const edit = can('engagements.write'); const fees = can('engagements.financials');
  return (
    <Load of={r} card>{(e) => (
      <>
        <PageHeader title={e.name} badge={<Pill value={e.status} />} back={{ href: '/engagements', label: 'Engagements' }} description={`${e.code} · ${e.client.name} · ${num(e.hoursLogged)} of ${num(e.budgetHours)} budgeted hours used`} actions={edit && <FormDialog wide title="Edit engagement" trigger={<Button>Edit</Button>} schema={engagementSchema} fields={engagementFields(fees)} values={e} submit={{ method: 'PUT', path: `/engagements/${id}`, success: 'Engagement saved' }} />} />
        <PageTabs label="Engagement sections" tabs={[
          { key: 'plan', label: 'Plan', content: <Plan e={e} edit={edit} fees={fees} /> }, { key: 'tasks', label: 'Tasks', content: <Panel><TasksTable engagementId={id} /></Panel> },
          fees && { key: 'money', label: 'Profitability', content: <Money id={id} /> }, can('documents.read') && { key: 'documents', label: 'Documents', content: <Panel><DocumentsTable link={{ engagementId: id }} /></Panel> },
          { key: 'discussion', label: 'Discussion', content: <Panel title="Discussion" className="max-w-3xl"><Discussion path={`/engagements/${id}/comments`} /></Panel> },
        ]} />
      </>)}</Load>
  );
}
