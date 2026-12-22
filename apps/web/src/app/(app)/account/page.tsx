'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Facts, Load, PageHeader, Panel, Pill, useConfirm } from '@/components/app/bits';
import { MiniTable } from '@/components/app/data-table';
import { FormDialog } from '@/components/app/form';
import { newPassword, passwordFields } from '@/components/app/passwords';
import { TwoFactorPanel } from '@/components/app/two-factor';
import { PageTabs } from '@/components/app/tabs';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useUser } from '@/lib/auth';
import { person, stamp } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { Session } from '@/lib/types';

interface Pref { type: string; label: string; inApp: boolean; email: boolean }
/** Turns a user agent into something a person recognises. */
const device = (ua: string | null) => { if (!ua) return 'Unknown device'; const b = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'; const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : ''; return os ? `${b} on ${os}` : b; };
function Preferences({ saved }: { saved: Pref[] }) {
  const [list, setList] = useState(saved); useEffect(() => setList(saved), [saved]); const send = useSend('Preferences saved'); const dirty = JSON.stringify(list) !== JSON.stringify(saved);
  const flip = (type: string, k: 'inApp' | 'email', v: boolean) => setList(list.map((p) => (p.type === type ? { ...p, [k]: v } : p)));
  return <><MiniTable caption="Notification preferences" rows={list} keyOf={(p) => p.type} columns={[{ key: 'l', label: 'Tell me when', cell: (p) => p.label }, ...(['inApp', 'email'] as const).map((k) => ({ key: k, label: k === 'inApp' ? 'In the app' : 'By email', cell: (p: Pref) => <Switch aria-label={`${p.label}, ${k === 'inApp' ? 'in the app' : 'by email'}`} checked={p[k]} onCheckedChange={(v) => flip(p.type, k, v)} /> }))]} /><div className="mt-4 flex justify-end"><Button disabled={!dirty || send.isPending} onClick={() => send.mutate({ method: 'PUT', path: '/notifications/preferences', body: { preferences: list.map(({ type, inApp, email }) => ({ type, inApp, email })) } })}>Save preferences</Button></div></>;
}
export default function Account() {
  const { user } = useUser(); const sessions = useGet<Session[]>('/auth/sessions'); const prefs = useGet<Pref[]>('/notifications/preferences'); const confirm = useConfirm(); const end = useSend('Signed out there');
  return (
    <>
      <PageHeader title="Your account" />
      <PageTabs label="Account" tabs={[
        { key: 'profile', label: 'Profile', content: <Panel title={person(user)} actions={user.employeeId && <Button size="sm" variant="outline" asChild><Link href={`/employees/${user.employeeId}`}>My staff record</Link></Button>}><Facts items={[['Email', user.email], ['Roles', user.roles.map((r) => r.name).join(', ')]]} /><p className="mt-4 text-sm text-muted-foreground">An administrator can change your name, email or roles.</p></Panel> },
        { key: 'security', label: 'Security', content: <div className="space-y-5"><Panel title="Password" description="Changing it signs you out everywhere else." actions={<FormDialog title="Change password" trigger={<Button size="sm">Change password</Button>} schema={newPassword(true)} fields={passwordFields(true)} transform={(v) => ({ currentPassword: v.currentPassword, newPassword: v.password })} submit={{ path: '/auth/change-password', success: 'Password changed' }} />} />
          <TwoFactorPanel />
          <Panel title="Where you are signed in" description="Sign out any device you do not recognise, then change your password."><Load of={sessions} rows={2}>{(list) => <ul className="space-y-1">{list.map((s) => <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-strip px-4 py-3 text-sm"><span className="min-w-0 flex-1"><span className="font-medium">{device(s.userAgent)}</span><span className="block text-xs text-muted-foreground">{s.ip ?? 'Unknown address'}, last used {stamp(s.lastUsedAt)}</span></span>{s.current ? <Pill tone="good" text="This device" /> : <Button size="sm" variant="outline" onClick={() => void confirm({ title: 'Sign out this device?', body: device(s.userAgent), action: 'Sign out' }).then((ok) => ok && end.mutate({ method: 'DELETE', path: `/auth/sessions/${s.id}` }))}>Sign out</Button>}</li>)}</ul>}</Load></Panel></div> },
        { key: 'notifications', label: 'Notifications', content: <Panel title="Notification preferences"><Load of={prefs}>{(p) => <Preferences saved={p} />}</Load></Panel> },
      ]} />
    </>
  );
}
