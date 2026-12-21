'use client';
import { useParams } from 'next/navigation';
import { Alert, Load, PageHeader } from '@/components/app/bits';
import { useGet } from '@/lib/hooks';
import type { JournalDetail } from '@/lib/types';
import { JournalForm } from '../../journal-form';
export default function EditJournal() {
  const { id } = useParams<{ id: string }>(); const r = useGet<JournalDetail>(`/accounting/journals/${id}`);
  return <><PageHeader title="Edit draft entry" back={{ href: `/accounting/journals/${id}`, label: 'Entry' }} /><Load of={r} card>{(j) => (j.status === 'DRAFT' ? <JournalForm key={j.id} entry={j} /> : <Alert>Only drafts can be edited. Reverse a posted entry to correct it.</Alert>)}</Load></>;
}
