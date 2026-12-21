'use client';
import { billPaymentSchema, billSchema, reverseSchema, vendorSchema } from '@ap/shared';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Facts, Load, PageHeader, Panel, Pill, useConfirm } from '@/components/app/bits';
import { DataTable, MiniTable } from '@/components/app/data-table';
import { FormDialog, opts, RecordForm, type Field } from '@/components/app/form';
import { LineItems, netOf, SaleTotals } from '@/components/app/lines';
import { reverseFields } from '@/components/app/money-fields';
import { PageTabs } from '@/components/app/tabs';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useUser } from '@/lib/auth';
import { addDays, date, daysUntil, figure, money, today } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { Bill, BillDetail, Vendor } from '@/lib/types';

const vendorFields: Field[] = [{ name: 'name', label: 'Name', required: true, wide: true }, { name: 'email', label: 'Email', type: 'email' }, { name: 'phone', label: 'Phone' }, { name: 'address', label: 'Address', wide: true }, { name: 'tin', label: 'Tax identification number' }, { name: 'isActive', label: 'Active', type: 'switch' }];
const unpaid = (b: Bill) => b.status === 'APPROVED' || b.status === 'PARTIALLY_PAID';

function NewBill({ onClose }: { onClose: () => void }) {
  const blank = { accountId: '', description: '', amount: '', taxRate: '0' };
  return (
    <Dialog open onOpenChange={onClose}><DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-4xl"><DialogHeader><DialogTitle>New bill</DialogTitle><DialogDescription>The bill enters the ledger once someone else approves it.</DialogDescription></DialogHeader>
      <RecordForm schema={billSchema} onCancel={onClose} onDone={onClose} submitLabel="Save bill" submit={{ path: '/bills', success: 'Bill saved for approval' }} values={{ issueDate: today(), dueDate: addDays(today(), 30), items: [blank] }}
        fields={[{ name: 'vendorId', label: 'Vendor', type: 'combo', source: 'vendors', required: true }, { name: 'vendorRef', label: 'Vendor’s invoice number' }, { name: 'issueDate', label: 'Bill date', type: 'date', required: true }, { name: 'dueDate', label: 'Due date', type: 'date', required: true }]}>
        <LineItems name="items" blank={blank} amountOf={netOf} columns={[{ name: 'accountId', label: 'Account', type: 'account', width: 'minmax(180px,2fr)' }, { name: 'description', label: 'Description', width: 'minmax(150px,2fr)' }, { name: 'amount', label: 'Net amount', type: 'money', width: 'minmax(110px,1fr)' }, { name: 'taxRate', label: 'VAT %', type: 'number', width: '80px' }]}><SaleTotals /></LineItems>
      </RecordForm></DialogContent></Dialog>
  );
}
function BillSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { user, can } = useUser(); const r = useGet<BillDetail>(`/bills/${id}`); const confirm = useConfirm(); const approve = useSend('Bill approved'); const canApprove = can('payables.approve');
  return (
    <Sheet open onOpenChange={onClose}><SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-xl"><SheetHeader><SheetTitle>{r.data?.number ?? 'Bill'}</SheetTitle><SheetDescription>{r.data?.vendor.name ?? 'Loading'}</SheetDescription></SheetHeader>
      <div className="space-y-6 px-4 pb-8"><Load of={r}>{(b) => { const left = Number(b.total) - Number(b.amountPaid); return (
        <>
          <div className="flex flex-wrap items-center gap-2"><Pill value={unpaid(b) && daysUntil(b.dueDate) < 0 ? 'OVERDUE' : b.status} />
            {b.status === 'DRAFT' && canApprove && b.createdById !== user.id && <Button size="sm" disabled={approve.isPending} onClick={() => void confirm({ title: `Approve ${b.number} for ${money(b.total)}?`, body: 'It is posted to the ledger as money owed to the vendor.', action: 'Approve' }).then((ok) => ok && approve.mutate({ path: `/bills/${id}/approve` }))}>Approve</Button>}
            {unpaid(b) && canApprove && <FormDialog title={`Pay ${b.number}`} description={`${money(left)} is outstanding.`} trigger={<Button size="sm">Record payment</Button>} schema={billPaymentSchema} values={{ date: today(), amount: left.toFixed(2), whtAmount: '0' }} submit={{ path: `/bills/${id}/payments`, success: 'Payment recorded' }} fields={[{ name: 'date', label: 'Date paid', type: 'date', required: true }, { name: 'bankAccountId', label: 'From account', type: 'combo', source: 'banks', required: true }, { name: 'amount', label: 'Amount paid', type: 'money', required: true }, { name: 'whtAmount', label: 'Tax withheld', type: 'money', help: 'Recorded as withholding tax to remit.' }, { name: 'reference', label: 'Reference' }]} />}
            {(b.status === 'DRAFT' || (b.status === 'APPROVED' && !Number(b.amountPaid))) && canApprove && <FormDialog title={`Void ${b.number}`} description="Any ledger entry is reversed." trigger={<Button size="sm" variant="outline">Void</Button>} schema={reverseSchema} fields={reverseFields} values={{ date: today() }} submitLabel="Void bill" submit={{ path: `/bills/${id}/void`, success: 'Bill voided' }} />}
          </div>
          {b.status === 'DRAFT' && b.createdById === user.id && <p className="text-sm text-muted-foreground">You entered this bill, so someone else has to approve it.</p>}
          <Facts items={[['Vendor’s number', b.vendorRef], ['Bill date', date(b.issueDate)], ['Due', date(b.dueDate)], ['Outstanding', b.status === 'VOID' ? '—' : money(left)], ...(b.journalEntryId && can('accounting.read') ? [['Ledger entry', <Link key="j" className="underline underline-offset-4" href={`/accounting/journals/${b.journalEntryId}`}>View the entry</Link>] as [string, ReactNode]] : [])]} />
          <section><h3 className="mb-2 text-sm font-semibold">Lines</h3><MiniTable caption="Bill lines" rows={b.items} keyOf={(i) => i.id} columns={[{ key: 'd', label: 'Description', cell: (i) => <>{i.description}<span className="block text-xs text-muted-foreground">{i.account.code} {i.account.name}</span></> }, { key: 'a', label: 'Net', right: true, cell: (i) => figure(i.amount) }, { key: 't', label: 'VAT', right: true, cell: (i) => figure(i.taxAmount, true) }]} footer={<tr><td className="py-3">Total</td><td colSpan={2} className="nums text-right">{money(b.total)}</td></tr>} /></section>
          {b.payments.length > 0 && <section><h3 className="mb-2 text-sm font-semibold">Payments</h3><MiniTable caption="Bill payments" rows={b.payments} keyOf={(p) => p.id} columns={[{ key: 'd', label: 'Date', cell: (p) => date(p.date) }, { key: 'r', label: 'Reference', cell: (p) => p.reference ?? '' }, { key: 'a', label: 'Paid', right: true, cell: (p) => figure(p.amount) }, { key: 'w', label: 'Withheld', right: true, cell: (p) => figure(p.whtAmount, true) }]} /></section>}
        </>); }}</Load></div></SheetContent></Sheet>
  );
}
export default function Payables() {
  const { can } = useUser(); const write = can('payables.write'); const router = useRouter(); const s = useSearchParams(); const bill = s.get('bill'); const [adding, setAdding] = useState(false); const [vendor, setVendor] = useState<Vendor | null>(null);
  const show = (id: string | null) => { const n = new URLSearchParams(s); if (id) n.set('bill', id); else n.delete('bill'); router.replace(`/accounting/payables${n.size ? `?${n}` : ''}`, { scroll: false }); };
  const add = write && <Button onClick={() => setAdding(true)}><Plus />New bill</Button>;
  const addVendor = write && <FormDialog title="New vendor" trigger={<Button size="sm">New vendor</Button>} schema={vendorSchema} fields={vendorFields} values={{ isActive: true }} submit={{ path: '/vendors', success: 'Vendor added' }} />;
  return (
    <>
      <PageHeader title="Bills and vendors" description="What the firm owes, from approval to payment." actions={add} />
      <PageTabs label="Payables" tabs={[
        { key: 'bills', label: 'Bills', content: <Panel><DataTable<Bill> local path="/bills" caption="Bills" search="Number, reference or vendor" onOpen={(b) => show(b.id)} filters={[{ key: 'status', label: 'Status', options: [{ value: 'OPEN', label: 'All unpaid' }, { value: 'OVERDUE', label: 'Overdue' }, ...opts(['DRAFT', 'APPROVED', 'PARTIALLY_PAID', 'PAID', 'VOID'])] }, { key: 'vendorId', label: 'Vendor', source: 'vendors' }]}
          columns={[{ key: 'n', label: 'Bill', sort: 'number', cell: (b) => b.number }, { key: 'v', label: 'Vendor', sort: 'vendor.name', cell: (b) => b.vendor.name }, { key: 'r', label: 'Their number', cell: (b) => b.vendorRef ?? '—' }, { key: 'i', label: 'Dated', sort: 'issueDate', cell: (b) => date(b.issueDate) }, { key: 'd', label: 'Due', sort: 'dueDate', cell: (b) => date(b.dueDate) }, { key: 't', label: 'Total', sort: 'total', right: true, cell: (b) => money(b.total) }, { key: 'p', label: 'Paid', right: true, cell: (b) => money(b.amountPaid) }, { key: 's', label: 'Status', sort: 'status', cell: (b) => <Pill value={unpaid(b) && daysUntil(b.dueDate) < 0 ? 'OVERDUE' : b.status} /> }]} empty={{ title: 'No bills', action: add }} /></Panel> },
        { key: 'vendors', label: 'Vendors', content: <Panel><DataTable<Vendor> local path="/vendors" caption="Vendors" search="Search vendors" toolbar={addVendor} actions={write ? (v) => [{ label: 'Edit', run: () => setVendor(v) }] : undefined} columns={[{ key: 'n', label: 'Vendor', cell: (v) => v.name }, { key: 'e', label: 'Email', cell: (v) => v.email ?? '—' }, { key: 'p', label: 'Phone', cell: (v) => v.phone ?? '—' }, { key: 't', label: 'TIN', cell: (v) => v.tin ?? '—' }, { key: 's', label: 'Status', cell: (v) => <Pill value={v.isActive ? 'ACTIVE' : 'INACTIVE'} /> }]} empty={{ title: 'No vendors' }} /></Panel> },
      ]} />
      {bill && <BillSheet id={bill} onClose={() => show(null)} />}{adding && <NewBill onClose={() => setAdding(false)} />}
      {vendor && <FormDialog open onOpenChange={() => setVendor(null)} title="Edit vendor" schema={vendorSchema} fields={vendorFields} values={vendor} submit={{ method: 'PUT', path: `/vendors/${vendor.id}`, success: 'Vendor saved' }} />}
    </>
  );
}
