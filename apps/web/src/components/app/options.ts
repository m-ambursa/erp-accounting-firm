'use client';
import { useMemo } from 'react';
import { useGet, usePage, useDebounced } from '@/lib/hooks';
import type { AccountOption, BankOption, ClientOption, DirectoryUser, Employee, EngagementOption, Vendor } from '@/lib/types';

export interface Option { value: string; label: string; hint?: string }
export type Source = 'clients' | 'engagements' | 'users' | 'accounts' | 'banks' | 'vendors' | 'employees';
const PATH: Record<Source, string> = { clients: '/clients/options', engagements: '/engagements/options', users: '/users/directory', accounts: '/accounting/accounts/options', banks: '/accounting/banks/options', vendors: '/vendors', employees: '/employees' };
const PAGED = new Set<Source>(['vendors', 'employees']);

/** Choices for a picker. Vendors and employees can be many, so those search on the server. */
export function useOptions(source: Source | undefined, search: string, filter?: (raw: Record<string, unknown>) => boolean) {
  const q = useDebounced(search);
  const paged = !!source && PAGED.has(source);
  const all = useGet<unknown[]>(source && !paged ? PATH[source] : null);
  const some = usePage<unknown>(paged ? PATH[source] : null, { q, pageSize: 50, order: 'asc' });
  const raw = (paged ? some.data?.data : all.data) as unknown[] | undefined;
  const options = useMemo(() => {
    const rows = filter ? raw?.filter((r) => filter(r as Record<string, unknown>)) : raw;
    return (rows ?? []).map((r): Option => {
      switch (source) {
        case 'clients': { const x = r as ClientOption; return { value: x.id, label: x.name, hint: x.code }; }
        case 'engagements': { const x = r as EngagementOption; return { value: x.id, label: x.name, hint: x.client.name }; }
        case 'users': { const x = r as DirectoryUser; return { value: x.id, label: x.name, hint: x.title ?? undefined }; }
        case 'accounts': { const x = r as AccountOption; return { value: x.id, label: `${x.code} ${x.name}` }; }
        case 'banks': { const x = r as BankOption; return { value: x.id, label: x.accountName, hint: x.bankName }; }
        case 'vendors': { const x = r as Vendor; return { value: x.id, label: x.name }; }
        default: { const x = r as Employee; return { value: x.id, label: `${x.firstName} ${x.lastName}`, hint: x.jobTitle?.name }; }
      }
    });
  }, [raw, source, filter]);
  return { options, loading: paged ? some.isPending : !!source && all.isPending, failed: paged ? some.isError : all.isError, remote: paged };
}
