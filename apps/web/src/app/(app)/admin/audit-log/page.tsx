'use client';
import { useState } from 'react';
import { Facts, PageHeader, Panel, Pill } from '@/components/app/bits';
import { DataTable, MiniTable } from '@/components/app/data-table';
import { PageTabs } from '@/components/app/tabs';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { label, person, stamp } from '@/lib/format';
import type { Activity, LoginEvent } from '@/lib/types';

const MODULES = ['clients', 'engagements', 'invoices', 'payments', 'accounting', 'payables', 'tax', 'audit', 'hr', 'payroll', 'documents', 'admin'].map((m) => ({ value: m, label: m === 'hr' ? 'People' : label(m) }));
const text = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const words = (k: string) => label(k.replace(/([A-Z])/g, '_$1'));
const DATES = [{ key: 'from', label: 'From', type: 'date' as const }, { key: 'to', label: 'To', type: 'date' as const }];
export default function AuditLog() {
  const [open, setOpen] = useState<Activity | null>(null);
  return (
    <>
      <PageHeader title="Audit log" description="Entries can be added but never edited or removed, even in the database." />
      <PageTabs label="Audit log" tabs={[
        { key: 'activity', label: 'Activity', content: <Panel><DataTable<Activity> local path="/audit-logs" caption="Activity" search="Search activity" onOpen={setOpen} filters={[{ key: 'module', label: 'Area', options: MODULES }, { key: 'userId', label: 'Person', source: 'users' }, ...DATES]} columns={[{ key: 's', label: 'What happened', className: 'max-w-xl', cell: (a) => a.summary }, { key: 'm', label: 'Area', cell: (a) => (a.module === 'hr' ? 'People' : label(a.module)) }, { key: 'u', label: 'Person', cell: (a) => (a.user ? person(a.user) : 'System') }, { key: 'd', label: 'When', cell: (a) => <span className="whitespace-nowrap">{stamp(a.createdAt)}</span> }]} empty={{ title: 'Nothing logged yet' }} /></Panel> },
        { key: 'logins', label: 'Sign-ins', content: <Panel><DataTable<LoginEvent> local path="/audit-logs/logins" caption="Sign-ins" search="Search by email" filters={DATES} columns={[{ key: 'e', label: 'Email', cell: (l) => l.email }, { key: 's', label: 'Result', cell: (l) => <Pill tone={l.success ? 'good' : 'bad'} text={l.success ? 'Signed in' : 'Refused'} /> }, { key: 'r', label: 'Reason', cell: (l) => l.reason ?? '—' }, { key: 'i', label: 'Address', cell: (l) => l.ip ?? '—' }, { key: 'd', label: 'When', cell: (l) => stamp(l.createdAt) }]} empty={{ title: 'No sign-ins yet' }} /></Panel> },
      ]} />
      <Sheet open={!!open} onOpenChange={() => setOpen(null)}><SheetContent className="w-full overflow-y-auto sm:max-w-lg">{open && <><SheetHeader><SheetTitle className="pr-8">{open.summary}</SheetTitle><SheetDescription>{stamp(open.createdAt)}</SheetDescription></SheetHeader><div className="space-y-6 px-4 pb-8"><Facts items={[['Person', open.user ? person(open.user) : 'System'], ['Address', open.ip], ['Action', open.action], ['Record', `${open.entityType} ${open.entityId ?? ''}`]]} />{open.changes && Object.keys(open.changes).length > 0 && <MiniTable caption="Changes" rows={Object.entries(open.changes)} keyOf={([k]) => k} columns={[{ key: 'k', label: 'Field', cell: ([k]) => words(k) }, { key: 'f', label: 'Before', className: 'break-words', cell: ([, v]) => text(v.from) }, { key: 't', label: 'After', className: 'break-words', cell: ([, v]) => text(v.to) }]} />}</div></>}</SheetContent></Sheet>
    </>
  );
}
