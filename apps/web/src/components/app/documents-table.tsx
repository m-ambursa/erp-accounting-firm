'use client';
import { DOCUMENT_CATEGORIES, documentSchema, documentUpdateSchema } from '@ap/shared';
import { Download, Eye, FileUp, Loader2, Lock } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { date, daysUntil, fileSize, person, stamp } from '@/lib/format';
import { errorText, useDownload, useGet, useSend } from '@/lib/hooks';
import type { DirectoryUser, Doc, DocDetail, Folders } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Alert, Facts, Load, Loading, Pill, useConfirm } from './bits';
import { DataTable } from './data-table';
import { applyErrors, defaultsFor, Fields, FormDialog, opts, resolverFor, type Field } from './form';

export interface DocLink { clientId?: string; engagementId?: string; employeeId?: string; taxRecordId?: string; workingPaperId?: string; folderId?: string }
const MAX = 25 * 1024 * 1024;
const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.csv,.docx,.xlsx,.doc,.xls';
const categories = DOCUMENT_CATEGORIES.map((c) => ({ value: c, label: c }));

function FilePick({ file, onChange, error }: { file: File | null; onChange: (f: File | null) => void; error?: string }) {
  const input = useRef<HTMLInputElement>(null); const [over, setOver] = useState(false);
  return (
    <div className="space-y-1.5"><Label htmlFor="file">File</Label>
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); onChange(e.dataTransfer.files[0] ?? null); }} className={cn('flex flex-col items-center gap-2 rounded-xl border border-dashed border-input px-4 py-6 text-center text-sm', over && 'bg-accent')}>
        <FileUp className="size-5 text-muted-foreground" aria-hidden />
        {file ? <p className="font-medium break-all">{file.name} <span className="font-normal text-muted-foreground">({fileSize(file.size)})</span></p> : <p className="text-muted-foreground">Drop a file here, up to 25 MB</p>}
        <input ref={input} id="file" type="file" accept={ACCEPT} className="sr-only" onChange={(e) => onChange(e.target.files?.[0] ?? null)} /><Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}>{file ? 'Choose another' : 'Choose a file'}</Button>
      </div>{error && <p className="text-xs text-bad" role="alert">{error}</p>}</div>
  );
}
const check = (f: File | null) => (!f ? 'Choose a file' : f.size > MAX ? 'The file is larger than 25 MB' : f.size === 0 ? 'The file is empty' : '');
export function UploadDialog({ link = {}, trigger, category, pickLinks }: { link?: DocLink; trigger?: ReactNode; category?: string; pickLinks?: boolean }) {
  const { can } = useUser(); const [open, setOpen] = useState(false); const [file, setFile] = useState<File | null>(null); const [fileError, setFileError] = useState(''); const [failure, setFailure] = useState('');
  const fields: Field[] = [{ name: 'name', label: 'Name', required: true, wide: true }, { name: 'category', label: 'Category', type: 'select', options: categories, required: true }, { name: 'expiresAt', label: 'Expires on', type: 'date' },
    ...(pickLinks && can('clients.read') ? [{ name: 'clientId', label: 'Client', type: 'combo', source: 'clients' } satisfies Field] : []),
    ...(pickLinks && can('engagements.read') ? [{ name: 'engagementId', label: 'Engagement', type: 'combo', source: 'engagements' } satisfies Field] : []),
    { name: 'restricted', label: 'Restricted', type: 'switch', help: 'Only you, people you name and senior staff can open it.' }];
  const values = defaultsFor(fields, { category: category ?? 'Correspondence' });
  const form = useForm({ resolver: resolverFor(documentSchema), defaultValues: values });
  const send = useSend('Document uploaded', { quiet: true });
  const reset = () => { form.reset(values); setFile(null); setFailure(''); setFileError(''); };
  const go = form.handleSubmit(async (v) => {
    const bad = check(file); setFileError(bad); if (bad) return;
    const body = new FormData(); for (const [k, x] of Object.entries({ ...v, ...link })) if (x !== null && x !== undefined && x !== '') body.set(k, String(x)); body.set('file', file!);
    setFailure(''); try { await send.mutateAsync({ path: '/documents', body }); setOpen(false); reset(); } catch (e) { setFailure(applyErrors(e, form)); }
  });
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
      <DialogTrigger asChild>{trigger ?? <Button><FileUp />Upload</Button>}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>Upload a document</DialogTitle><DialogDescription>PDF, images, CSV, Word and Excel files. Each upload is kept as a version.</DialogDescription></DialogHeader>
        <FormProvider {...form}><form onSubmit={(e) => { e.stopPropagation(); void go(e); }} noValidate className="space-y-5">
          <FilePick file={file} error={fileError} onChange={(f) => { setFile(f); setFileError(f ? check(f) : ''); if (f && !form.getValues('name')) form.setValue('name', f.name.replace(/\.[^.]+$/, '')); }} /><Fields fields={fields} />
          {failure && <Alert tone="bad">{failure}</Alert>}<div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={send.isPending}>{send.isPending && <Loader2 className="animate-spin" />}Upload</Button></div>
        </form></FormProvider>
      </DialogContent>
    </Dialog>
  );
}
function NewVersion({ id }: { id: string }) {
  const [open, setOpen] = useState(false); const [file, setFile] = useState<File | null>(null); const [error, setError] = useState(''); const send = useSend('New version uploaded', { quiet: true });
  const go = async () => { const bad = check(file); setError(bad); if (bad) return; const body = new FormData(); body.set('file', file!); try { await send.mutateAsync({ path: `/documents/${id}/versions`, body }); setOpen(false); setFile(null); } catch (e) { setError(errorText(e)); } };
  return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button size="sm" variant="outline">New version</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Upload a new version</DialogTitle><DialogDescription>Earlier versions stay available.</DialogDescription></DialogHeader><FilePick file={file} onChange={setFile} error={error} /><div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={() => void go()} disabled={send.isPending}>Upload</Button></div></DialogContent></Dialog>;
}
function Move({ d }: { d: DocDetail }) {
  const [open, setOpen] = useState(false); const [at, setAt] = useState<string | null>(null); const r = useGet<Folders>(open ? '/folders' : null, { parentId: at ?? undefined }); const send = useSend('Document moved');
  const line = 'block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-accent';
  return <Dialog open={open} onOpenChange={(o) => { setOpen(o); setAt(null); }}><DialogTrigger asChild><Button size="sm" variant="outline">Move</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Move to a folder</DialogTitle><DialogDescription>{r.data?.path.length ? `In ${r.data.path.map((p) => p.name).join(' / ')}` : 'Choose a folder.'}</DialogDescription></DialogHeader><Load of={r} rows={3}>{(f) => <div className="max-h-72 overflow-y-auto rounded-xl border p-1">{at && <button className={line} onClick={() => setAt(f.path.at(-2)?.id ?? null)}>Back</button>}{f.folders.map((x) => <button key={x.id} className={line} onClick={() => setAt(x.id)}>{x.name}<span className="text-muted-foreground">{x.client ? `, ${x.client.name}` : ''}</span></button>)}{!f.folders.length && <p className="px-3 py-2 text-sm text-muted-foreground">No folders inside.</p>}</div>}</Load><div className="flex justify-end"><Button disabled={send.isPending || at === d.folderId} onClick={() => send.mutate({ method: 'PATCH', path: `/documents/${d.id}`, body: { folderId: at } }, { onSuccess: () => setOpen(false) })}>{at ? 'Move here' : 'Take out of folders'}</Button></div></DialogContent></Dialog>;
}
function Preview({ id, name, mime, onClose }: { id: string; name: string; mime: string; onClose: () => void }) {
  const [url, setUrl] = useState(''); const [error, setError] = useState('');
  useEffect(() => { let made = ''; let live = true; api.blob(`/documents/${id}/file?preview=true`).then(({ blob }) => { if (!live) return; made = URL.createObjectURL(blob); setUrl(made); }).catch((e) => { if (live) setError(errorText(e)); }); return () => { live = false; if (made) URL.revokeObjectURL(made); }; }, [id]);
  return (
    <Dialog open onOpenChange={onClose}><DialogContent className="flex h-[90dvh] flex-col sm:max-w-4xl"><DialogHeader><DialogTitle>{name}</DialogTitle><DialogDescription className="sr-only">Preview</DialogDescription></DialogHeader>
      {error ? <Alert tone="bad">{error}</Alert> : !url ? <Loading /> : mime.startsWith('image/') ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={url} alt={name} className="min-h-0 flex-1 object-contain" /> : <iframe src={url} title={name} className="min-h-0 flex-1 rounded-xl border bg-white" />}
    </DialogContent></Dialog>
  );
}
const canPreview = (mime: string) => /^(application\/pdf|image\/(png|jpeg|webp))$/.test(mime);

