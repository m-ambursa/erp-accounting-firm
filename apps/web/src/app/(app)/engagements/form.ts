import { E } from '@ap/shared';
import { opts, type Field } from '@/components/app/form';

export const engagementFields = (money: boolean): Field[] => [
  { name: 'clientId', label: 'Client', type: 'combo', source: 'clients', required: true }, { name: 'name', label: 'Name', required: true },
  { name: 'serviceType', label: 'Service', type: 'select', options: opts(E.serviceType), required: true }, { name: 'status', label: 'Status', type: 'select', options: opts(E.engagementStatus) },
  { name: 'partnerId', label: 'Partner in charge', type: 'combo', source: 'users', required: true }, { name: 'budgetHours', label: 'Budgeted hours', type: 'number' },
  { name: 'startDate', label: 'Starts', type: 'date', required: true }, { name: 'endDate', label: 'Ends', type: 'date', required: true },
  ...(money ? [{ name: 'feeAmount', label: 'Agreed fee', type: 'money' } as Field, { name: 'budgetCost', label: 'Budgeted cost', type: 'money' } as Field] : []),
  { name: 'description', label: 'Scope', type: 'textarea' },
];
