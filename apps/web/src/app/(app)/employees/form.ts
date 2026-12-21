import { E } from '@ap/shared';
import { opts, type Field } from '@/components/app/form';
import type { Structure } from '@/lib/types';

export const employeeFields = (s?: Structure): Field[] => [
  { name: 'firstName', label: 'First name', required: true }, { name: 'lastName', label: 'Last name', required: true }, { name: 'email', label: 'Work email', type: 'email', required: true, help: 'A login with this address is linked automatically.' }, { name: 'phone', label: 'Phone' }, { name: 'address', label: 'Address', wide: true },
  { name: 'departmentId', label: 'Department', type: 'combo', options: s?.departments.map((d) => ({ value: d.id, label: d.name })) ?? [] }, { name: 'jobTitleId', label: 'Job title', type: 'combo', options: s?.jobTitles.map((t) => ({ value: t.id, label: t.name, hint: t.department?.name })) ?? [] },
  { name: 'managerId', label: 'Line manager', type: 'combo', source: 'employees' }, { name: 'employmentType', label: 'Employment', type: 'select', options: opts(E.employmentType) }, { name: 'status', label: 'Status', type: 'select', options: opts(E.employeeStatus) }, { name: 'annualLeaveDays', label: 'Annual leave (days)', type: 'number' },
  { name: 'hireDate', label: 'Hired', type: 'date', required: true }, { name: 'exitDate', label: 'Left', type: 'date', show: (v) => v.status === 'EXITED' },
];
