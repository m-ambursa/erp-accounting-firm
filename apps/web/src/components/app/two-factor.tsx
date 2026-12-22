'use client';
import { twoFactorConfirmSchema, twoFactorEnableSchema, twoFactorSetupSchema } from '@ap/shared';
import { Copy, Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { Alert, Panel, Pill } from './bits';
import { FormDialog, RecordForm, type Field } from './form';

const passwordField: Field = { name: 'password', label: 'Your password', type: 'password', autoComplete: 'current-password', required: true, wide: true };
export const codeField: Field = { name: 'code', label: 'Sign-in code', autoComplete: 'one-time-code', required: true, wide: true, help: 'Six digits from your authenticator app, or a recovery code.' };

function Qr({ uri }: { uri: string }) {
  const [src, setSrc] = useState('');
  // Drawn in the browser, so the secret is never sent to another service.
  useEffect(() => { let live = true; void import('qrcode').then((q) => q.toDataURL(uri, { margin: 2, width: 200 })).then((s) => { if (live) setSrc(s); }, () => undefined); return () => { live = false; }; }, [uri]);
  // eslint-disable-next-line @next/next/no-img-element
  return <div className="grid size-[200px] shrink-0 place-items-center overflow-hidden rounded-2xl border bg-white">{src && <img src={src} alt="QR code for your authenticator app" width={200} height={200} />}</div>;
}

export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const text = codes.join('\n');
  const save = () => { const url = URL.createObjectURL(new Blob([`Recovery codes\n\n${text}\n\nEach works once.\n`], { type: 'text/plain' })); Object.assign(document.createElement('a'), { href: url, download: 'recovery-codes.txt' }).click(); setTimeout(() => URL.revokeObjectURL(url), 10_000); };
  return (
    <div className="space-y-5">
      <Alert>Save these now: they are not shown again. If you lose your phone, each one signs you in once. Keep them away from your phone.</Alert>
      <ul aria-label="Recovery codes" className="grid grid-cols-[repeat(auto-fit,minmax(11.5rem,1fr))] gap-x-6 gap-y-2 rounded-2xl bg-strip p-4 font-mono text-sm whitespace-nowrap">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => void navigator.clipboard.writeText(text).then(() => toast.success('Codes copied'), () => toast.error('Copy the codes by hand'))}><Copy />Copy</Button>
        <Button type="button" variant="outline" onClick={save}><Download />Download</Button>
        <Button type="button" onClick={onDone}>I have saved them</Button>
      </div>
    </div>
  );
}

/** Password, then the app, then the recovery codes. Someone moving to a new phone also gives a current code. */
export function TwoFactorSetup({ enabled, onDone, onSignOut }: { enabled: boolean; onDone: () => void; onSignOut?: () => void }) {
  const [app, setApp] = useState<{ secret: string; uri: string } | null>(null); const [codes, setCodes] = useState<string[] | null>(null);
  const out = onSignOut && <Button type="button" variant="ghost" onClick={onSignOut}>Sign out</Button>;
  if (codes) return <RecoveryCodes codes={codes} onDone={onDone} />;
  if (!app) return <RecordForm<{ secret: string; uri: string }> key="password" schema={enabled ? twoFactorConfirmSchema : twoFactorSetupSchema.omit({ code: true })} fields={enabled ? [passwordField, codeField] : [passwordField]} submit={{ path: '/auth/two-factor/setup' }} submitLabel="Continue" onDone={setApp} footer={out} />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-5">
        <Qr uri={app.uri} />
        <div className="min-w-0 flex-1 basis-48 space-y-3 text-sm"><p>Scan this with an authenticator app such as Google Authenticator, Microsoft Authenticator or 1Password.</p><p className="text-muted-foreground">Cannot scan it? Enter this key by hand:</p><p className="font-mono text-sm select-all">{app.secret.replace(/.{4}(?=.)/g, '$& ')}</p></div>
      </div>
      <RecordForm<{ recoveryCodes: string[] }> key="code" schema={twoFactorEnableSchema} fields={[{ name: 'code', label: 'Code shown in the app', autoComplete: 'one-time-code', required: true, wide: true }]} submit={{ path: '/auth/two-factor/enable', success: 'Two-factor sign-in is on' }} submitLabel="Turn on" onDone={(r) => setCodes(r.recoveryCodes)} footer={out} />
    </div>
  );
}

export function TwoFactorPanel() {
  const { user, reload } = useAuth(); const [open, setOpen] = useState(false); const [codes, setCodes] = useState<string[] | null>(null);
  if (!user) return null;
  const { enabled, required, recoveryCodesLeft: left } = user.twoFactor;
  const close = () => { setOpen(false); setCodes(null); void reload(); };
  return (
    <Panel title="Two-factor sign-in" description="Asks for a code from your phone as well as your password." actions={<Pill tone={enabled ? 'good' : 'warn'} text={enabled ? 'On' : 'Off'} />}>
      {enabled && <p className="mb-4 text-sm text-muted-foreground">{left} of 10 recovery codes left.{left < 3 && ' Create new ones soon.'}{required && ' Your firm requires two-factor sign-in.'}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={enabled ? 'outline' : 'default'} onClick={() => setOpen(true)}>{enabled ? 'Move to a new phone' : 'Turn on'}</Button>
        {enabled && <FormDialog<{ recoveryCodes: string[] }> title="Create new recovery codes" description="The old ones stop working." trigger={<Button size="sm" variant="outline">New recovery codes</Button>} schema={twoFactorConfirmSchema} fields={[passwordField, codeField]} submit={{ path: '/auth/two-factor/recovery-codes' }} submitLabel="Create codes" onDone={(r) => setCodes(r.recoveryCodes)} />}
        {enabled && !required && <FormDialog title="Turn off two-factor sign-in" description="Your password alone will then open your account." trigger={<Button size="sm" variant="outline">Turn off</Button>} schema={twoFactorConfirmSchema} fields={[passwordField, codeField]} submit={{ path: '/auth/two-factor/disable', success: 'Two-factor sign-in is off' }} submitLabel="Turn off" onDone={() => void reload()} />}
      </div>
      <Dialog open={open || !!codes} onOpenChange={(o) => { if (!o) close(); }}>
        {/* A stray click outside must not throw away codes that are shown once. */}
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl" onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader><DialogTitle>{codes ? 'Your new recovery codes' : enabled ? 'Move to a new phone' : 'Turn on two-factor sign-in'}</DialogTitle><DialogDescription className={codes ? 'sr-only' : undefined}>{codes ? 'Save these codes.' : enabled ? 'Your current app keeps working until the new one is set up.' : 'You need a phone with an authenticator app.'}</DialogDescription></DialogHeader>
          {codes ? <RecoveryCodes codes={codes} onDone={close} /> : <TwoFactorSetup enabled={enabled} onDone={close} />}
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
