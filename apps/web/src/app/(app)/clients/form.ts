import { E } from '@ap/shared';
import { opts, type Field } from '@/components/app/form';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const clientFields: Field[] = [
  { name: 'type', label: 'Client type', type: 'select', options: opts(E.clientType), required: true }, { name: 'name', label: 'Name', required: true },
  { name: 'status', label: 'Status', type: 'select', options: opts(['PROSPECT', 'ACTIVE', 'DORMANT']) }, { name: 'tier', label: 'Tier', type: 'select', options: opts(E.clientTier) },
  { name: 'industry', label: 'Industry' }, { name: 'relationshipManagerId', label: 'Relationship manager', type: 'combo', source: 'users' },
  { name: 'email', label: 'Email', type: 'email' }, { name: 'phone', label: 'Phone' }, { name: 'address', label: 'Address', wide: true }, { name: 'city', label: 'City' }, { name: 'state', label: 'State' },
  { name: 'registrationNumber', label: 'Registration number', show: (v) => v.type === 'CORPORATE' }, { name: 'incorporationDate', label: 'Incorporation date', type: 'date', show: (v) => v.type === 'CORPORATE' },
  { name: 'tin', label: 'Tax identification number' }, { name: 'vatNumber', label: 'VAT number' }, { name: 'taxOffice', label: 'Tax office' }, { name: 'yearEndMonth', label: 'Financial year end', type: 'select', options: MONTHS.map((m, i) => ({ value: String(i + 1), label: m })) },
  { name: 'billingEmail', label: 'Billing email', type: 'email', help: 'Invoices and reminders go here.' }, { name: 'paymentTermsDays', label: 'Payment terms (days)', type: 'number' }, { name: 'billingAddress', label: 'Billing address', wide: true },
];
export const newClient = { type: 'CORPORATE', status: 'ACTIVE', tier: 'STANDARD', paymentTermsDays: 30 };
export const monthLabel = (n: number | null) => (n ? MONTHS[n - 1] : null);
