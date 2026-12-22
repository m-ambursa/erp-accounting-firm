'use client';
import { createUserSchema, updateUserSchema } from '@ap/shared';
import { useState } from 'react';
import { toast } from 'sonner';
import { Alert, PageHeader, Pill, useConfirm } from '@/components/app/bits';
import { DataTable } from '@/components/app/data-table';
import { FormDialog, type Field } from '@/components/app/form';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useUser } from '@/lib/auth';
import { person, stamp } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { Role, User } from '@/lib/types';

export default function Users() {
  const { user, can } = useUser(); const roles = useGet<Role[]>('/roles'); const [edit, setEdit] = useState<User | null>(null); const [link, setLink] = useState<{ url: string; to: string } | null>(null); const confirm = useConfirm(); const send = useSend('User updated'); const reset = useSend<{ setupUrl: string }>();
  const names: Field[] = [{ name: 'firstName', label: 'First name', required: true }, { name: 'lastName', label: 'Last name', required: true }]; const roleField: Field = { name: 'roleIds', label: 'Roles', type: 'checks', options: roles.data?.map((r) => ({ value: r.id, label: r.name, hint: r.description })) ?? [], help: 'Permissions add up when someone has more than one role.' };
  const add = <FormDialog<{ user: User; setupUrl: string }> wide add="New user" title="New user" description="They receive a link to choose their own password." schema={createUserSchema} fields={[...names, { name: 'email', label: 'Email', type: 'email', required: true, wide: true }, roleField]} submit={{ path: '/users', success: 'User created' }} onDone={(r) => setLink({ url: r.setupUrl, to: r.user.email })} />;
  const state = (u: User) => (u.lockedUntil && new Date(u.lockedUntil) > new Date() ? <Pill tone="warn" text="Locked" /> : <Pill value={u.status} />);
  const suspend = (u: User) => { const on = u.status === 'ACTIVE'; void confirm({ title: `${on ? 'Suspend' : 'Restore'} ${person(u)}?`, body: on ? 'They are signed out at once and cannot sign in.' : 'They can sign in again with their existing password.', action: on ? 'Suspend' : 'Restore', danger: on }).then((ok) => ok && send.mutate({ method: 'PATCH', path: `/users/${u.id}`, body: { status: on ? 'SUSPENDED' : 'ACTIVE' } })); };
  return (
    <>
      <PageHeader title="Users" description="Logins and roles. Managing users does not give access to financial records." actions={add} />
      <div className="card p-5 md:p-6"><DataTable<User> path="/users" caption="Users" search="Name or email" columns={[{ key: 'n', label: 'Name', sort: 'firstName', cell: (u) => <span className="font-medium">{person(u)}</span> }, { key: 'e', label: 'Email', sort: 'email', cell: (u) => u.email }, { key: 'r', label: 'Roles', cell: (u) => u.roles.map((r) => r.role.name).join(', ') || '—' }, { key: 't', label: 'Two-factor', cell: (u) => (u.totpEnabledAt ? <Pill tone="good" text="On" /> : <Pill text="Off" />) }, { key: 'l', label: 'Last sign-in', sort: 'lastLoginAt', cell: (u) => (u.lastLoginAt ? stamp(u.lastLoginAt) : 'Never') }, { key: 's', label: 'Status', sort: 'status', cell: state }]}
        actions={(u) => [{ label: 'Edit', run: () => setEdit(u) }, { label: 'New password link', run: () => void confirm({ title: `Send ${person(u)} a password link?`, body: 'It works for 72 hours. Their current password keeps working until they use it.', action: 'Create link' }).then((ok) => ok && reset.mutate({ path: `/users/${u.id}/reset-link` }, { onSuccess: (r) => setLink({ url: r.setupUrl, to: u.email }) })) }, ...(u.id !== user.id && u.totpEnabledAt ? [{ label: 'Reset two-factor', danger: true, run: () => void confirm({ title: `Reset two-factor sign-in for ${person(u)}?`, body: 'Only do this once you are sure it is them asking, by phone or in person. They are signed out, and can then sign in with their password alone until they set it up again.', action: 'Reset', danger: true }).then((ok) => ok && send.mutate({ path: `/users/${u.id}/reset-two-factor` })) }] : []), ...(u.id !== user.id ? [{ label: u.status === 'ACTIVE' ? 'Suspend' : 'Restore', danger: u.status === 'ACTIVE', run: () => suspend(u) }] : [])]} empty={{ title: 'No users', action: add }} /></div>
      {edit && <FormDialog wide open onOpenChange={() => setEdit(null)} title={`Edit ${person(edit)}`} description={edit.id === user.id ? 'You cannot change your own roles.' : undefined} schema={updateUserSchema} fields={edit.id === user.id ? names : [...names, roleField]} values={{ firstName: edit.firstName, lastName: edit.lastName, ...(edit.id === user.id ? {} : { roleIds: edit.roles.map((r) => r.role.id) }) }} submit={{ method: 'PATCH', path: `/users/${edit.id}`, success: 'User saved' }} />}
      <Dialog open={!!link} onOpenChange={() => setLink(null)}><DialogContent><DialogHeader><DialogTitle>Password link</DialogTitle><DialogDescription>For {link?.to}. It was also emailed, if email is set up.</DialogDescription></DialogHeader><Alert>Anyone with this link can choose the password. Share it only with them. It is not shown again.</Alert><div className="flex gap-2"><Input readOnly aria-label="Password link" value={link?.url ?? ''} onFocus={(e) => e.target.select()} /><Button onClick={() => void navigator.clipboard.writeText(link!.url).then(() => toast.success('Link copied'), () => toast.error('Copy the link by hand'))}>Copy</Button></div></DialogContent></Dialog>
      {!can('admin.roles') && <p className="mt-3 text-xs text-muted-foreground">You can only assign roles whose permissions you hold yourself.</p>}
    </>
  );
}
