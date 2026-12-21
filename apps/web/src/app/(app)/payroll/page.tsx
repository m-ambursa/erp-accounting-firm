'use client';
import { payrollPaySchema, payrollRunSchema } from '@ap/shared';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert, Empty, Facts, Load, PageHeader, Panel, Pill, useConfirm } from '@/components/app/bits';
import { DataTable, MiniTable } from '@/components/app/data-table';
import { FormDialog } from '@/components/app/form';
import { PageTabs } from '@/components/app/tabs';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useUser } from '@/lib/auth';
import { date, figure, money, monthName, person, today } from '@/lib/format';
import { useDownload, useGet, useSend } from '@/lib/hooks';
import type { PayrollDetail, PayrollRun, Payslip } from '@/lib/types';

const month = (p: string) => `${monthName(p)} ${p.slice(0, 4)}`;
function Run({ id, onClose }: { id: string; onClose: () => void }) {
  const { user, can } = useUser(); const r = useGet<PayrollDetail>(`/payroll/${id}`); const confirm = useConfirm(); const send = useSend('Payroll updated'); const dl = useDownload();
  return (
    <Dialog open onOpenChange={onClose}><DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-5xl"><DialogHeader><DialogTitle>{r.data ? `Payroll for ${month(r.data.period)}` : 'Payroll'}</DialogTitle><DialogDescription>PAYE uses the rule set in force and is an estimate until your tax lead has verified it.</DialogDescription></DialogHeader>
      <Load of={r}>{(p) => { const sum = (k: 'gross' | 'paye' | 'net' | 'pensionEmployee' | 'pensionEmployer') => p.records.reduce((s, x) => s + Number(x[k]), 0); const own = p.createdById === user.id; return <>
        <div className="flex flex-wrap items-center gap-2"><Pill value={p.status} /><span className="text-sm text-muted-foreground">Pay date {date(p.payDate)}</span><span className="grow" />
          {p.status === 'DRAFT' && can('payroll.run') && <Button variant="outline" onClick={() => void confirm({ title: 'Delete this draft payroll?', action: 'Delete', danger: true, body: 'You can prepare it again.' }).then((ok) => { if (ok) send.mutate({ method: 'DELETE', path: `/payroll/${id}` }, { onSuccess: onClose }); })}>Delete</Button>}
          {p.status === 'DRAFT' && can('payroll.approve') && !own && <Button disabled={send.isPending} onClick={() => void confirm({ title: `Approve payroll of ${money(sum('gross'))}?`, body: 'Salaries, PAYE and pension are posted to the ledger, and staff can see their payslips.', action: 'Approve' }).then((ok) => ok && send.mutate({ path: `/payroll/${id}/approve` }))}>Approve</Button>}
          {p.status === 'APPROVED' && can('payroll.approve') && <FormDialog title="Record salary payment" description={`Net pay ${money(sum('net'))}`} trigger={<Button>Record payment</Button>} schema={payrollPaySchema} values={{ date: p.payDate.slice(0, 10) > today() ? today() : p.payDate }} fields={[{ name: 'date', label: 'Date paid', type: 'date', required: true }, { name: 'bankAccountId', label: 'From account', type: 'combo', source: 'banks', required: true }]} submit={{ path: `/payroll/${id}/pay`, success: 'Salary payment recorded' }} />}</div>
        {p.status === 'DRAFT' && own && can('payroll.approve') && <Alert tone="info">You prepared this payroll, so someone else has to approve it.</Alert>}
        <MiniTable caption="Payroll records" rows={p.records} keyOf={(x) => x.id} columns={[{ key: 'n', label: 'Person', cell: (x) => person(x.employee) }, { key: 'g', label: 'Gross', right: true, cell: (x) => figure(x.gross) }, { key: 'p', label: 'Pension', right: true, cell: (x) => figure(x.pensionEmployee) }, { key: 't', label: 'PAYE', right: true, cell: (x) => figure(x.paye) }, { key: 'o', label: 'Other', right: true, cell: (x) => figure(x.otherDeductions, true) }, { key: 'net', label: 'Net pay', right: true, cell: (x) => figure(x.net) }, { key: 's', label: '', right: true, cell: (x) => p.status !== 'DRAFT' && <Button size="sm" variant="ghost" disabled={dl.busy} onClick={() => void dl.run(`/payroll/records/${x.id}/payslip`)}>Payslip<span className="sr-only"> of {person(x.employee)}</span></Button> }]}
          footer={<tr><td className="py-3">Total</td><td className="nums px-2 text-right">{figure(sum('gross'))}</td><td className="nums px-2 text-right">{figure(sum('pensionEmployee'))}</td><td className="nums px-2 text-right">{figure(sum('paye'))}</td><td /><td className="nums px-2 text-right">{figure(sum('net'))}</td><td /></tr>} />
        <Facts items={[['Employer’s pension contribution', money(sum('pensionEmployer'))], ['Total cost to the firm', money(sum('gross') + sum('pensionEmployer'))]]} /></>; }}</Load>
    </DialogContent></Dialog>
  );
}
function Mine() {
  const r = useGet<Payslip[]>('/payroll/mine'); const dl = useDownload();
  return <Panel title="My payslips"><Load of={r}>{(list) => !list.length ? <Empty title="No payslips yet" body="They appear here once a payroll is approved." /> : <MiniTable caption="My payslips" rows={list} keyOf={(x) => x.id} columns={[{ key: 'p', label: 'Month', cell: (x) => month(x.run.period) }, { key: 'g', label: 'Gross', right: true, cell: (x) => figure(x.gross) }, { key: 'd', label: 'Deductions', right: true, cell: (x) => figure(Number(x.gross) - Number(x.net)) }, { key: 'n', label: 'Net pay', right: true, cell: (x) => figure(x.net) }, { key: 'x', label: '', right: true, cell: (x) => <Button size="sm" variant="ghost" disabled={dl.busy} onClick={() => void dl.run(`/payroll/records/${x.id}/payslip`)}>PDF<span className="sr-only"> for {month(x.run.period)}</span></Button> }]} />}</Load></Panel>;
}
export default function Payroll() {
  const { can } = useUser(); const router = useRouter(); const run = useSearchParams().get('run'); const read = can('payroll.read'); const show = (id: string | null) => router.replace(id ? `/payroll?run=${id}` : '/payroll', { scroll: false });
  const add = can('payroll.run') && <FormDialog<{ id: string }> add="Prepare payroll" title="Prepare payroll" description="Creates a draft for every active employee with pay details." schema={payrollRunSchema} values={{ period: today().slice(0, 7), payDate: today() }} fields={[{ name: 'period', label: 'Month', type: 'month', required: true }, { name: 'payDate', label: 'Pay date', type: 'date', required: true }]} submitLabel="Prepare" submit={{ path: '/payroll', success: 'Draft payroll prepared' }} onDone={(p) => show(p.id)} />;
  return (
    <>
      <PageHeader title="Payroll" description={read ? 'Monthly pay, deductions and payslips.' : 'Your payslips.'} actions={add} />
      {!read ? <Mine /> : <PageTabs label="Payroll" tabs={[{ key: 'runs', label: 'Payrolls', content: <Panel><DataTable<PayrollRun> local search={false} path="/payroll" caption="Payrolls" onOpen={(p) => show(p.id)} columns={[{ key: 'p', label: 'Month', cell: (p) => month(p.period) }, { key: 'd', label: 'Pay date', cell: (p) => date(p.payDate) }, { key: 'n', label: 'Staff', right: true, cell: (p) => p.staff }, { key: 'g', label: 'Gross', right: true, cell: (p) => money(p.gross) }, { key: 't', label: 'PAYE', right: true, cell: (p) => money(p.paye) }, { key: 'net', label: 'Net pay', right: true, cell: (p) => money(p.net) }, { key: 's', label: 'Status', cell: (p) => <Pill value={p.status} /> }]} empty={{ title: 'No payroll yet', action: add }} /></Panel> }, { key: 'mine', label: 'My payslips', content: <Mine /> }]} />}
      {run && read && <Run id={run} onClose={() => show(null)} />}
    </>
  );
}
