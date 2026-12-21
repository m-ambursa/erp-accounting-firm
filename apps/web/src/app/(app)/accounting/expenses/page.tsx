'use client';
import { expenseSchema } from '@ap/shared';
import { PageHeader, Pill, useConfirm } from '@/components/app/bits';
import { DataTable } from '@/components/app/data-table';
import { FormDialog, opts, type Field } from '@/components/app/form';
import { useUser } from '@/lib/auth';
import { date, money, person, today } from '@/lib/format';
import { useSend } from '@/lib/hooks';
import type { Expense } from '@/lib/types';

export default function Expenses() {
  const { user, can } = useUser(); const confirm = useConfirm(); const send = useSend('Expense decided'); const all = can('payables.read') || can('expenses.approve');
  const add = <FormDialog add="New expense" title="New expense" schema={expenseSchema} values={{ date: today() }} submit={{ path: '/expenses', success: 'Expense sent for approval' }} fields={[{ name: 'date', label: 'Date', type: 'date', required: true }, { name: 'amount', label: 'Amount', type: 'money', required: true }, { name: 'accountId', label: 'Kind of expense', type: 'combo', source: 'accounts', filter: (a) => a.type === 'EXPENSE', required: true }, { name: 'bankAccountId', label: 'Paid from', type: 'combo', source: 'banks', required: true }, ...(can('engagements.read') ? [{ name: 'engagementId', label: 'Engagement', type: 'combo', source: 'engagements', wide: true, help: 'Choose one if the cost belongs to client work.' } satisfies Field] : []), { name: 'description', label: 'What it was for', type: 'textarea', rows: 2, required: true }]} />;
  const decide = (x: Expense, approve: boolean) => void confirm({ title: `${approve ? 'Approve' : 'Reject'} ${money(x.amount)}?`, body: `${x.description}, ${person(x.createdBy)}.${approve ? ' It is posted to the ledger.' : ''}`, action: approve ? 'Approve' : 'Reject', danger: !approve }).then((ok) => ok && send.mutate({ path: `/expenses/${x.id}/decide`, body: { approve } }));
  return (
    <>
      <PageHeader title="Expenses" description={all ? 'Spending submitted by staff. Approved expenses are posted to the ledger.' : 'Expenses you have submitted.'} actions={add} />
      <div className="card p-5 md:p-6"><DataTable<Expense> path="/expenses" caption="Expenses" search="Number or description" filters={[{ key: 'status', label: 'Status', options: opts(['SUBMITTED', 'APPROVED', 'REJECTED', 'REVERSED']) }, { key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }]}
        columns={[{ key: 'n', label: 'Expense', sort: 'number', cell: (x) => x.number }, { key: 'd', label: 'Date', sort: 'date', cell: (x) => date(x.date) }, { key: 't', label: 'Description', className: 'max-w-72', cell: (x) => <span className="line-clamp-2">{x.description}</span> }, { key: 'a', label: 'Account', cell: (x) => x.account.name }, { key: 'e', label: 'Engagement', cell: (x) => x.engagement?.name ?? '—' }, { key: 'w', label: 'Submitted by', cell: (x) => person(x.createdBy) }, { key: 'm', label: 'Amount', sort: 'amount', right: true, cell: (x) => money(x.amount) }, { key: 's', label: 'Status', sort: 'status', cell: (x) => <Pill value={x.status} /> }]}
        actions={can('expenses.approve') ? (x) => (x.status === 'SUBMITTED' && x.createdById !== user.id ? [{ label: 'Approve', run: () => decide(x, true) }, { label: 'Reject', danger: true, run: () => decide(x, false) }] : []) : undefined} empty={{ title: 'No expenses', action: add }} /></div>
    </>
  );
}
