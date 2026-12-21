'use client';
import { E, taskSchema, taskUpdateSchema } from '@ap/shared';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useUser } from '@/lib/auth';
import { date, daysUntil, dueIn, label, num, person } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { EngagementOption, Task } from '@/lib/types';
import { Facts, Pill, useConfirm } from './bits';
import { DataTable, type Filter } from './data-table';
import { Discussion } from './discussion';
import { FormDialog, opts, Pick, type Field } from './form';

function useTaskFields(engagementId?: string): Field[] {
  const { can } = useUser(); const eng = useGet<EngagementOption[]>(can('engagements.read') ? '/engagements/options' : null);
  const projects = (v: Record<string, unknown>) => eng.data?.find((e) => e.id === (engagementId ?? v.engagementId))?.projects ?? [];
  const all = eng.data?.flatMap((e) => e.projects.map((p) => ({ value: p.id, label: p.name, hint: e.name, engagementId: e.id }))) ?? [];
  return [
    { name: 'title', label: 'Title', required: true, wide: true },
    ...(engagementId || !can('engagements.read') ? [] : [{ name: 'engagementId', label: 'Engagement', type: 'combo', source: 'engagements', onPick: (_v, f) => f.setValue('projectId', '') } satisfies Field]),
    { name: 'projectId', label: 'Project', type: 'combo', options: engagementId ? all.filter((p) => p.engagementId === engagementId) : all, show: (v) => projects(v).length > 0 },
    ...(can('engagements.write') ? [{ name: 'assigneeId', label: 'Assigned to', type: 'combo', source: 'users' } satisfies Field] : []), { name: 'priority', label: 'Priority', type: 'select', options: opts(E.priority) }, { name: 'status', label: 'Status', type: 'select', options: opts(E.taskStatus) },
    { name: 'dueDate', label: 'Due', type: 'date' }, { name: 'estimatedHours', label: 'Estimated hours', type: 'number' }, { name: 'description', label: 'Details', type: 'textarea' },
  ];
}
export function NewTask({ engagementId, small }: { engagementId?: string; small?: boolean }) {
  const fields = useTaskFields(engagementId); const { user } = useUser();
  return <FormDialog wide title="New task" add={small ? undefined : 'New task'} trigger={small ? <Button size="sm">New task</Button> : undefined} schema={taskSchema} fields={fields} values={{ priority: 'MEDIUM', status: 'TODO', assigneeId: user.id, ...(engagementId ? { engagementId } : {}) }} submit={{ path: '/tasks', success: 'Task created' }} />;
}
const Priority = ({ value }: { value: string }) => <Pill value={value} tone={value === 'LOW' ? 'plain' : value === 'MEDIUM' ? 'info' : undefined} />;
function TaskSheet({ task: t, onClose }: { task: Task; onClose: () => void }) {
  const { user, can } = useUser(); const fields = useTaskFields(); const send = useSend('Task updated'); const confirm = useConfirm();
  const owner = t.createdById === user.id || can('engagements.write');
  return (
    <Sheet open onOpenChange={onClose}><SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
      <SheetHeader><SheetTitle className="pr-8 break-words">{t.title}</SheetTitle><SheetDescription>{t.engagement?.name ?? 'No engagement'}{t.project ? `, ${t.project.name}` : ''}</SheetDescription></SheetHeader>
      <div className="space-y-6 px-4 pb-8">
        <div className="flex flex-wrap items-center gap-2">
          <Pick ariaLabel="Status" className="w-40 rounded-full" value={t.status} onChange={(status) => send.mutate({ method: 'PATCH', path: `/tasks/${t.id}`, body: { status } })} options={opts(E.taskStatus)} />
          {owner && <FormDialog wide title="Edit task" trigger={<Button variant="outline">Edit</Button>} schema={taskUpdateSchema} fields={fields} values={t} submit={{ method: 'PATCH', path: `/tasks/${t.id}`, success: 'Task saved' }} />}
          {owner && <Button variant="ghost" className="text-bad" onClick={() => void confirm({ title: 'Delete this task?', body: 'Its comments go with it. Time already recorded is kept.', action: 'Delete', danger: true }).then((ok) => { if (ok) send.mutate({ method: 'DELETE', path: `/tasks/${t.id}` }, { onSuccess: onClose }); })}>Delete</Button>}
        </div>
        <Facts items={[['Assigned to', person(t.assignee)], ['Priority', <Priority key="p" value={t.priority} />], ['Due', t.dueDate ? `${date(t.dueDate)}${t.status !== 'DONE' ? ` (${dueIn(t.dueDate).toLowerCase()})` : ''}` : '—'], ['Estimate', t.estimatedHours ? `${num(t.estimatedHours)} hours` : '—'], ['Completed', date(t.completedAt)]]} />
        {t.description && <p className="text-sm break-words whitespace-pre-wrap">{t.description}</p>}
        <section><h3 className="mb-3 text-sm font-semibold">Comments</h3><Discussion path={`/tasks/${t.id}/comments`} /></section>
      </div>
    </SheetContent></Sheet>
  );
}
/** One task by id, found through the same list the person may see. */
function LinkedTask({ id, onClose }: { id: string; onClose: () => void }) {
  const r = useGet<Task>(`/tasks/${id}`);
  if (r.data) return <TaskSheet task={r.data} onClose={onClose} />;
  return r.error ? <Sheet open onOpenChange={onClose}><SheetContent><SheetHeader><SheetTitle>Task not found</SheetTitle><SheetDescription>It was removed, or you are no longer assigned to it.</SheetDescription></SheetHeader></SheetContent></Sheet> : null;
}
export function TasksTable({ engagementId }: { engagementId?: string }) {
  const router = useRouter(); const path = usePathname(); const search = useSearchParams(); const [own, setOwn] = useState<string | null>(null);
  const linked = engagementId ? own : search.get('task');
  const show = (id: string | null) => { if (engagementId) { setOwn(id); return; } const s = new URLSearchParams(search); if (id) s.set('task', id); else s.delete('task'); router.replace(`${path}${s.size ? `?${s}` : ''}`, { scroll: false }); };
  const filters: Filter[] = [{ key: 'status', label: 'Status', options: [{ value: 'OPEN', label: 'All open' }, ...opts(E.taskStatus)] }, { key: 'priority', label: 'Priority', options: opts(E.priority) },
    ...(engagementId ? [] : [{ key: 'mine', label: 'Assigned', options: [{ value: 'true', label: 'To me' }] }, { key: 'overdue', label: 'Timing', options: [{ value: 'true', label: 'Overdue' }] }])];
  return (
    <>
      <DataTable<Task> local={!!engagementId} caption="Tasks" path="/tasks" params={{ engagementId }} search="Search tasks" filters={filters} toolbar={engagementId && <NewTask small engagementId={engagementId} />} onOpen={(t) => show(t.id)}
        columns={[
          { key: 'title', label: 'Task', sort: 'title', cell: (t) => t.title }, ...(engagementId ? [] : [{ key: 'eng', label: 'Engagement', cell: (t: Task) => t.engagement?.name ?? '—' }]), { key: 'who', label: 'Assigned to', cell: (t) => (t.assignee ? person(t.assignee) : 'No one') },
          { key: 'due', label: 'Due', sort: 'dueDate', cell: (t) => (t.dueDate ? <span className={t.status !== 'DONE' && daysUntil(t.dueDate) < 0 ? 'font-medium text-bad' : undefined}>{date(t.dueDate)}</span> : '—') },
          { key: 'priority', label: 'Priority', sort: 'priority', cell: (t) => <Priority value={t.priority} /> }, { key: 'status', label: 'Status', sort: 'status', cell: (t) => <Pill value={t.status} text={label(t.status)} /> },
        ]} empty={{ title: 'No tasks', body: 'Tasks assigned to you or created for your engagements appear here.' }} />
      {linked && <LinkedTask id={linked} onClose={() => show(null)} />}
    </>
  );
}
