'use client';
import { clientSchema, communicationSchema, contactSchema, E, noteSchema } from '@ap/shared';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Empty, Facts, Figure, Figures, Load, PageHeader, Panel, Pill, useConfirm } from '@/components/app/bits';
import { DataTable, RowMenu, type RowAction } from '@/components/app/data-table';
import { DocumentsTable } from '@/components/app/documents-table';
import { FormDialog, opts, RecordForm, type Field } from '@/components/app/form';
import { PageTabs } from '@/components/app/tabs';
import { Button } from '@/components/ui/button';
import { useUser } from '@/lib/auth';
import { date, label, money, person, stamp, today } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { ClientDetail, Communication, Contact, Engagement, Invoice, Note, TaxRecord } from '@/lib/types';
import { clientFields, monthLabel } from '../form';

const contactFields: Field[] = [{ name: 'name', label: 'Name', required: true }, { name: 'position', label: 'Position' }, { name: 'email', label: 'Email', type: 'email' }, { name: 'phone', label: 'Phone' }, { name: 'isPrimary', label: 'Main contact', type: 'switch' }];

function Contacts({ c, edit }: { c: ClientDetail; edit: boolean }) {
  const [open, setOpen] = useState<Contact | null>(null); const confirm = useConfirm(); const send = useSend('Contact removed');
  const menu = (x: Contact): RowAction[] => [{ label: 'Edit', run: () => setOpen(x) }, { label: 'Remove', danger: true, run: () => void confirm({ title: `Remove ${x.name}?`, body: 'They will no longer be listed for this client.', action: 'Remove', danger: true }).then((ok) => ok && send.mutate({ method: 'DELETE', path: `/clients/${c.id}/contacts/${x.id}` })) }];
  return (
    <Panel title="Contacts" actions={edit && <FormDialog title="New contact" trigger={<Button variant="outline" size="sm">Add</Button>} schema={contactSchema} fields={contactFields} submit={{ path: `/clients/${c.id}/contacts`, success: 'Contact added' }} />}>
      {!c.contacts.length ? <Empty title="No contacts" body="Add the people you deal with." className="py-6" /> : <ul className="space-y-1">{c.contacts.map((x) => <li key={x.id} className="flex items-start justify-between gap-2 rounded-2xl bg-strip px-4 py-3"><div className="min-w-0 text-sm"><p className="font-medium">{x.name} {x.isPrimary && <Pill text="Main" />}</p><p className="text-xs text-muted-foreground">{x.position}</p>{x.email && <a className="block truncate text-xs hover:underline" href={`mailto:${x.email}`}>{x.email}</a>}{x.phone && <a className="text-xs hover:underline" href={`tel:${x.phone}`}>{x.phone}</a>}</div>{edit && <RowMenu items={menu(x)} label={`Actions for ${x.name}`} />}</li>)}</ul>}
      {open && <FormDialog open onOpenChange={() => setOpen(null)} title="Edit contact" schema={contactSchema} fields={contactFields} values={open} submit={{ method: 'PUT', path: `/clients/${c.id}/contacts/${open.id}`, success: 'Contact saved' }} />}
    </Panel>
  );
}
function History({ id }: { id: string }) {
  const r = useGet<Communication[]>(`/clients/${id}/communications`); const notes = useGet<Note[]>(`/clients/${id}/notes`); const [key, setKey] = useState(0);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Communication history" actions={<FormDialog title="Record a communication" trigger={<Button variant="outline" size="sm">Record</Button>} schema={communicationSchema} values={{ type: 'CALL', occurredAt: today() }}
        fields={[{ name: 'type', label: 'Type', type: 'select', options: opts(E.communicationType), required: true }, { name: 'occurredAt', label: 'Date', type: 'date', required: true }, { name: 'subject', label: 'Subject', required: true, wide: true }, { name: 'body', label: 'What was said', type: 'textarea' }]} submit={{ path: `/clients/${id}/communications`, success: 'Recorded' }} />}>
        <Load of={r}>{(list) => !list.length ? <Empty title="Nothing recorded" body="Log calls, meetings and letters so the team shares one history." className="py-6" /> : <ul className="max-h-[32rem] space-y-4 overflow-y-auto">{list.map((x) => <li key={x.id} className="border-l-2 pl-4"><p className="flex flex-wrap items-center gap-2 text-sm font-medium">{x.subject}<Pill text={label(x.type)} /></p><p className="text-xs text-muted-foreground">{date(x.occurredAt)}, {person(x.user)}</p>{x.body && <p className="mt-1 text-sm whitespace-pre-wrap">{x.body}</p>}</li>)}</ul>}</Load>
      </Panel>
      <Panel title="Notes">
        <RecordForm key={key} schema={noteSchema} fields={[{ name: 'body', label: 'New note', type: 'textarea', rows: 3, required: true }]} submit={{ path: `/clients/${id}/notes`, success: 'Note added' }} submitLabel="Add note" onDone={() => setKey(key + 1)} />
        <div className="mt-5"><Load of={notes} rows={2}>{(list) => <ul className="max-h-96 space-y-2 overflow-y-auto">{list.map((n) => <li key={n.id} className="rounded-2xl bg-strip px-4 py-3"><p className="text-sm break-words whitespace-pre-wrap">{n.body}</p><p className="mt-1 text-xs text-muted-foreground">{person(n.user)}, {stamp(n.createdAt)}</p></li>)}</ul>}</Load></div>
      </Panel>
    </div>
  );
}
export default function ClientPage() {
  const { id } = useParams<{ id: string }>(); const { can } = useUser(); const r = useGet<ClientDetail>(`/clients/${id}`); const confirm = useConfirm(); const send = useSend<void>();
  const edit = can('clients.write');
  return (
    <Load of={r} card>{(c) => {
      const archived = c.status === 'ARCHIVED';
      const flip = async () => { if (await confirm(archived ? { title: `Restore ${c.name}?`, body: 'The client becomes active again.', action: 'Restore' } : { title: `Archive ${c.name}?`, body: 'Records are kept, but no new work or invoices can be raised for this client.', action: 'Archive', danger: true })) send.mutate({ path: `/clients/${id}/${archived ? 'restore' : 'archive'}` }); };
      return (
        <>
          <PageHeader title={c.name} badge={<Pill value={c.status} />} back={{ href: '/clients', label: 'Clients' }} description={`${c.code} · ${label(c.type)} · ${label(c.tier)} tier`}
            actions={<>{can('clients.archive') && <Button variant="outline" onClick={() => void flip()}>{archived ? 'Restore' : 'Archive'}</Button>}{edit && !archived && <FormDialog wide title="Edit client" trigger={<Button>Edit</Button>} schema={clientSchema} fields={clientFields} values={{ ...c, yearEndMonth: c.yearEndMonth ? String(c.yearEndMonth) : '' }} submit={{ method: 'PUT', path: `/clients/${id}`, success: 'Client saved' }} />}</>} />
          {c.billing && <Figures><Figure label="Invoiced to date" value={money(c.billing.invoiced)} /><Figure label="Received" value={money(c.billing.paid)} /><Figure label="Outstanding" value={money(c.billing.outstanding)} /><Figure label="Payment terms" value={`${c.paymentTermsDays} days`} /></Figures>}
          <PageTabs label="Client sections" tabs={[
            { key: 'overview', label: 'Overview', content: (
              <div className="grid gap-5 lg:grid-cols-3">
                <Panel title="Company and tax details" className="lg:col-span-2"><Facts items={[['Industry', c.industry], ['Relationship manager', person(c.relationshipManager)], ['Email', c.email], ['Phone', c.phone], ['Address', [c.address, c.city, c.state].filter(Boolean).join(', ')], ['Registration number', c.registrationNumber], ['Incorporated', c.incorporationDate && date(c.incorporationDate)], ['TIN', c.tin], ['VAT number', c.vatNumber], ['Tax office', c.taxOffice], ['Year end', monthLabel(c.yearEndMonth)], ['Billing email', c.billingEmail], ['Billing address', c.billingAddress], ['Client since', date(c.createdAt)]]} /></Panel>
                <Contacts c={c} edit={edit && !archived} />
              </div>) },
            can('engagements.read') && { key: 'engagements', label: 'Engagements', content: <Panel><DataTable<Engagement> local caption="Engagements" path="/engagements" params={{ clientId: id }} href={(e) => `/engagements/${e.id}`} columns={[{ key: 'n', label: 'Engagement', sort: 'name', cell: (e) => e.name }, { key: 's', label: 'Service', cell: (e) => label(e.serviceType) }, { key: 'p', label: 'Partner', cell: (e) => person(e.partner) }, { key: 'e', label: 'Ends', sort: 'endDate', cell: (e) => date(e.endDate) }, { key: 'st', label: 'Status', cell: (e) => <Pill value={e.status} /> }]} empty={{ title: 'No engagements' }} /></Panel> },
            can('invoices.read') && { key: 'billing', label: 'Billing', content: <Panel><DataTable<Invoice> local caption="Invoices" path="/invoices" params={{ clientId: id }} href={(i) => `/invoices/${i.id}`} columns={[{ key: 'n', label: 'Invoice', sort: 'number', cell: (i) => i.number }, { key: 'd', label: 'Issued', sort: 'issueDate', cell: (i) => date(i.issueDate) }, { key: 'due', label: 'Due', sort: 'dueDate', cell: (i) => date(i.dueDate) }, { key: 't', label: 'Total', right: true, cell: (i) => money(i.total) }, { key: 'b', label: 'Balance', right: true, cell: (i) => money(i.balance) }, { key: 's', label: 'Status', cell: (i) => <Pill value={i.status} /> }]} empty={{ title: 'No invoices' }} /></Panel> },
            can('tax.read') && { key: 'tax', label: 'Tax', content: <Panel><DataTable<TaxRecord> local caption="Tax returns" path="/tax/records" params={{ clientId: id }} href={(t) => `/tax/${t.id}`} columns={[{ key: 't', label: 'Return', cell: (t) => `${label(t.taxType)} ${t.period}` }, { key: 'd', label: 'Due', sort: 'dueDate', cell: (t) => date(t.dueDate) }, { key: 'a', label: 'Tax due', right: true, cell: (t) => money(t.taxDue) }, { key: 's', label: 'Status', cell: (t) => <Pill value={t.status} /> }, { key: 'c', label: 'Compliance', cell: (t) => <Pill value={t.compliance} /> }]} empty={{ title: 'No tax records' }} /></Panel> },
            can('documents.read') && { key: 'documents', label: 'Documents', content: <Panel><DocumentsTable link={{ clientId: id }} /></Panel> },
            { key: 'history', label: 'Communication', content: <History id={id} /> },
          ]} />
        </>);
    }}</Load>
  );
}
