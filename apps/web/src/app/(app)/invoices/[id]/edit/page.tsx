'use client';
import { useParams } from 'next/navigation';
import { Alert, Load, PageHeader } from '@/components/app/bits';
import { useGet } from '@/lib/hooks';
import type { InvoiceDetail } from '@/lib/types';
import { InvoiceForm } from '../../invoice-form';
export default function EditInvoice() {
  const { id } = useParams<{ id: string }>(); const r = useGet<InvoiceDetail>(`/invoices/${id}`);
  return <><PageHeader title="Edit draft invoice" back={{ href: `/invoices/${id}`, label: 'Invoice' }} /><Load of={r} card>{(i) => (i.status === 'DRAFT' ? <InvoiceForm key={i.id} invoice={i} /> : <Alert>This invoice has been issued, so it can no longer be edited. Raise a credit note to correct it.</Alert>)}</Load></>;
}