export function DocumentSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { user, can } = useUser(); const r = useGet<DocDetail>(`/documents/${id}`); const people = useGet<DirectoryUser[]>('/users/directory'); const dl = useDownload(); const confirm = useConfirm(); const send = useSend('Done'); const [preview, setPreview] = useState(false);
  return (
    <Sheet open onOpenChange={onClose}><SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
      <SheetHeader><SheetTitle className="pr-8 break-words">{r.data?.name ?? 'Document'}</SheetTitle><SheetDescription>{r.data?.category ?? 'Loading'}</SheetDescription></SheetHeader>
      <div className="space-y-6 px-4 pb-8"><Load of={r}>{(d) => { const v = d.versions[0]!; const decide = can('documents.approve') && d.status === 'PENDING' && d.createdById !== user.id; return (
        <>
          <div className="flex flex-wrap gap-2"><Pill value={d.status} />{d.restricted && <Pill tone="warn" text="Restricted" />}{d.expiresAt && <Pill tone={daysUntil(d.expiresAt) < 0 ? 'bad' : daysUntil(d.expiresAt) < 31 ? 'warn' : 'plain'} text={`${daysUntil(d.expiresAt) < 0 ? 'Expired' : 'Expires'} ${date(d.expiresAt)}`} />}</div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={dl.busy} onClick={() => void dl.run(`/documents/${id}/file`)}><Download />Download</Button>{canPreview(v.mimeType) && <Button size="sm" variant="outline" onClick={() => setPreview(true)}><Eye />Preview</Button>}
            {d.canManage && <NewVersion id={id} />}{d.canManage && <Move d={d} />}{d.canManage && (d.status === 'DRAFT' || d.status === 'REJECTED') && <Button size="sm" variant="outline" onClick={() => send.mutate({ path: `/documents/${id}/submit` })}>Send for approval</Button>}
            {d.canManage && <FormDialog title="Edit document" trigger={<Button size="sm" variant="outline">Edit</Button>} schema={documentUpdateSchema} values={{ ...d, grantUserIds: d.grants.map((g) => g.userId) }} transform={({ name, category, expiresAt, restricted, grantUserIds }) => ({ name, category, expiresAt, restricted, grantUserIds, folderId: d.folderId })} submit={{ method: 'PATCH', path: `/documents/${id}`, success: 'Document saved' }}
              fields={[{ name: 'name', label: 'Name', required: true, wide: true }, { name: 'category', label: 'Category', type: 'select', options: categories }, { name: 'expiresAt', label: 'Expires on', type: 'date' }, { name: 'restricted', label: 'Restricted', type: 'switch' }, { name: 'grantUserIds', label: 'People who may open it', type: 'checks', show: (x) => !!x.restricted, options: (people.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.title ?? undefined })) }]} />}
            {d.canManage && <Button size="sm" variant="ghost" className="text-bad" onClick={() => void confirm({ title: `Remove “${d.name}”?`, body: 'It disappears from every list. The stored versions are kept for the audit trail.', action: 'Remove', danger: true }).then((ok) => { if (ok) send.mutate({ method: 'DELETE', path: `/documents/${id}` }, { onSuccess: onClose }); })}>Remove</Button>}
          </div>
          {decide && <div className="flex gap-2 rounded-xl bg-strip p-3"><Button size="sm" onClick={() => send.mutate({ path: `/documents/${id}/decide`, body: { approve: true } })}>Approve</Button><Button size="sm" variant="outline" onClick={() => send.mutate({ path: `/documents/${id}/decide`, body: { approve: false } })}>Reject</Button></div>}
          <Facts items={[['Client', d.client?.name], ['Engagement', d.engagement?.name], ['Last change', stamp(d.updatedAt)], ['Shared with', d.grants.length ? d.grants.map((g) => person(g.user)).join(', ') : d.restricted ? 'No one else' : 'Everyone on the client']]} />
          <section><h3 className="mb-2 text-sm font-semibold">Versions</h3><ul className="space-y-1">{d.versions.map((x) => <li key={x.id} className="flex items-center gap-3 rounded-xl bg-strip px-3 py-2 text-sm"><div className="min-w-0 flex-1"><p className="truncate">{x.version}. {x.fileName}</p><p className="text-xs text-muted-foreground">{fileSize(x.size)}, {person(x.uploadedBy)}, {stamp(x.createdAt)}</p></div><Button variant="ghost" size="icon-sm" aria-label={`Download version ${x.version}`} onClick={() => void dl.run(`/documents/${id}/file?version=${x.version}`)}><Download /></Button></li>)}</ul></section>
          {d.accessLogs.length > 0 && <section><h3 className="mb-2 text-sm font-semibold">Opened by</h3><ul className="space-y-1 text-xs text-muted-foreground">{d.accessLogs.map((l) => <li key={l.id}>{person(l.user)} {l.action === 'PREVIEW' ? 'previewed' : 'downloaded'} version {l.version}, {stamp(l.createdAt)}</li>)}</ul></section>}
          {preview && <Preview id={id} name={d.name} mime={v.mimeType} onClose={() => setPreview(false)} />}
        </>); }}</Load></div>
    </SheetContent></Sheet>
  );
}
/** Documents attached to one record. */
export function DocumentsTable({ link, category }: { link: DocLink; category?: string }) {
  const { can } = useUser(); const [open, setOpen] = useState<string | null>(null);
  const upload = can('documents.write') && <UploadDialog link={link} category={category} trigger={<Button size="sm"><FileUp />Upload</Button>} />;
  return (
    <>
      <DataTable<Doc> local caption="Documents" path="/documents" params={{ ...link }} search="Search documents" toolbar={upload} filters={[{ key: 'category', label: 'Category', options: categories }]} onOpen={(d) => setOpen(d.id)} columns={docColumns} empty={{ title: 'No documents', body: 'Files added here are only visible to people who can open this record.' }} />
      {open && <DocumentSheet id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
export const docColumns = [
  { key: 'name', label: 'Name', sort: 'name', cell: (d: Doc) => <span className="inline-flex items-center gap-2">{d.name}{d.restricted && <Lock className="size-3.5 text-muted-foreground" aria-label="Restricted" />}</span> },
  { key: 'category', label: 'Category', sort: 'category', cell: (d: Doc) => d.category }, { key: 'client', label: 'Client', cell: (d: Doc) => d.client?.name ?? '—' }, { key: 'v', label: 'Version', right: true, cell: (d: Doc) => d.versions[0]?.version ?? '—' },
  { key: 'exp', label: 'Expires', sort: 'expiresAt', cell: (d: Doc) => date(d.expiresAt) }, { key: 'upd', label: 'Changed', sort: 'updatedAt', cell: (d: Doc) => date(d.updatedAt) }, { key: 'status', label: 'Status', sort: 'status', cell: (d: Doc) => <Pill value={d.status} /> },
];
export const docCategories = categories; export const docStatuses = opts(['DRAFT', 'PENDING', 'APPROVED', 'REJECTED']);
