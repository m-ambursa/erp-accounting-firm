'use client';
import { bankAccountSchema } from '@ap/shared';
import Link from 'next/link';
import { Empty, Load, PageHeader, Pill } from '@/components/app/bits';
import { FormDialog } from '@/components/app/form';
import { useUser } from '@/lib/auth';
import { date, money } from '@/lib/format';
import { useGet } from '@/lib/hooks';
import type { Bank } from '@/lib/types';

export default function Banks() {
  const { can } = useUser(); const r = useGet<Bank[]>('/accounting/banks');
  const add = can('accounting.write') && <FormDialog add="Add bank account" title="Add a bank account" schema={bankAccountSchema} fields={[{ name: 'bankName', label: 'Bank', required: true }, { name: 'accountName', label: 'Account name', required: true }, { name: 'accountNumber', label: 'Account number', required: true }, { name: 'accountId', label: 'Ledger account', type: 'combo', source: 'accounts', filter: (a) => a.type === 'ASSET', required: true, help: 'The asset account that holds this balance.' }]} submit={{ path: '/accounting/banks', success: 'Bank account added' }} />;
  return (
    <>
      <PageHeader title="Bank accounts" description="Balances in the books, and what still has to be matched to bank statements." actions={add} />
      <Load of={r} card>{(list) => !list.length ? <div className="card"><Empty title="No bank accounts" body="Add one to receive payments and reconcile statements." action={add} /></div> : (
        <ul className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">{list.map((b) => <li key={b.id}><Link href={`/accounting/banks/${b.id}`} className="card block p-6 transition-colors hover:bg-accent"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate font-semibold">{b.accountName}</p><p className="text-xs text-muted-foreground">{b.bankName} · {b.accountNumber}</p></div>{b._count.statementLines > 0 ? <Pill tone="warn" text={`${b._count.statementLines} to match`} /> : <Pill tone="good" text="All matched" />}</div><p className="mt-6 text-2xl font-semibold tracking-tight">{money(b.balance)}</p><p className="mt-1 text-xs text-muted-foreground">Ledger {b.account.code}. {b.reconciliations[0] ? `Reconciled to ${date(b.reconciliations[0].statementDate)}` : 'Never reconciled'}</p></Link></li>)}</ul>)}</Load>
    </>
  );
}
