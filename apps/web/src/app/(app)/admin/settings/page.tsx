'use client';
import { settingSchemas, type SettingKey, type Settings } from '@ap/shared';
import { useRef, useState } from 'react';
import { Alert, Facts, Load, PageHeader, Panel, Pill } from '@/components/app/bits';
import { RecordForm, type Field } from '@/components/app/form';
import { PageTabs } from '@/components/app/tabs';
import { Button } from '@/components/ui/button';
import { useGet, useSend } from '@/lib/hooks';
import type { Integrations } from '@/lib/types';

const FORMS: Record<Exclude<SettingKey, 'brand'>, { title: string; note?: string; fields: Field[] }> = {
  firm: { title: 'Firm profile', note: 'Appears on invoices, receipts and reports.', fields: [{ name: 'name', label: 'Trading name', required: true }, { name: 'legalName', label: 'Legal name', required: true }, { name: 'address', label: 'Address', type: 'textarea', rows: 2 }, { name: 'email', label: 'Email', type: 'email' }, { name: 'phone', label: 'Phone' }, { name: 'website', label: 'Website' }, { name: 'registrationNumber', label: 'Registration number' }, { name: 'tin', label: 'Tax identification number' }] },
  currency: { title: 'Currency', note: 'The books are kept in one currency. It cannot change once anything has been posted.', fields: [{ name: 'code', label: 'Code', required: true }, { name: 'symbol', label: 'Symbol', required: true }] },
  invoicing: { title: 'Invoices', fields: [{ name: 'prefix', label: 'Number prefix', required: true, help: 'Used for new invoices only.' }, { name: 'defaultTaxRate', label: 'VAT on new lines (%)', type: 'number', required: true }, { name: 'paymentInstructions', label: 'Payment instructions', type: 'textarea', rows: 3 }, { name: 'footer', label: 'Footer', type: 'textarea', rows: 2 }] },
  accounting: { title: 'Accounting controls', fields: [{ name: 'expensePartnerThreshold', label: 'Expenses above this need a partner', type: 'money', required: true, wide: true }, { name: 'requireSeparatePoster', label: 'Two people for every journal', type: 'switch', help: 'The person who prepares an entry cannot post it.' }] },
  payroll: { title: 'Payroll', note: 'Applied to gross pay in the next payroll that is prepared. Confirm the rates before use.', fields: [{ name: 'pensionEmployeePct', label: 'Employee pension (%)', type: 'number', required: true }, { name: 'pensionEmployerPct', label: 'Employer pension (%)', type: 'number', required: true }] },
  security: { title: 'Sign-in security', fields: [{ name: 'sessionDays', label: 'Stay signed in for (days)', type: 'number', required: true }, { name: 'maxFailedLogins', label: 'Failed attempts before a lock', type: 'number', required: true }, { name: 'lockoutMinutes', label: 'Lock lasts (minutes)', type: 'number', required: true }, { name: 'requireTwoFactor', label: 'Everyone must use two-factor sign-in', type: 'switch', help: 'People without it, you included, must set it up before they can continue.' }] },
  backup: { title: 'Automatic backups', fields: [{ name: 'hourUtc', label: 'Hour of day (UTC, 0 to 23)', type: 'number', required: true }, { name: 'keepDays', label: 'Keep for (days)', type: 'number', required: true }, { name: 'enabled', label: 'Back up every day', type: 'switch' }] },
};
function Logo({ value }: { value: string | null }) {
  const input = useRef<HTMLInputElement>(null); const [error, setError] = useState(''); const send = useSend('Logo saved');
  const read = async (f?: File) => { if (!f) return; if (!/^image\/(png|jpeg)$/.test(f.type) || f.size > 300_000) { setError('Use a PNG or JPEG under 300 KB.'); return; } setError(''); const logoDataUrl = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(f); }); send.mutate({ method: 'PUT', path: '/settings/brand', body: { logoDataUrl } }); };
  return (
    <Panel title="Logo" description="Used in the app and on PDF documents. PNG or JPEG under 300 KB."><div className="flex flex-wrap items-center gap-5"><div className="grid size-24 place-items-center overflow-hidden rounded-2xl border bg-white p-2 text-xs text-neutral-500">{value ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={value} alt="Current logo" className="max-h-full max-w-full object-contain" /> : 'No logo'}</div><input ref={input} type="file" accept="image/png,image/jpeg" aria-label="Logo file" className="sr-only" onChange={(e) => void read(e.target.files?.[0])} /><Button variant="outline" disabled={send.isPending} onClick={() => input.current?.click()}>{value ? 'Replace' : 'Upload'}</Button>{value && <Button variant="ghost" className="text-bad" disabled={send.isPending} onClick={() => send.mutate({ method: 'PUT', path: '/settings/brand', body: { logoDataUrl: null } })}>Remove</Button>}</div>{error && <p role="alert" className="mt-3 text-sm text-bad">{error}</p>}</Panel>
  );
}
function Connections() {
  const r = useGet<Integrations>('/settings/integrations'); const test = useSend('Test email queued. Check your inbox in a minute.');
  return (
    <Load of={r} card>{(x) => <div className="grid gap-5 lg:grid-cols-3">
      <Panel title="Email" actions={<Pill tone={x.email.configured ? 'good' : 'warn'} text={x.email.configured ? 'Set up' : 'Not set up'} />}><Facts className="sm:grid-cols-1" items={[['Server', x.email.host], ['From', x.email.from], ['Waiting to send', x.email.waiting], ['Failed', x.email.failed]]} />{x.email.configured ? <Button className="mt-4" size="sm" variant="outline" disabled={test.isPending} onClick={() => test.mutate({ path: '/settings/integrations/test-email' })}>Send me a test</Button> : <Alert className="mt-4">Messages wait in the queue until an SMTP server is configured on the server.</Alert>}</Panel>
      <Panel title="File storage" actions={<Pill tone={x.storage.healthy ? 'good' : 'bad'} text={x.storage.healthy ? 'Working' : 'Not reachable'} />}><Facts className="sm:grid-cols-1" items={[['Kind', x.storage.driver === 's3' ? 'S3-compatible' : 'Server disk'], ['Bucket', x.storage.bucket], ['Encrypted at rest', x.storage.encryptedAtRest ? 'Yes' : 'No']]} /></Panel>
      <Panel title="Background queue" actions={<Pill tone={x.queue.healthy ? 'good' : 'bad'} text={x.queue.healthy ? 'Working' : 'Not reachable'} />}><p className="text-sm text-muted-foreground">Runs reminders, email and backups. Without it, nothing automatic happens.</p></Panel>
      <p className="text-xs text-muted-foreground lg:col-span-3">Connection details and keys are set on the server, never in the browser.</p></div>}</Load>
  );
}
export default function FirmSettings() {
  const r = useGet<Settings>('/settings');
  const form = (k: Exclude<SettingKey, 'brand'>, s: Settings) => <Panel key={k} title={FORMS[k].title} description={FORMS[k].note}><RecordForm key={JSON.stringify(s[k])} schema={settingSchemas[k]} fields={FORMS[k].fields} values={s[k]} submit={{ method: 'PUT', path: `/settings/${k}`, success: `${FORMS[k].title} saved` }} /></Panel>;
  return (
    <>
      <PageHeader title="Firm settings" description="Every change is recorded in the audit log. The financial year is set under Accounting, Periods, and tax rules under Tax." />
      <Load of={r} card rows={8}>{(s) => <PageTabs label="Settings" tabs={[
        { key: 'firm', label: 'Firm', content: <div className="space-y-5">{form('firm', s)}<Logo value={s.brand.logoDataUrl} /></div> }, { key: 'money', label: 'Invoices and accounting', content: <div className="grid items-start gap-5 lg:grid-cols-2">{form('invoicing', s)}<div className="space-y-5">{form('accounting', s)}{form('payroll', s)}{form('currency', s)}</div></div> },
        { key: 'security', label: 'Security and backups', content: <div className="grid items-start gap-5 lg:grid-cols-2">{form('security', s)}{form('backup', s)}</div> }, { key: 'connections', label: 'Connections', content: <Connections /> },
      ]} />}</Load>
    </>
  );
}
