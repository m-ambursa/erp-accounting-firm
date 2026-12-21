import { E } from '@ap/shared';
import { opts, type Field } from './form';

export const paymentFields: Field[] = [{ name: 'date', label: 'Date received', type: 'date', required: true }, { name: 'bankAccountId', label: 'Into account', type: 'combo', source: 'banks', required: true }, { name: 'amount', label: 'Amount received', type: 'money', required: true }, { name: 'whtAmount', label: 'Tax withheld by the client', type: 'money', help: 'Counts towards settling the invoice.' }, { name: 'method', label: 'Method', type: 'select', options: opts(E.paymentMethod) }, { name: 'reference', label: 'Reference' }];
export const reverseFields: Field[] = [{ name: 'date', label: 'Date of the correction', type: 'date', required: true }, { name: 'reason', label: 'Reason', type: 'textarea', rows: 2, required: true }];

