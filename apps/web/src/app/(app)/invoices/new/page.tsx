'use client';
import { PageHeader } from '@/components/app/bits';
import { InvoiceForm } from '../invoice-form';
export default function NewInvoice() { return <><PageHeader title="New invoice" back={{ href: '/invoices', label: 'Invoices' }} description="Save it as a draft first. It gets its number and enters the books when it is issued." /><InvoiceForm /></>; }
