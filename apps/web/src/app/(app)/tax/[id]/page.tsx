'use client';
import { assessmentSchema, decisionSchema, E, filingSchema, taxInputSchemas, taxPaymentSchema, taxRecordUpdateSchema, type TaxTypeKey } from '@ap/shared';
import { Download } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Alert, Empty, Facts, Failed, Figure, Figures, Load, Loading, PageHeader, Panel, Pill } from '@/components/app/bits';
import { MiniTable, RowMenu } from '@/components/app/data-table';
import { DocumentsTable } from '@/components/app/documents-table';
import { FormDialog, opts, RecordForm, type Field } from '@/components/app/form';
import { LineItems } from '@/components/app/lines';
import { PageTabs } from '@/components/app/tabs';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useUser } from '@/lib/auth';
import { date, dueIn, figure, label, money, person, stamp, today } from '@/lib/format';
import { useDownload, useGet } from '@/lib/hooks';
import type { Assessment, Computation, RuleSet, TaxDetail } from '@/lib/types';

const m = (name: string, text: string, help?: string, required?: boolean): Field => ({ name, label: text, type: 'money', help, required });
const personal = [m('grossIncome', 'Gross income for the period', undefined, true), m('pension', 'Pension contributions'), m('annualRent', 'Rent paid', 'Used only where the rules give rent relief.'), m('otherReliefs', 'Other reliefs'), m('taxCredits', 'Tax already withheld or credited')];
const INPUTS: Record<TaxTypeKey, Field[]> = {
  PIT: personal, PAYE: personal,
  CIT: [m('turnover', 'Turnover', undefined, true), m('assessableProfit', 'Assessable profit', undefined, true), m('fixedAssets', 'Fixed assets', 'Decides the company size under some rules.'), m('capitalAllowances', 'Capital allowances'), m('lossesBroughtForward', 'Losses brought forward'), m('taxCredits', 'Withholding tax credits'), { name: 'professionalServices', label: 'Provides professional services', type: 'switch' }],
  VAT: [m('taxableSupplies', 'Taxable supplies, before VAT', undefined, true), m('exemptSupplies', 'Exempt and zero-rated supplies'), m('inputVat', 'Input VAT claimed')],
  WHT: [],
};
function Compute({ t, onClose }: { t: TaxDetail; onClose: () => void }) {
  const type = t.taxType as TaxTypeKey; const rule = useGet<RuleSet>(`/tax/records/${t.id}/rules`); const last = t.computations[0]?.inputs; const blank = { category: '', amount: '' };
  return (
    <Dialog open onOpenChange={onClose}><DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl"><DialogHeader><DialogTitle>New computation</DialogTitle><DialogDescription>{label(type)}, {t.period}. Earlier computations stay on file.</DialogDescription></DialogHeader>
      {rule.error ? <Failed error={rule.error} /> : !rule.data ? <Loading rows={3} /> : <>
        <Alert tone={rule.data.verifiedAt ? 'info' : 'warn'}>Uses {rule.data.name}, version {rule.data.version}{rule.data.verifiedAt ? `, verified ${date(rule.data.verifiedAt)}` : '. These rules have not been verified by your tax lead, so treat the result as an estimate'}.</Alert>
        <RecordForm schema={taxInputSchemas[type]} fields={INPUTS[type]} values={last ?? (type === 'WHT' ? { items: [blank] } : {})} transform={(inputs) => ({ inputs })} submitLabel="Compute" submit={{ path: `/tax/records/${t.id}/computations`, success: 'Computation saved for review' }} onCancel={onClose} onDone={onClose}>
          {type === 'WHT' && <LineItems name="items" blank={blank} columns={[{ name: 'category', label: 'Kind of payment', type: 'account', width: 'minmax(200px,2fr)', options: (rule.data.config as { categories: { key: string; name: string; rate: number }[] }).categories.map((c) => ({ value: c.key, label: c.name, hint: `${c.rate}%` })) }, { name: 'amount', label: 'Amount paid', type: 'money', width: 'minmax(120px,1fr)' }]} />}
        </RecordForm></>}
    </DialogContent></Dialog>
  );
}
function Result({ c, latest, t }: { c: Computation; latest: boolean; t: TaxDetail }) {
  const { user, can } = useUser(); const dl = useDownload(); const review = (approve: boolean) => <FormDialog title={approve ? 'Approve this computation' : 'Return this computation'} trigger={<Button size="sm" variant={approve ? 'default' : 'outline'}>{approve ? 'Approve' : 'Return'}</Button>} schema={decisionSchema} values={{ approve }} fields={[{ name: 'note', label: 'Review note', type: 'textarea', rows: 3 }]} submitLabel={approve ? 'Approve' : 'Return'} submit={{ path: `/tax/records/${t.id}/computations/${c.id}/review`, success: approve ? 'Computation approved' : 'Computation returned' }} />;
  return (
    <Panel title={`Computed ${stamp(c.createdAt)}`} description={`By ${c.preparedBy ?? 'a former user'}, ${c.ruleSet.name} version ${c.ruleSet.version}`} actions={<><Pill value={c.status} text={c.status === 'DRAFT' ? 'Awaiting review' : undefined} tone={c.status === 'REVIEWED' ? 'good' : c.status === 'DRAFT' ? 'warn' : undefined} />{latest && c.status === 'DRAFT' && can('tax.review') && c.preparedById !== user.id && <>{review(false)}{review(true)}</>}<Button size="sm" variant="ghost" disabled={dl.busy} onClick={() => void dl.run(`/tax/records/${t.id}/computations/${c.id}/pdf`)}><Download />Worksheet</Button></>}>
      <table className="w-full text-sm"><caption className="sr-only">Computation lines</caption><tbody>{c.result.lines.map((l, i) => <tr key={i} className="border-b last:border-0"><td className="py-2 pr-4 text-muted-foreground">{l.label}</td><td className="nums py-2 text-right">{figure(l.amount)}</td></tr>)}</tbody><tfoot><tr className="border-t-2 border-foreground/70 font-semibold"><td className="py-2.5">Tax due</td><td className="nums py-2.5 text-right">{money(c.taxDue)}</td></tr></tfoot></table>
      {c.result.notes.length > 0 && <ul className="mt-3 list-inside list-disc text-xs text-muted-foreground">{c.result.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      {c.status === 'DRAFT' && c.preparedById === user.id && latest && <p className="mt-3 text-sm text-muted-foreground">Someone else has to review this, because you prepared it.</p>}
      {c.reviewNote && <Alert tone="info" className="mt-3">{c.reviewedBy ?? 'Reviewer'}: {c.reviewNote}</Alert>}
    </Panel>
  );
}
const assessmentFields: Field[] = [{ name: 'reference', label: 'Reference', required: true }, { name: 'amount', label: 'Amount assessed', type: 'money', required: true }, { name: 'receivedDate', label: 'Received', type: 'date', required: true }, { name: 'objectionDeadline', label: 'Objection deadline', type: 'date' }, { name: 'status', label: 'Status', type: 'select', options: opts(E.assessmentStatus) }, { name: 'notes', label: 'Notes', type: 'textarea', rows: 3 }];
export default function TaxRecordPage() {
  const { id } = useParams<{ id: string }>(); const { can } = useUser(); const r = useGet<TaxDetail>(`/tax/records/${id}`); const [compute, setCompute] = useState(false); const [assess, setAssess] = useState<Assessment | null>(null); const write = can('tax.write'); const base = `/tax/records/${id}`;
  return (
    <Load of={r} card>{(t) => { const filed = t.status === 'FILED'; const left = Math.max(0, Number(t.taxDue) - Number(t.amountPaid)); return (
      <>
        <PageHeader title={`${label(t.taxType)}, ${t.period}`} badge={<><Pill value={t.status} /><Pill value={t.compliance} tone={t.compliance === 'PAYMENT_DUE' ? 'warn' : undefined} /></>} back={{ href: '/tax', label: 'Tax returns' }} description={<><Link className="hover:underline" href={`/clients/${t.clientId}`}>{t.client.name}</Link>{t.client.tin && `, TIN ${t.client.tin}`}</>}
          actions={<>{write && <FormDialog title="Edit return" trigger={<Button variant="outline">Edit</Button>} schema={taxRecordUpdateSchema} values={t} transform={({ dueDate, preparerId, notes }) => ({ dueDate, preparerId, notes })} submit={{ method: 'PATCH', path: base, success: 'Return saved' }} fields={[{ name: 'dueDate', label: 'Due', type: 'date' }, { name: 'preparerId', label: 'Preparer', type: 'combo', source: 'users' }, { name: 'notes', label: 'Notes', type: 'textarea' }]} />}
            {write && Number(t.taxDue) > 0 && left > 0 && <FormDialog title="Record a tax payment" description={`${money(left)} is outstanding. This records what the client paid to the authority.`} trigger={<Button variant="outline">Record payment</Button>} schema={taxPaymentSchema} values={{ date: today(), amount: left.toFixed(2) }} submit={{ path: `${base}/payments`, success: 'Payment recorded' }} fields={[{ name: 'date', label: 'Date paid', type: 'date', required: true }, { name: 'amount', label: 'Amount', type: 'money', required: true }, { name: 'reference', label: 'Receipt or reference', required: true, wide: true }]} />}
            {write && !filed && <Button variant={t.status === 'APPROVED' ? 'outline' : 'default'} onClick={() => setCompute(true)}>New computation</Button>}
            {t.status === 'APPROVED' && can('tax.review') && <FormDialog title="Record filing" description="After you have filed with the tax authority. The return is then locked." trigger={<Button>Mark as filed</Button>} schema={filingSchema} values={{ filedAt: today() }} submitLabel="Mark as filed" submit={{ path: `${base}/file`, success: 'Return marked as filed' }} fields={[{ name: 'filedAt', label: 'Date filed', type: 'date', required: true }, { name: 'filingRef', label: 'Filing reference', required: true }]} />}</>} />
        <Figures><Figure label="Tax due" value={money(t.taxDue)} note={t.computations.length ? undefined : 'Not computed yet'} /><Figure label="Paid" value={money(t.amountPaid)} /><Figure label="Outstanding" value={money(left)} tone={left > 0 && t.compliance === 'OVERDUE' ? 'bad' : undefined} /><Figure label="Filing deadline" value={date(t.dueDate)} note={filed ? `Filed ${date(t.filedAt)}` : dueIn(t.dueDate)} /></Figures>
        <PageTabs label="Return sections" tabs={[
          { key: 'computations', label: 'Computations', count: t.computations.length, content: <div className="space-y-5"><Alert>Computed figures support professional review. They are not tax advice, and they are not verified until a reviewer has approved them against current law.</Alert>{!t.computations.length ? <div className="card"><Empty title="Nothing computed yet" action={write && !filed && <Button onClick={() => setCompute(true)}>New computation</Button>} /></div> : t.computations.map((c, i) => <Result key={c.id} c={c} latest={i === 0} t={t} />)}</div> },
          { key: 'details', label: 'Details and payments', content: <div className="grid gap-5 lg:grid-cols-2"><Panel title="Return"><Facts items={[['Period', `${date(t.periodStart)} to ${date(t.periodEnd)}`], ['Preparer', person(t.preparer)], ['Engagement', t.engagement?.name], ['Filing reference', t.filingRef], ['Notes', t.notes]]} /></Panel><Panel title="Payments">{!t.payments.length ? <Empty title="No payments" className="py-6" /> : <MiniTable caption="Tax payments" rows={t.payments} keyOf={(p) => p.id} columns={[{ key: 'd', label: 'Date', cell: (p) => date(p.date) }, { key: 'r', label: 'Reference', cell: (p) => p.reference }, { key: 'a', label: 'Amount', right: true, cell: (p) => figure(p.amount) }]} />}</Panel></div> },
          { key: 'assessments', label: 'Assessments', count: t.assessments.length, content: <Panel title="Assessments from the authority" actions={write && <FormDialog title="New assessment" trigger={<Button size="sm">Add</Button>} schema={assessmentSchema} fields={assessmentFields} values={{ status: 'RECEIVED', receivedDate: today() }} submit={{ path: `${base}/assessments`, success: 'Assessment added' }} />}>{!t.assessments.length ? <Empty title="No assessments" /> : <MiniTable caption="Assessments" rows={t.assessments} keyOf={(a) => a.id} columns={[{ key: 'r', label: 'Reference', cell: (a) => <>{a.reference}{a.notes && <span className="block text-xs text-muted-foreground">{a.notes}</span>}</> }, { key: 'd', label: 'Received', cell: (a) => date(a.receivedDate) }, { key: 'o', label: 'Object by', cell: (a) => date(a.objectionDeadline) }, { key: 'a', label: 'Amount', right: true, cell: (a) => figure(a.amount) }, { key: 's', label: 'Status', cell: (a) => <Pill value={a.status} /> }, ...(write ? [{ key: 'x', label: '', right: true, cell: (a: Assessment) => <RowMenu label={`Actions for ${a.reference}`} items={[{ label: 'Edit', run: () => setAssess(a) }]} /> }] : [])]} />}</Panel> },
          can('documents.read') && { key: 'documents', label: 'Documents', content: <Panel><DocumentsTable link={{ taxRecordId: id, clientId: t.clientId }} category="Tax return" /></Panel> },
          { key: 'history', label: 'History', content: <Panel title="History">{!t.history.length ? <Empty title="No history" /> : <ul className="space-y-3">{t.history.map((h) => <li key={h.id} className="text-sm">{h.summary}<span className="block text-xs text-muted-foreground">{person(h.user)}, {stamp(h.createdAt)}</span></li>)}</ul>}</Panel> },
        ]} />
        {compute && <Compute t={t} onClose={() => setCompute(false)} />}{assess && <FormDialog open onOpenChange={() => setAssess(null)} title="Edit assessment" schema={assessmentSchema} fields={assessmentFields} values={assess} submit={{ method: 'PUT', path: `${base}/assessments/${assess.id}`, success: 'Assessment saved' }} />}
      </>); }}</Load>
  );
}
