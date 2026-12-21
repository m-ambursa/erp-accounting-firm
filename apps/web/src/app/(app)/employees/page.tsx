'use client';
import { E, employeeSchema, jobTitleSchema, nameSchema } from '@ap/shared';
import { useRouter } from 'next/navigation';
import { Empty, Load, PageHeader, Panel, Pill, useConfirm } from '@/components/app/bits';
import { DataTable, RowMenu } from '@/components/app/data-table';
import { FormDialog, opts } from '@/components/app/form';
import { Face } from '@/components/app/shell';
import { PageTabs } from '@/components/app/tabs';
import { Button } from '@/components/ui/button';
import { useUser } from '@/lib/auth';
import { date, label, person, today } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { Employee, Structure } from '@/lib/types';
import { employeeFields } from './form';

function StructureTab({ s, edit }: { s: Structure; edit: boolean }) {
  const confirm = useConfirm(); const send = useSend('Removed');
  const drop = (name: string, path: string) => void confirm({ title: `Remove ${name}?`, body: 'Only possible while nobody uses it.', action: 'Remove', danger: true }).then((ok) => ok && send.mutate({ method: 'DELETE', path }));
  const row = (p: { name: string; sub?: string; n: number; path: string }) => <li key={p.path} className="flex items-center gap-3 rounded-xl bg-strip px-4 py-2.5 text-sm"><span className="min-w-0 flex-1">{p.name}{p.sub && <span className="text-muted-foreground">, {p.sub}</span>}</span><span className="text-xs text-muted-foreground">{p.n} {p.n === 1 ? 'person' : 'people'}</span>{edit && <RowMenu label={`Actions for ${p.name}`} items={[{ label: 'Remove', danger: true, run: () => drop(p.name, p.path) }]} />}</li>;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Departments" actions={edit && <FormDialog title="New department" trigger={<Button size="sm" variant="outline">Add</Button>} schema={nameSchema} fields={[{ name: 'name', label: 'Name', required: true, wide: true }]} submit={{ path: '/employees/departments', success: 'Department added' }} />}><ul className="space-y-1">{s.departments.map((d) => row({ name: d.name, n: d._count.employees, path: `/employees/departments/${d.id}` }))}</ul></Panel>
      <Panel title="Job titles" actions={edit && <FormDialog title="New job title" trigger={<Button size="sm" variant="outline">Add</Button>} schema={jobTitleSchema} fields={[{ name: 'name', label: 'Name', required: true }, { name: 'departmentId', label: 'Department', type: 'combo', options: s.departments.map((d) => ({ value: d.id, label: d.name })) }]} submit={{ path: '/employees/job-titles', success: 'Job title added' }} />}><ul className="space-y-1">{s.jobTitles.map((t) => row({ name: t.name, sub: t.department?.name, n: t._count.employees, path: `/employees/job-titles/${t.id}` }))}</ul></Panel>
    </div>
  );
}
export default function Employees() {
  const { can } = useUser(); const router = useRouter(); const allowed = can('hr.read'); const s = useGet<Structure>(allowed ? '/employees/structure' : null); const edit = can('hr.write');
  if (!allowed) return <div className="card"><Empty title="Employee records are restricted" body="Only HR and firm leadership can open them." /></div>;
  const add = edit && <FormDialog<Employee> wide add="New employee" title="New employee" schema={employeeSchema} fields={employeeFields(s.data)} values={{ status: 'ONBOARDING', employmentType: 'FULL_TIME', annualLeaveDays: 20, hireDate: today() }} submit={{ path: '/employees', success: 'Employee added' }} onDone={(e) => router.push(`/employees/${e.id}`)} />;
  return (
    <>
      <PageHeader title="Employees" description="Staff records. Only HR and firm leadership can open them." actions={add} />
      <PageTabs label="Employees" tabs={[
        { key: 'staff', label: 'Staff', content: <Panel><DataTable<Employee> path="/employees" caption="Employees" search="Name, number or email" href={(e) => `/employees/${e.id}`} filters={[{ key: 'status', label: 'Status', options: opts(E.employeeStatus) }, { key: 'departmentId', label: 'Department', options: s.data?.departments.map((d) => ({ value: d.id, label: d.name })) ?? [] }]}
          columns={[{ key: 'n', label: 'Name', sort: 'firstName', cell: (e) => <span className="flex items-center gap-3"><Face name={person(e)} className="size-8" />{person(e)}</span> }, { key: 'no', label: 'Number', sort: 'number', cell: (e) => e.number }, { key: 't', label: 'Job title', cell: (e) => e.jobTitle?.name ?? '—' }, { key: 'd', label: 'Department', sort: 'department.name', cell: (e) => e.department?.name ?? '—' }, { key: 'e', label: 'Employment', cell: (e) => label(e.employmentType) }, { key: 'h', label: 'Hired', sort: 'hireDate', cell: (e) => date(e.hireDate) }, { key: 's', label: 'Status', sort: 'status', cell: (e) => <Pill value={e.status} /> }]} empty={{ title: 'No employees', action: add }} /></Panel> },
        { key: 'structure', label: 'Departments and titles', content: <Load of={s} card>{(x) => <StructureTab s={x} edit={edit} />}</Load> },
      ]} />
    </>
  );
}
