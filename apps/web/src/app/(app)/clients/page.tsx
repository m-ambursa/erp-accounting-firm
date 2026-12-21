'use client';
import { clientSchema, E } from '@ap/shared';
import { useRouter } from 'next/navigation';
import { PageHeader, Pill } from '@/components/app/bits';
import { DataTable } from '@/components/app/data-table';
import { FormDialog, opts } from '@/components/app/form';
import { useUser } from '@/lib/auth';
import { label, person } from '@/lib/format';
import type { Client } from '@/lib/types';
import { clientFields, newClient } from './form';

export default function Clients() {
  const { can } = useUser(); const router = useRouter();
  const add = can('clients.write') && <FormDialog<Client> wide add="New client" title="New client" schema={clientSchema} fields={clientFields} values={newClient} submit={{ path: '/clients', success: 'Client created' }} onDone={(c) => router.push(`/clients/${c.id}`)} />;
  return (
    <>
      <PageHeader title="Clients" description={can('clients.read_all') ? 'Every client of the firm.' : 'Clients you manage or work for.'} actions={add} />
      <div className="card p-5 md:p-6">
        <DataTable<Client> path="/clients" caption="Clients" search="Name, code or TIN" href={(c) => `/clients/${c.id}`}
          filters={[{ key: 'status', label: 'Status', options: opts(E.clientStatus) }, { key: 'type', label: 'Type', options: opts(E.clientType) }, { key: 'tier', label: 'Tier', options: opts(E.clientTier) }]}
          columns={[
            { key: 'name', label: 'Client', sort: 'name', cell: (c) => c.name }, { key: 'code', label: 'Code', sort: 'code', cell: (c) => <span className="nums text-muted-foreground">{c.code}</span> }, { key: 'type', label: 'Type', sort: 'type', cell: (c) => label(c.type) },
            { key: 'industry', label: 'Industry', cell: (c) => c.industry ?? '—' }, { key: 'rm', label: 'Manager', cell: (c) => person(c.relationshipManager) }, { key: 'eng', label: 'Engagements', right: true, cell: (c) => c._count?.engagements ?? 0 },
            { key: 'tier', label: 'Tier', sort: 'tier', cell: (c) => label(c.tier) }, { key: 'status', label: 'Status', sort: 'status', cell: (c) => <Pill value={c.status} /> },
          ]}
          empty={{ title: 'No clients yet', body: can('clients.write') ? 'Add the first client to start planning work and billing.' : 'You have not been assigned to any client.', action: add }} />
      </div>
    </>
  );
}
