'use client';
import { announcementSchema } from '@ap/shared';
import { Pin } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Empty, Load, PageHeader, Panel, Pill, useConfirm } from '@/components/app/bits';
import { DataTable, RowMenu } from '@/components/app/data-table';
import { FormDialog } from '@/components/app/form';
import { PageTabs } from '@/components/app/tabs';
import { Button } from '@/components/ui/button';
import { useUser } from '@/lib/auth';
import { date, person, stamp } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { Announcement, Notice } from '@/lib/types';

function Announcements() {
  const { can } = useUser(); const r = useGet<Announcement[]>('/announcements'); const write = can('communication.announce'); const confirm = useConfirm(); const send = useSend('Announcement removed');
  return (
    <Panel title="Announcements" actions={write && <FormDialog add="New announcement" title="New announcement" description="Everyone in the firm is notified." schema={announcementSchema} submitLabel="Publish" submit={{ path: '/announcements', success: 'Announcement published' }} fields={[{ name: 'title', label: 'Title', required: true, wide: true }, { name: 'body', label: 'Message', type: 'textarea', rows: 5, required: true }, { name: 'expiresAt', label: 'Show until', type: 'date', wide: true }, { name: 'pinned', label: 'Keep at the top', type: 'switch' }]} />}>
      <Load of={r}>{(list) => !list.length ? <Empty title="No announcements" /> : <ul className="space-y-3">{list.map((a) => <li key={a.id} className="rounded-2xl bg-strip p-5"><div className="flex items-start gap-2"><h3 className="flex-1 font-medium">{a.title}</h3>{a.pinned && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Pin className="size-3" aria-hidden />Pinned</span>}{write && <RowMenu label={`Actions for ${a.title}`} items={[{ label: 'Remove', danger: true, run: () => void confirm({ title: `Remove “${a.title}”?`, body: 'It disappears for everyone.', action: 'Remove', danger: true }).then((ok) => ok && send.mutate({ method: 'DELETE', path: `/announcements/${a.id}` })) }]} />}</div><p className="mt-2 text-sm break-words whitespace-pre-wrap">{a.body}</p><p className="mt-3 text-xs text-muted-foreground">{person(a.author)}, {stamp(a.createdAt)}{a.expiresAt && `, shown until ${date(a.expiresAt)}`}</p></li>)}</ul>}</Load>
    </Panel>
  );
}
export default function Notifications() {
  const router = useRouter(); const read = useSend(undefined, { quiet: true }); const all = useSend('All marked as read');
  const open = (n: Notice) => { if (!n.readAt) read.mutate({ path: `/notifications/${n.id}/read` }); if (n.link) router.push(n.link); };
  return (
    <>
      <PageHeader title="Notifications" description="Reminders, approvals and mentions meant for you." />
      <PageTabs label="Notifications" tabs={[
        { key: 'inbox', label: 'For you', content: <Panel><DataTable<Notice> local search={false} path="/notifications" caption="Notifications" onOpen={open} filters={[{ key: 'unread', label: 'Show', options: [{ value: 'true', label: 'Unread' }] }]} toolbar={<Button size="sm" variant="outline" disabled={all.isPending} onClick={() => all.mutate({ path: '/notifications/read-all' })}>Mark all as read</Button>} columns={[{ key: 't', label: 'Notification', cell: (n) => <span className={n.readAt ? 'font-normal' : 'font-semibold'}>{n.title}</span> }, { key: 'b', label: 'Details', className: 'max-w-md', cell: (n) => <span className="line-clamp-2 text-muted-foreground">{n.body}</span> }, { key: 'd', label: 'When', cell: (n) => <span className="whitespace-nowrap">{stamp(n.createdAt)}</span> }, { key: 's', label: 'Status', cell: (n) => (n.readAt ? <Pill text="Read" /> : <Pill tone="info" text="New" />) }]} empty={{ title: 'Nothing yet', body: 'Reminders and approvals will appear here.' }} /></Panel> },
        { key: 'announcements', label: 'Announcements', content: <Announcements /> },
      ]} />
    </>
  );
}
