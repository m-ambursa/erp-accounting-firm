'use client';
import { compensationSchema, employeeSchema, reviewSchema } from '@ap/shared';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Alert, Empty, Facts, Load, Meter, PageHeader, Panel, Pill } from '@/components/app/bits';
import { DocumentsTable } from '@/components/app/documents-table';
import { FormDialog } from '@/components/app/form';
import { PageTabs } from '@/components/app/tabs';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useUser } from '@/lib/auth';
import { date, label, money, person } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { Compensation, EmployeeDetail, Structure } from '@/lib/types';
import { employeeFields } from '../form';

/** Pay is fetched only when asked for, because each view is logged. */
function Pay({ id }: { id: string }) {
  const { can } = useUser(); const [show, setShow] = useState(false); const r = useGet<Compensation>(show ? `/employees/${id}/compensation` : null);
  if (!show) return <Panel title="Pay"><Empty title="Pay details are hidden" body="Opening them is recorded in the audit log." action={<Button onClick={() => setShow(true)}>Show pay details</Button>} /></Panel>;
  return (
    <Load of={r} card>{(c) => <Panel title="Pay" description="Monthly amounts unless stated" actions={can('payroll.run') && <FormDialog title="Edit pay" description="Used from the next payroll that is prepared." trigger={<Button size="sm" variant="outline">Edit</Button>} schema={compensationSchema} values={c} submit={{ method: 'PUT', path: `/employees/${id}/compensation`, success: 'Pay saved' }} fields={[{ name: 'basicSalary', label: 'Basic salary', type: 'money', required: true }, { name: 'allowances', label: 'Allowances', type: 'money' }, { name: 'annualRent', label: 'Rent paid a year', type: 'money', help: 'Used for rent relief in PAYE.' }, { name: 'hourlyCost', label: 'Cost per hour', type: 'money', help: 'Used for engagement profitability.' }, { name: 'bankDetails', label: 'Bank details' }, { name: 'taxId', label: 'Tax identification number' }]} />}>
      <Facts items={[['Basic salary', money(c.basicSalary)], ['Allowances', money(c.allowances)], ['Rent paid a year', money(c.annualRent)], ['Cost per hour', money(c.hourlyCost)], ['Bank details', c.bankDetails], ['Tax identification number', c.taxId]]} /></Panel>}</Load>
  );
}
export default function EmployeePage() {
  const { id } = useParams<{ id: string }>(); const { can } = useUser(); const r = useGet<EmployeeDetail>(`/employees/${id}`); const s = useGet<Structure>(can('hr.read') ? '/employees/structure' : null); const edit = can('hr.write'); const send = useSend('Onboarding updated');
  return (
    <Load of={r} card>{(e) => { const left = e.annualLeaveDays - e.leaveUsed; return (
      <>
        <PageHeader title={person(e)} badge={<Pill value={e.status} />} back={can('hr.read') ? { href: '/employees', label: 'Employees' } : { href: '/', label: 'Dashboard' }} description={[e.number, e.jobTitle?.name, e.department?.name].filter(Boolean).join(' · ')} actions={edit && <FormDialog wide title="Edit employee" trigger={<Button>Edit</Button>} schema={employeeSchema} fields={employeeFields(s.data)} values={e} submit={{ method: 'PUT', path: `/employees/${id}`, success: 'Employee saved' }} />} />
        <PageTabs label="Employee sections" tabs={[
          { key: 'record', label: 'Record', content: <div className="grid gap-5 lg:grid-cols-3">
            <Panel title="Details" className="lg:col-span-2"><Facts items={[['Email', e.email], ['Phone', e.phone], ['Address', e.address], ['Line manager', e.manager ? person(e.manager) : null], ['Employment', label(e.employmentType)], ['Hired', date(e.hireDate)], ['Left', e.exitDate ? date(e.exitDate) : null], ['Login', e.user ? `${e.user.email} (${label(e.user.status).toLowerCase()})` : 'Not linked']]} /></Panel>
            <div className="space-y-5"><Panel title="Annual leave"><p className="text-2xl font-semibold">{left} <span className="text-sm font-normal text-muted-foreground">of {e.annualLeaveDays} days left this year</span></p><Meter className="mt-3" value={e.leaveUsed} max={e.annualLeaveDays} label="Annual leave used" /></Panel>
              <Panel title="Onboarding" description={`${e.onboarding.filter((o) => o.completedAt).length} of ${e.onboarding.length} done`}>{!e.onboarding.length ? <p className="text-sm text-muted-foreground">No steps.</p> : <ul className="space-y-2">{e.onboarding.map((o) => <li key={o.id}><label className="flex items-start gap-3 text-sm"><Checkbox className="mt-0.5" disabled={!edit || send.isPending} checked={!!o.completedAt} onCheckedChange={() => send.mutate({ path: `/employees/${id}/onboarding/${o.id}/toggle` })} /><span className="flex-1">{o.title}</span>{o.completedAt && <span className="text-xs text-muted-foreground">{date(o.completedAt)}</span>}</label></li>)}</ul>}</Panel></div></div> },
          { key: 'reviews', label: 'Performance', content: <Panel title="Performance reviews" actions={edit && <FormDialog title="New review" trigger={<Button size="sm">New review</Button>} schema={reviewSchema} values={{ rating: '3' }} submit={{ path: `/employees/${id}/reviews`, success: 'Review saved' }} fields={[{ name: 'period', label: 'Period', required: true, placeholder: 'H2 2026' }, { name: 'rating', label: 'Rating', type: 'select', required: true, options: ['1, unsatisfactory', '2, needs improvement', '3, meets expectations', '4, exceeds expectations', '5, outstanding'].map((x) => ({ value: x[0]!, label: x })) }, { name: 'strengths', label: 'Strengths', type: 'textarea', rows: 3 }, { name: 'improvements', label: 'To improve', type: 'textarea', rows: 3 }, { name: 'goals', label: 'Goals', type: 'textarea', rows: 3 }]} />}>
            {!e.reviews.length ? <Empty title="No reviews yet" /> : <ul className="space-y-3">{e.reviews.map((x) => <li key={x.id} className="rounded-2xl bg-strip p-5"><p className="mb-3 flex items-center gap-3 font-medium">{x.period}<Pill text={`${x.rating} of 5`} /></p><Facts className="sm:grid-cols-3" items={[['Strengths', x.strengths], ['To improve', x.improvements], ['Goals', x.goals]]} /></li>)}</ul>}</Panel> },
          can('payroll.read') && { key: 'pay', label: 'Pay', content: <Pay id={id} /> },
          can('hr.read') && can('documents.read') && { key: 'documents', label: 'Documents', content: <Panel><Alert tone="info" className="mb-4">Staff documents are visible to HR only.</Alert><DocumentsTable link={{ employeeId: id }} category="Staff record" /></Panel> },
        ]} />
      </>); }}</Load>
  );
}
