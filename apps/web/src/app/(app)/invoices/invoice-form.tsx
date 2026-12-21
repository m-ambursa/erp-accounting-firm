'use client';
import { invoiceSchema } from '@ap/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { Load, Panel } from '@/components/app/bits';
import { MiniTable } from '@/components/app/data-table';
import { RecordForm, type Field } from '@/components/app/form';
import { LineItems, netOf, SaleTotals, type LineColumn } from '@/components/app/lines';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useUser } from '@/lib/auth';
import { addDays, date, money, num, person, today } from '@/lib/format';
import { useGet, usePage } from '@/lib/hooks';
import type { ClientOption, EngagementOption, InvoiceDetail, TimeEntry } from '@/lib/types';

export const saleColumns: LineColumn[] = [{ name: 'description', label: 'Description', width: 'minmax(180px,3fr)' }, { name: 'quantity', label: 'Quantity', type: 'number', width: '84px' }, { name: 'unitPrice', label: 'Unit price', type: 'money', width: 'minmax(110px,1fr)' }, { name: 'discountPct', label: 'Discount %', type: 'number', width: '92px' }, { name: 'taxRate', label: 'VAT %', type: 'number', width: '76px' }];

/** Approved, unbilled time can be pulled in as lines; each entry can only ever be billed once. */
function UnbilledTime({ taxRate }: { taxRate: number }) {
  const form = useFormContext(); const { can } = useUser(); const engagementId = useWatch({ name: 'engagementId' }) as string; const [ids, setIds] = useState<string[]>([]);
  const r = usePage<TimeEntry>(engagementId && can('time.approve') && can('engagements.financials') ? '/timesheets' : null, { scope: 'team', status: 'APPROVED', unbilled: true, engagementId, pageSize: 100 });
  const used = (useWatch({ name: 'timeEntryIds' }) ?? []) as string[]; const rows = r.data?.data.filter((t) => !used.includes(t.id)) ?? [];
  if (!engagementId || !rows.length) return null;
  const add = () => {
    const picked = rows.filter((t) => ids.includes(t.id)); const groups = new Map<string, TimeEntry[]>(); for (const t of picked) { const k = `${t.userId}|${t.billRate}`; groups.set(k, [...(groups.get(k) ?? []), t]); }
    const lines = [...groups.values()].map((g) => ({ description: `Professional services, ${person(g[0]!.user)}`, quantity: String(g.reduce((s, t) => s + Number(t.hours), 0)), unitPrice: g[0]!.billRate ?? '0', discountPct: '0', taxRate: String(taxRate) }));
    const now = (form.getValues('items') as Record<string, unknown>[]).filter((l) => l.description || Number(l.unitPrice));
    form.setValue('items', [...now, ...lines], { shouldDirty: true }); form.setValue('timeEntryIds', [...used, ...ids], { shouldDirty: true }); setIds([]);
  };
  return (
    <Panel title="Unbilled time" description="Approved time on this engagement that no invoice covers yet." actions={<Button type="button" size="sm" variant="outline" disabled={!ids.length} onClick={add}>Add {ids.length || ''} to invoice</Button>} className="bg-strip">
      <div className="max-h-64 overflow-y-auto"><MiniTable caption="Unbilled time" rows={rows} keyOf={(t) => t.id} columns={[{ key: 'c', label: '', cell: (t) => <Checkbox aria-label={`${person(t.user)}, ${num(t.hours)} hours on ${date(t.date)}`} checked={ids.includes(t.id)} onCheckedChange={(c) => setIds(c ? [...ids, t.id] : ids.filter((x) => x !== t.id))} /> }, { key: 'd', label: 'Date', cell: (t) => date(t.date) }, { key: 'w', label: 'Person', cell: (t) => person(t.user) }, { key: 't', label: 'Work', cell: (t) => t.description }, { key: 'h', label: 'Hours', right: true, cell: (t) => num(t.hours) }, { key: 'v', label: 'Value', right: true, cell: (t) => money(Number(t.hours) * Number(t.billRate ?? 0)) }]} /></div>
    </Panel>
  );
}
export function useSaleFields(dates: Field[]): Field[] {
  const { can } = useUser(); const clients = useGet<ClientOption[]>('/clients/options'); const eng = useGet<EngagementOption[]>(can('engagements.read') ? '/engagements/options' : null);
  return [
    { name: 'clientId', label: 'Client', type: 'combo', source: 'clients', required: true, onPick: (v, f) => { const c = clients.data?.find((x) => x.id === v); const start = f.getValues('issueDate') as string | undefined; if (c && start) f.setValue('dueDate', addDays(start, c.paymentTermsDays)); if (eng.data?.find((e) => e.id === f.getValues('engagementId'))?.clientId !== v) f.setValue('engagementId', ''); } },
    ...(can('engagements.read') ? [{ name: 'engagementId', label: 'Engagement', type: 'combo', source: 'engagements', onPick: (v, f) => { const e = eng.data?.find((x) => x.id === v); if (e) { f.setValue('clientId', e.clientId, { shouldValidate: true }); const c = clients.data?.find((x) => x.id === e.clientId); const start = f.getValues('issueDate') as string | undefined; if (c && start) f.setValue('dueDate', addDays(start, c.paymentTermsDays)); } } } satisfies Field] : []),
    ...dates,
  ];
}
export function InvoiceForm({ invoice }: { invoice?: InvoiceDetail }) {
  const router = useRouter(); const defaults = useGet<{ taxRate: number }>('/invoices/defaults');
  const fields = useSaleFields([{ name: 'issueDate', label: 'Issue date', type: 'date', required: true }, { name: 'dueDate', label: 'Due date', type: 'date', required: true }, { name: 'notes', label: 'Notes on the invoice', type: 'textarea', rows: 2 }]);
  return (
    <Load of={defaults} card>{({ taxRate }) => { const blank = { description: '', quantity: '1', unitPrice: '', discountPct: '0', taxRate: String(taxRate) }; return (
      <Panel>
        <RecordForm<{ id: string }> schema={invoiceSchema} fields={fields} submitLabel="Save draft" submit={invoice ? { method: 'PUT', path: `/invoices/${invoice.id}`, success: 'Draft saved' } : { path: '/invoices', success: 'Draft created' }} onCancel={() => router.push(invoice ? `/invoices/${invoice.id}` : '/invoices')} onDone={(r) => router.push(`/invoices/${invoice?.id ?? r.id}`)}
          values={invoice ? { clientId: invoice.clientId, engagementId: invoice.engagementId, issueDate: invoice.issueDate, dueDate: invoice.dueDate, notes: invoice.notes, items: invoice.items.map(({ description, quantity, unitPrice, discountPct, taxRate: t }) => ({ description, quantity, unitPrice, discountPct, taxRate: t })), timeEntryIds: invoice.timeEntries.map((t) => t.id) } : { issueDate: today(), dueDate: addDays(today(), 30), items: [blank], timeEntryIds: [] }}>
          <UnbilledTime taxRate={taxRate} />
          <LineItems name="items" columns={saleColumns} blank={blank} amountOf={netOf}><SaleTotals /></LineItems>
        </RecordForm>
      </Panel>); }}</Load>
  );
}
