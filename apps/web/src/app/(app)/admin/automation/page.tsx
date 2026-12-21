'use client';
import { automationSchema } from '@ap/shared';
import { useState } from 'react';
import { z } from 'zod';
import { Load, PageHeader, Panel, Pill } from '@/components/app/bits';
import { FormDialog, type Field } from '@/components/app/form';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { stamp } from '@/lib/format';
import { useGet, useSend } from '@/lib/hooks';
import type { Automation } from '@/lib/types';

/** Days are typed as "14, 7, 1" and sent as numbers. */
const days = z.string().trim().transform((v, ctx) => { const n = v.split(/[\s,]+/).filter(Boolean).map(Number); if (!n.length || n.length > 10 || n.some((x) => !Number.isInteger(x) || x < 0 || x > 365)) { ctx.addIssue({ code: 'custom', message: 'Use whole numbers from 0 to 365, separated by commas' }); return z.NEVER; } return n; });
const formSchema = z.object({ daysBefore: days.optional(), daysAfter: days.optional(), dayOfMonth: z.coerce.number().int('Use a day from 1 to 28').min(1, 'Use a day from 1 to 28').max(28, 'Use a day from 1 to 28').optional(), emailClient: z.boolean().optional() });
const FIELDS: Record<keyof Automation['config'], Field> = { daysBefore: { name: 'daysBefore', label: 'Days before', placeholder: '14, 7, 1', required: true, wide: true, help: 'Sends once on each of these days.' }, daysAfter: { name: 'daysAfter', label: 'Days after', required: true, wide: true, placeholder: '1, 7, 14' }, dayOfMonth: { name: 'dayOfMonth', label: 'Day of the month', type: 'number', required: true, wide: true }, emailClient: { name: 'emailClient', label: 'Email the client', type: 'switch', help: 'Goes to the client’s billing email.' } };
const summary = (c: Automation['config']) => [c.daysBefore && `${c.daysBefore.join(', ')} days before`, c.daysAfter && `${c.daysAfter.join(', ')} days after`, c.dayOfMonth && `Day ${c.dayOfMonth} of the month`, c.emailClient !== undefined && (c.emailClient ? 'Emails the client' : 'Does not email the client')].filter(Boolean).join('. ') || 'Runs every day';
export default function AutomationPage() {
  const r = useGet<Automation[]>('/automations'); const send = useSend('Automation saved'); const run = useSend('Started. The result appears here in a moment.'); const [edit, setEdit] = useState<Automation | null>(null);
  return (
    <>
      <PageHeader title="Automation" description="Reminders and scheduled work. Nobody is reminded twice about the same thing." />
      <Load of={r} card rows={8}>{(list) => <Panel><ul className="space-y-2">{list.map((a) => { const last = a.runs[0]; return <li key={a.id} className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl bg-strip px-5 py-4"><Switch aria-label={a.name} checked={a.enabled} disabled={send.isPending} onCheckedChange={(enabled) => send.mutate({ method: 'PATCH', path: `/automations/${a.id}`, body: { enabled } })} /><div className="min-w-0 flex-1 basis-72"><h2 className="text-sm font-medium">{a.name}</h2><p className="text-sm text-muted-foreground">{a.description}</p><p className="mt-1 text-xs text-muted-foreground">{summary(a.config)}</p></div>
        <div className="w-44 text-xs text-muted-foreground">{last ? <><Pill value={last.status} /><p className="mt-1">{stamp(last.startedAt)}{last.status === 'SUCCEEDED' && `, ${last.affected} sent`}</p>{last.error && <p className="text-bad">{last.error}</p>}</> : 'Has not run yet'}</div>
        <div className="flex gap-2">{Object.keys(a.config).length > 0 && <Button size="sm" variant="outline" onClick={() => setEdit(a)}>Timing<span className="sr-only"> of {a.name}</span></Button>}<Button size="sm" variant="outline" disabled={!a.enabled || run.isPending} onClick={() => run.mutate({ path: `/automations/${a.id}/run` }, { onSuccess: () => { setTimeout(() => void r.refetch(), 2500); } })}>Run now<span className="sr-only">: {a.name}</span></Button></div></li>; })}</ul></Panel>}</Load>
      {edit && <FormDialog open onOpenChange={() => setEdit(null)} title={edit.name} description={edit.description} schema={formSchema} fields={(Object.keys(edit.config) as (keyof Automation['config'])[]).map((k) => FIELDS[k])} values={{ ...edit.config, ...(edit.config.daysBefore ? { daysBefore: edit.config.daysBefore.join(', ') } : {}), ...(edit.config.daysAfter ? { daysAfter: edit.config.daysAfter.join(', ') } : {}) }} transform={(config) => automationSchema.parse({ config })} submit={{ method: 'PATCH', path: `/automations/${edit.id}`, success: 'Automation saved' }} />}
    </>
  );
}
