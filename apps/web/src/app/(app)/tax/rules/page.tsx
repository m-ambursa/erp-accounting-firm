'use client';
import { E, obligationSchema, ruleSetSchema, type TaxTypeKey } from '@ap/shared';
import { useState } from 'react';
import { Alert, Empty, Load, PageHeader, Panel, Pill, useConfirm } from '@/components/app/bits';
import { MiniTable, RowMenu } from '@/components/app/data-table';
import { FormDialog, opts, type Field } from '@/components/app/form';
import { PageTabs } from '@/components/app/tabs';
import { Button } from '@/components/ui/button';
import { useUser } from '@/lib/auth';
import { date, label, today } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { Obligation, RuleSet } from '@/lib/types';
import { blankRules, RuleEditor, RuleView } from './rule-editor';

const obligationFields: Field[] = [{ name: 'name', label: 'Name', required: true }, { name: 'taxType', label: 'Tax', type: 'select', options: opts(E.taxType), required: true }, { name: 'frequency', label: 'Frequency', type: 'select', options: opts(E.frequency), required: true }, { name: 'dueMonths', label: 'Months after the period ends', type: 'number', required: true }, { name: 'dueDay', label: 'Day of that month', type: 'number', required: true }, { name: 'isActive', label: 'In use', type: 'switch' }];
export default function TaxRules() {
  const { can } = useUser(); const edit = can('tax.rules'); const rules = useGet<RuleSet[]>('/tax/rules'); const obligations = useGet<Obligation[]>('/tax/obligations'); const confirm = useConfirm(); const send = useSend('Rules updated'); const [ob, setOb] = useState<Obligation | null>(null);
  const draft = (type: TaxTypeKey, from?: RuleSet) => <FormDialog wide title={`New ${label(type)} rules`} description="Saved as a draft. It applies only after you activate it." trigger={<Button size="sm" variant="outline">New version</Button>} schema={ruleSetSchema} values={{ taxType: type, name: from?.name ?? label(type), effectiveFrom: today(), source: '', config: from?.config ?? blankRules[type] }} submit={{ path: '/tax/rules', success: 'Draft version saved' }} fields={[{ name: 'name', label: 'Name', required: true }, { name: 'effectiveFrom', label: 'Applies to periods ending from', type: 'date', required: true }, { name: 'source', label: 'Source in law', required: true, wide: true, placeholder: 'Act, section and date' }]}><RuleEditor type={type} /></FormDialog>;
  return (
    <>
      <PageHeader title="Tax rules and calendar" description="Rates and thresholds are kept as dated versions, so past returns keep the rules they were computed with." />
      <PageTabs label="Tax setup" tabs={[
        { key: 'rules', label: 'Rules', content: <Load of={rules} card>{(list) => <div className="space-y-5">
          {list.some((r) => r.status === 'ACTIVE' && !r.verifiedAt) && <Alert>Some rules in use have not been verified. Check each against current law, then mark it as verified. Computations that use unverified rules say so.</Alert>}
          {E.taxType.map((t) => { const versions = list.filter((r) => r.taxType === t); return <Panel key={t} title={label(t)} actions={edit && draft(t, versions[0])}>{!versions.length ? <Empty title="No rules" className="py-6" /> : <ul className="space-y-2">{versions.map((r) => <li key={r.id}><details className="group rounded-2xl bg-strip px-5 py-4"><summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm"><span className="font-medium">{r.name}, version {r.version}</span><Pill value={r.status} tone={r.status === 'ACTIVE' ? 'good' : 'plain'} /><Pill value={r.verifiedAt ? 'VERIFIED' : 'UNVERIFIED'} text={r.verifiedAt ? `Verified ${date(r.verifiedAt)}` : 'Not verified'} /><span className="ml-auto text-xs text-muted-foreground">From {date(r.effectiveFrom)}{r.effectiveTo ? ` to ${date(r.effectiveTo)}` : ''}</span></summary>
            <div className="mt-4 space-y-4 border-t pt-4"><RuleView type={t} config={r.config} /><p className="text-xs text-muted-foreground">Source: {r.source}. Used by {r._count?.computations ?? 0} computations.</p>{edit && <div className="flex gap-2">{r.status === 'DRAFT' && <Button size="sm" onClick={() => void confirm({ title: `Activate version ${r.version}?`, body: `It applies to periods ending from ${date(r.effectiveFrom)}. The current version ends the day before.`, action: 'Activate' }).then((ok) => ok && send.mutate({ path: `/tax/rules/${r.id}/activate` }))}>Activate</Button>}{!r.verifiedAt && <Button size="sm" variant="outline" onClick={() => void confirm({ title: 'Mark these rules as verified?', body: 'You confirm that you have checked every rate and threshold against current law. Your name is recorded.', action: 'I have verified them' }).then((ok) => ok && send.mutate({ path: `/tax/rules/${r.id}/verify` }))}>Mark as verified</Button>}</div>}</div></details></li>)}</ul>}</Panel>; })}</div>}</Load> },
        { key: 'calendar', label: 'Filing calendar', content: <Panel title="Filing calendar" description="Used to work out due dates when returns are created." actions={edit && <FormDialog title="New filing" trigger={<Button size="sm">Add</Button>} schema={obligationSchema} fields={obligationFields} values={{ isActive: true, frequency: 'MONTHLY' }} submit={{ path: '/tax/obligations', success: 'Filing added' }} />}><Load of={obligations}>{(list) => <MiniTable caption="Filing calendar" rows={list} keyOf={(o) => o.id} columns={[{ key: 'n', label: 'Return', cell: (o) => o.name }, { key: 't', label: 'Tax', cell: (o) => label(o.taxType) }, { key: 'f', label: 'Frequency', cell: (o) => label(o.frequency) }, { key: 'd', label: 'Due', cell: (o) => `Day ${o.dueDay}, ${o.dueMonths} ${o.dueMonths === 1 ? 'month' : 'months'} after the period` }, { key: 's', label: 'Status', cell: (o) => <Pill value={o.isActive ? 'ACTIVE' : 'INACTIVE'} /> }, ...(edit ? [{ key: 'x', label: '', right: true, cell: (o: Obligation) => <RowMenu label={`Actions for ${o.name}`} items={[{ label: 'Edit', run: () => setOb(o) }]} /> }] : [])]} />}</Load></Panel> },
      ]} />
      {ob && <FormDialog open onOpenChange={() => setOb(null)} title="Edit filing" schema={obligationSchema} fields={obligationFields} values={ob} submit={{ method: 'PUT', path: `/tax/obligations/${ob.id}`, success: 'Filing saved' }} />}
    </>
  );
}
