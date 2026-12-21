'use client';
import { accountSchema, accountUpdateSchema, E } from '@ap/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Load, PageHeader, Panel, Pill } from '@/components/app/bits';
import { MiniTable, RowMenu, type RowAction } from '@/components/app/data-table';
import { FormDialog, opts, type Field } from '@/components/app/form';
import { Input } from '@/components/ui/input';
import { useUser } from '@/lib/auth';
import { figure, label } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { Account } from '@/lib/types';

const GROUP: Record<string, string> = { ASSET: 'Assets', LIABILITY: 'Liabilities', EQUITY: 'Equity', INCOME: 'Income', EXPENSE: 'Expenses' };
export default function ChartOfAccounts() {
  const { can } = useUser(); const r = useGet<Account[]>('/accounting/accounts'); const [q, setQ] = useState(''); const [edit, setEdit] = useState<Account | null>(null); const send = useSend('Account updated'); const write = can('accounting.write');
  const heads = r.data?.filter((a) => a.isHeading || !a.parentId).map((a) => ({ value: a.id, label: `${a.code} ${a.name}` })) ?? [];
  const common: Field[] = [{ name: 'name', label: 'Name', required: true }, { name: 'category', label: 'Statement heading', help: 'Groups the account on financial statements.' }, { name: 'cashFlow', label: 'Cash flow section', type: 'select', options: opts(E.cashFlow) }, { name: 'description', label: 'Description', wide: true }];
  const menu = (a: Account): RowAction[] => [{ label: 'Edit', run: () => setEdit(a) }, ...(a.isSystem ? [] : [{ label: a.isActive ? 'Retire' : 'Bring back', run: () => send.mutate({ method: 'PATCH', path: `/accounting/accounts/${a.id}`, body: { isActive: !a.isActive } }) }])];
  return (
    <>
      <PageHeader title="Chart of accounts" description="Every account in the firm’s books, with its current balance." actions={write && <FormDialog add="New account" title="New account" schema={accountSchema} values={{ type: 'EXPENSE', cashFlow: 'OPERATING' }} submit={{ path: '/accounting/accounts', success: 'Account created' }} fields={[{ name: 'code', label: 'Code', required: true }, { name: 'type', label: 'Type', type: 'select', options: opts(E.accountType), required: true }, { name: 'parentId', label: 'Under heading', type: 'combo', options: heads }, ...common]} />} />
      <div className="mb-4"><Input type="search" className="max-w-xs rounded-full bg-card px-4" placeholder="Filter by code or name" aria-label="Filter by code or name" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <Load of={r} card rows={10}>{(all) => { const list = all.filter((a) => `${a.code} ${a.name}`.toLowerCase().includes(q.trim().toLowerCase())); return (
        <div className="space-y-5">
          {!list.length && <Panel><p className="py-6 text-center text-sm text-muted-foreground">No account matches.</p></Panel>}
          {E.accountType.map((t) => { const rows = list.filter((a) => a.type === t); return rows.length > 0 && <Panel key={t} title={GROUP[t]}><MiniTable caption={GROUP[t]!} rows={rows} keyOf={(a) => a.id} columns={[
            { key: 'c', label: 'Code', className: 'w-24', cell: (a) => <span className="nums">{a.code}</span> }, { key: 'n', label: 'Account', cell: (a) => (a.isHeading ? <b className="font-semibold">{a.name}</b> : <Link href={`/accounting/ledger?account=${a.id}`} className="pl-4 hover:underline">{a.name}</Link>) }, { key: 'g', label: 'Heading', cell: (a) => (a.isHeading ? '' : a.category) }, { key: 'f', label: 'Cash flow', cell: (a) => (a.isHeading ? '' : label(a.cashFlow)) }, { key: 's', label: '', cell: (a) => !a.isActive && <Pill text="Retired" /> },
            { key: 'b', label: 'Balance', right: true, cell: (a) => (a.isHeading ? '' : figure(a.balance)) }, ...(write ? [{ key: 'm', label: '', right: true, className: 'w-10', cell: (a: Account) => <RowMenu items={menu(a)} label={`Actions for ${a.name}`} /> }] : [])]} /></Panel>; })}
        </div>); }}</Load>
      {edit && <FormDialog open onOpenChange={() => setEdit(null)} title={`${edit.code} ${edit.name}`} schema={accountUpdateSchema} fields={common} values={{ name: edit.name, category: edit.category, cashFlow: edit.cashFlow, description: edit.description }} submit={{ method: 'PATCH', path: `/accounting/accounts/${edit.id}`, success: 'Account saved' }} />}
    </>
  );
}
