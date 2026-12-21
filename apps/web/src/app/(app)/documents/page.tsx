'use client';
import { folderSchema } from '@ap/shared';
import { ChevronRight, Folder } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Load, PageHeader, Panel, useConfirm } from '@/components/app/bits';
import { DataTable, RowMenu } from '@/components/app/data-table';
import { docCategories, docColumns, docStatuses, DocumentSheet, UploadDialog } from '@/components/app/documents-table';
import { FormDialog } from '@/components/app/form';
import { PageTabs } from '@/components/app/tabs';
import { Button } from '@/components/ui/button';
import { useUser } from '@/lib/auth';
import { useGet, useSend } from '@/lib/hooks';
import type { Doc, Folders } from '@/lib/types';

function Browse({ open }: { open: (id: string) => void }) {
  const { can } = useUser(); const [at, setAt] = useState<string | null>(null); const r = useGet<Folders>('/folders', { parentId: at ?? undefined }); const write = can('documents.write'); const confirm = useConfirm(); const send = useSend('Folder removed');
  return (
    <Panel actions={write && <><FormDialog title="New folder" trigger={<Button size="sm" variant="outline">New folder</Button>} schema={folderSchema} values={{ parentId: at }} fields={[{ name: 'name', label: 'Name', required: true, wide: true }, ...(at ? [] : [{ name: 'clientId', label: 'Client', type: 'combo' as const, source: 'clients' as const, wide: true, help: 'Only people who can see the client will see the folder.' }])]} submit={{ path: '/folders', success: 'Folder created' }} />{at && <UploadDialog link={{ folderId: at }} trigger={<Button size="sm">Upload here</Button>} />}</>}>
      <Load of={r} rows={3}>{(f) => <><nav aria-label="Folder path" className="mb-4 flex flex-wrap items-center gap-1 text-sm"><button className="rounded px-1 hover:underline" onClick={() => setAt(null)}>All folders</button>{f.path.map((p, i) => <span key={p.id} className="flex items-center gap-1"><ChevronRight className="size-3.5 text-muted-foreground" aria-hidden /><button className="rounded px-1 hover:underline" aria-current={i === f.path.length - 1 ? 'location' : undefined} onClick={() => setAt(p.id)}>{p.name}</button></span>)}</nav>
        {f.folders.length > 0 && <ul className="mb-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{f.folders.map((x) => <li key={x.id} className="flex items-center gap-1 rounded-2xl bg-strip pr-2 hover:bg-accent"><button className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-4 text-left" onClick={() => setAt(x.id)}><Folder className="size-5 shrink-0 text-muted-foreground" aria-hidden /><span className="min-w-0"><span className="block truncate text-sm font-medium">{x.name}</span><span className="block truncate text-xs text-muted-foreground">{x.client?.name ?? x.engagement?.name ?? 'Firm'}, {x._count.documents} {x._count.documents === 1 ? 'file' : 'files'}</span></span></button>{write && <RowMenu label={`Actions for ${x.name}`} items={[{ label: 'Remove', danger: true, run: () => void confirm({ title: `Remove ${x.name}?`, body: 'Only an empty folder can be removed.', action: 'Remove', danger: true }).then((ok) => ok && send.mutate({ method: 'DELETE', path: `/folders/${x.id}` })) }]} />}</li>)}</ul>}</>}</Load>
      <DataTable<Doc> key={at ?? 'root'} local search={false} path="/documents" params={{ folderId: at ?? 'root' }} caption="Documents in this folder" columns={docColumns} onOpen={(d) => open(d.id)} empty={{ title: at ? 'This folder is empty' : 'No loose documents', body: at ? undefined : 'Every document is in a folder.' }} />
    </Panel>
  );
}
export default function Documents() {
  const { can } = useUser(); const router = useRouter(); const path = usePathname(); const s = useSearchParams(); const doc = s.get('doc');
  const show = (id: string | null) => { const n = new URLSearchParams(s); if (id) n.set('doc', id); else n.delete('doc'); router.replace(`${path}${n.size ? `?${n}` : ''}`, { scroll: false }); };
  const add = can('documents.write') && <UploadDialog pickLinks />;
  return (
    <>
      <PageHeader title="Documents" description="You see documents for the clients and work you are assigned to. Every download is logged." actions={add} />
      <PageTabs label="Documents" tabs={[{ key: 'all', label: 'All documents', content: <Panel><DataTable<Doc> local path="/documents" caption="Documents" search="Name, file or client" onOpen={(d) => show(d.id)} columns={docColumns} filters={[{ key: 'category', label: 'Category', options: docCategories }, { key: 'status', label: 'Status', options: docStatuses }, { key: 'expiring', label: 'Expiry', options: [{ value: 'true', label: 'Within 30 days or past' }] }, ...(can('clients.read') ? [{ key: 'clientId', label: 'Client', source: 'clients' as const }] : [])]} empty={{ title: 'No documents', action: add }} /></Panel> }, { key: 'folders', label: 'Folders', content: <Browse open={show} /> }]} />
      {doc && <DocumentSheet id={doc} onClose={() => show(null)} />}
    </>
  );
}
