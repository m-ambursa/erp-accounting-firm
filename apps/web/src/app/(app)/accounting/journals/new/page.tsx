'use client';
import { PageHeader } from '@/components/app/bits';
import { JournalForm } from '../journal-form';
export default function NewJournal() { return <><PageHeader title="New journal entry" back={{ href: '/accounting/journals', label: 'Journal entries' }} description="Debits and credits must be equal. Balances change only when the entry is posted." /><JournalForm /></>; }
