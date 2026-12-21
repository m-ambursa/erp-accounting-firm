'use client';
import { journalSchema } from '@ap/shared';
import { useRouter } from 'next/navigation';
import { Panel } from '@/components/app/bits';
import { RecordForm } from '@/components/app/form';
import { JournalTotals, LineItems } from '@/components/app/lines';
import { today } from '@/lib/format';
import type { JournalDetail } from '@/lib/types';

const blank = { accountId: '', description: '', debit: '', credit: '' }; const show = (v: string) => (Number(v) ? v : '');
export function JournalForm({ entry }: { entry?: JournalDetail }) {
  const router = useRouter();
  return (
    <Panel><RecordForm<{ id: string }> schema={journalSchema} submitLabel="Save draft" onCancel={() => router.push(entry ? `/accounting/journals/${entry.id}` : '/accounting/journals')} onDone={(j) => router.push(`/accounting/journals/${entry?.id ?? j.id}`)}
      fields={[{ name: 'date', label: 'Date', type: 'date', required: true }, { name: 'type', label: 'Type', type: 'select', options: [{ value: 'GENERAL', label: 'General' }, { value: 'ADJUSTING', label: 'Adjusting' }] }, { name: 'description', label: 'Description', required: true }, { name: 'reference', label: 'Reference' }]}
      values={entry ? { date: entry.date, type: entry.type, description: entry.description, reference: entry.reference, lines: entry.lines.map((l) => ({ accountId: l.accountId, description: l.description, debit: show(l.debit), credit: show(l.credit) })) } : { date: today(), type: 'GENERAL', lines: [blank, blank] }} submit={entry ? { method: 'PUT', path: `/accounting/journals/${entry.id}`, success: 'Draft saved' } : { path: '/accounting/journals', success: 'Draft created' }}>
      <LineItems name="lines" min={2} blank={blank} columns={[{ name: 'accountId', label: 'Account', type: 'account', width: 'minmax(200px,2fr)' }, { name: 'description', label: 'Line note', width: 'minmax(140px,1.6fr)' }, { name: 'debit', label: 'Debit', type: 'money', width: 'minmax(110px,1fr)' }, { name: 'credit', label: 'Credit', type: 'money', width: 'minmax(110px,1fr)' }]}><JournalTotals /></LineItems>
    </RecordForm></Panel>
  );
}
