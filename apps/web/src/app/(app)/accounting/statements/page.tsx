'use client';
import { decisionSchema, statementPackageSchema } from '@ap/shared';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { Alert, Load, PageHeader, Panel, Pill } from '@/components/app/bits';
import { DataTable } from '@/components/app/data-table';
import { FormDialog } from '@/components/app/form';
import { StatementTabs } from '@/components/app/statements';
import { PageTabs } from '@/components/app/tabs';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useUser } from '@/lib/auth';
import { date, stamp, today } from '@/lib/format';
import { useDownload, useGet } from '@/lib/hooks';
import type { Package, PackageDetail, Statements } from '@/lib/types';

function Live() {
  const { can } = useUser(); const dl = useDownload(); const [from, setFrom] = useState(`${today().slice(0, 4)}-01-01`); const [to, setTo] = useState(today()); const valid = !!from && !!to && from <= to; const r = useGet<Statements>(valid ? '/ledger/statements' : null, { from, to });
  const pdf = (key: string, name: string) => <Button key={key} size="sm" variant="outline" disabled={dl.busy || !valid} onClick={() => void dl.run(`/reports/${key}?format=pdf&from=${from}&to=${to}`)}><Download />{name}</Button>;
  return (
    <>
      <div className="card mb-5 flex flex-wrap items-center gap-3 p-4" data-chrome>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">From<Input type="date" className="w-auto" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label className="flex items-center gap-2 text-xs text-muted-foreground">To<Input type="date" className="w-auto" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <span className="grow" />{can('reports.financial') && <>{pdf('profit-and-loss', 'Profit and loss')}{pdf('balance-sheet', 'Balance sheet')}{pdf('cash-flow', 'Cash flow')}</>}
        {can('accounting.post') && <FormDialog title="Send statements for approval" description="A fixed copy of the statements for these dates goes to a partner. Later postings do not change it." trigger={<Button size="sm">Send for approval</Button>} schema={statementPackageSchema} values={{ title: `Financial statements to ${date(to)}`, startDate: from, endDate: to }} fields={[{ name: 'title', label: 'Title', wide: true, required: true }, { name: 'startDate', label: 'From', type: 'date', required: true }, { name: 'endDate', label: 'To', type: 'date', required: true }]} submitLabel="Send" submit={{ path: '/ledger/packages', success: 'Sent for approval' }} />}
      </div>
      {!valid ? <Alert>Choose a start date on or before the end date.</Alert> : <Load of={r} card rows={10}>{(s) => <StatementTabs s={s} param="view" />}</Load>}
    </>
  );
}
function Review({ id, onClose }: { id: string; onClose: () => void }) {
  const { user, can } = useUser(); const r = useGet<PackageDetail>(`/ledger/packages/${id}`);
  const decide = (approve: boolean) => <FormDialog title={approve ? 'Approve these statements' : 'Return these statements'} trigger={<Button variant={approve ? 'default' : 'outline'}>{approve ? 'Approve' : 'Return'}</Button>} schema={decisionSchema} values={{ approve }} fields={[{ name: 'note', label: approve ? 'Note' : 'What needs to change', type: 'textarea', rows: 3 }]} submitLabel={approve ? 'Approve' : 'Return'} submit={{ path: `/ledger/packages/${id}/decide`, success: approve ? 'Statements approved' : 'Statements returned' }} onDone={onClose} />;
  return (
    <Dialog open onOpenChange={onClose}><DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-4xl"><DialogHeader><DialogTitle>{r.data?.title ?? 'Financial statements'}</DialogTitle><DialogDescription>The statements as they stood when they were sent.</DialogDescription></DialogHeader>
      <Load of={r}>{(p) => <><div className="flex flex-wrap items-center gap-2"><Pill value={p.status} /><span className="grow" />{p.status === 'SUBMITTED' && can('accounting.approve_statements') && (p.submittedById === user.id ? <p className="text-sm text-muted-foreground">You sent these, so another partner has to approve them.</p> : <>{decide(false)}{decide(true)}</>)}</div>{p.decisionNote && <Alert tone="info">{p.decisionNote}</Alert>}<StatementTabs s={p.snapshot} param="copy" /></>}</Load>
    </DialogContent></Dialog>
  );
}
export default function FinancialStatements() {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Financial statements" description="Prepared from posted entries. Only a partner can approve them." />
      <PageTabs label="Financial statements" tabs={[{ key: 'live', label: 'Statements', content: <Live /> }, { key: 'approvals', label: 'Approvals', content: <Panel><DataTable<Package> local search={false} path="/ledger/packages" caption="Statement approvals" onOpen={(p) => setOpen(p.id)} columns={[{ key: 't', label: 'Statements', cell: (p) => p.title }, { key: 'd', label: 'Period', cell: (p) => `${date(p.startDate)} to ${date(p.endDate)}` }, { key: 's', label: 'Sent', cell: (p) => stamp(p.submittedAt) }, { key: 'x', label: 'Decided', cell: (p) => (p.decidedAt ? stamp(p.decidedAt) : '—') }, { key: 'st', label: 'Status', cell: (p) => <Pill value={p.status} /> }]} empty={{ title: 'Nothing sent for approval', body: 'Send a set of statements from the first tab.' }} /></Panel> }]} />
      {open && <Review id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
