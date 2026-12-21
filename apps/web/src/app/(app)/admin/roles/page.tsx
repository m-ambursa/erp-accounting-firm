'use client';
import { roleSchema } from '@ap/shared';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { Load, Loading, PageHeader, Pill, useConfirm } from '@/components/app/bits';
import { RowMenu, type RowAction } from '@/components/app/data-table';
import { RecordForm } from '@/components/app/form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { label } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { Permission, Role } from '@/lib/types';

const GROUP: Record<string, string> = { hr: 'People', time: 'Time', admin: 'Administration', accounting: 'Accounting', payables: 'Bills and vendors', communication: 'Announcements' };
function Permissions({ all }: { all: Permission[] }) {
  const form = useFormContext(); const on = useWatch({ name: 'permissions' }) as string[]; const set = (v: string[]) => form.setValue('permissions', v, { shouldDirty: true });
  return <div className="space-y-4"><h3 className="text-sm font-semibold">Permissions</h3>{[...new Set(all.map((p) => p.module))].map((m) => { const list = all.filter((p) => p.module === m); const every = list.every((p) => on.includes(p.key)); return <fieldset key={m} className="rounded-2xl bg-strip p-4"><legend className="float-left mb-2 text-sm font-medium">{GROUP[m] ?? label(m)}</legend><button type="button" className="float-right text-xs text-muted-foreground hover:text-foreground" onClick={() => set(every ? on.filter((k) => !list.some((p) => p.key === k)) : [...new Set([...on, ...list.map((p) => p.key)])])}>{every ? 'Clear' : 'Select all'}<span className="sr-only"> {GROUP[m] ?? label(m)}</span></button><div className="clear-both grid gap-2 sm:grid-cols-2">{list.map((p) => <label key={p.key} className="flex items-start gap-2.5 text-sm"><Checkbox className="mt-0.5" checked={on.includes(p.key)} onCheckedChange={(c) => set(c ? [...on, p.key] : on.filter((k) => k !== p.key))} /><span>{p.description}</span></label>)}</div></fieldset>; })}</div>;
}
export default function Roles() {
  const r = useGet<Role[]>('/roles'); const perms = useGet<Permission[]>('/permissions'); const [edit, setEdit] = useState<Partial<Role> | null>(null); const confirm = useConfirm(); const send = useSend('Role deleted');
  const menu = (x: Role): RowAction[] => [{ label: 'Edit', run: () => setEdit(x) }, { label: 'Copy to a new role', run: () => setEdit({ name: `${x.name} (copy)`, description: x.description, permissions: x.permissions }) }, ...(x.isSystem ? [] : [{ label: 'Delete', danger: true, run: () => void confirm({ title: `Delete ${x.name}?`, body: 'Only possible while no one has this role.', action: 'Delete', danger: true }).then((ok) => ok && send.mutate({ method: 'DELETE', path: `/roles/${x.id}` })) }])];
  return (
    <>
      <PageHeader title="Roles" description="A role is a set of permissions. Changes apply to everyone with the role on their next request." actions={<Button onClick={() => setEdit({ permissions: [] })}><Plus />New role</Button>} />
      <Load of={r} card>{(list) => <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{list.map((x) => <li key={x.id} className="card p-5"><div className="flex items-start justify-between gap-2"><h2 className="font-semibold">{x.name}</h2><RowMenu label={`Actions for ${x.name}`} items={menu(x)} /></div><p className="mt-1 min-h-10 text-sm text-muted-foreground">{x.description}</p><div className="mt-4 flex flex-wrap gap-2"><Pill text={`${x.userCount} ${x.userCount === 1 ? 'user' : 'users'}`} /><Pill text={`${x.permissions.length} permissions`} />{!x.isSystem && <Pill tone="info" text="Custom" />}</div></li>)}</ul>}</Load>
      <Dialog open={!!edit} onOpenChange={() => setEdit(null)}><DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl"><DialogHeader><DialogTitle>{edit?.id ? `Edit ${edit.name}` : 'New role'}</DialogTitle><DialogDescription>Give only what the job needs. The change is written to the audit log.</DialogDescription></DialogHeader>
        {edit && (perms.data ? <RecordForm schema={roleSchema} fields={[{ name: 'name', label: 'Name', required: true, wide: true }, { name: 'description', label: 'Description', wide: true }]} values={{ name: edit.name, description: edit.description, permissions: edit.permissions }} onCancel={() => setEdit(null)} onDone={() => setEdit(null)} submit={edit.id ? { method: 'PUT', path: `/roles/${edit.id}`, success: 'Role saved' } : { path: '/roles', success: 'Role created' }}><Permissions all={perms.data} /></RecordForm> : <Loading />)}</DialogContent></Dialog>
    </>
  );
}
