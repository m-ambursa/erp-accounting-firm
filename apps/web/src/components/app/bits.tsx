'use client';
import { AlertTriangle, ArrowLeft, Inbox, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { label as words } from '@/lib/format';
import { errorText } from '@/lib/hooks';
import { cn } from '@/lib/utils';

export function PageHeader({ title, description, actions, back, badge }: { title: string; description?: ReactNode; actions?: ReactNode; back?: { href: string; label: string }; badge?: ReactNode }) {
  useEffect(() => { document.title = title; }, [title]);
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && <Link href={back.href} className="mb-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" />{back.label}</Link>}
        <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">{title}{badge}</h1>
        {description && <div className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2" data-chrome>{actions}</div>}
    </header>
  );
}

export function Panel({ title, description, actions, children, className, bodyClass }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cn('card min-w-0 p-5 md:p-6', className)}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">{title && <h2 className="text-base font-semibold">{title}</h2>}{description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}</div>
          {actions && <div className="flex flex-wrap items-center gap-2" data-chrome>{actions}</div>}
        </div>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

const TONE = {
  good: 'ACTIVE PAID APPROVED POSTED COMPLETED DONE FILED COMPLIANT RESOLVED SETTLED AGREED PRESENT REMOTE SUCCEEDED VERIFIED RECONCILED OPEN_PERIOD LOW ON_TRACK',
  warn: 'SUBMITTED PENDING PARTIALLY_PAID IN_REVIEW ON_HOLD DUE_SOON RESPONDED LATE ON_LEAVE ONBOARDING OBJECTED MEDIUM HIGH_PRIORITY UNPAID RUNNING UNVERIFIED',
  bad: 'OVERDUE REJECTED SUSPENDED VOID REVERSED FAILED ABSENT HIGH URGENT CANCELLED EXITED ENDED',
  info: 'ISSUED IN_PROGRESS PLANNED FIELDWORK REVIEW RECEIVED OPEN PROSPECT KEY',
} as const;
const toneOf = (v: string) => (Object.entries(TONE).find(([, list]) => list.split(' ').includes(v))?.[0] ?? 'plain') as keyof typeof TONE | 'plain';
const TONE_CLASS = { good: 'bg-good-bg text-good', warn: 'bg-warn-bg text-warn', bad: 'bg-bad-bg text-bad', info: 'bg-info-bg text-info', plain: 'bg-secondary text-secondary-foreground' };
/** A status always says what it is in words; colour only supports it. */
export function Pill({ value, text, tone }: { value?: string | null; text?: string; tone?: keyof typeof TONE_CLASS }) {
  if (!value && !text) return null;
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-1 text-xs leading-none font-medium whitespace-nowrap', TONE_CLASS[tone ?? toneOf(value ?? '')])}>{text ?? words(value)}</span>;
}

export function Empty({ title, body, action, className }: { title: string; body?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center gap-2 px-4 py-12 text-center', className)}>
      <span className="mb-1 grid size-12 place-items-center rounded-full bg-secondary text-muted-foreground"><Inbox className="size-5" aria-hidden /></span>
      <p className="font-medium">{title}</p>
      {body && <p className="max-w-sm text-sm text-muted-foreground">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
export function Failed({ error, retry, className }: { error: unknown; retry?: () => void; className?: string }) {
  const e = error instanceof ApiError ? error : null;
  const title = e?.status === 404 ? 'Not found' : e?.status === 403 ? 'You do not have access to this' : 'This could not be loaded';
  return (
    <div role="alert" className={cn('flex flex-col items-center gap-2 px-4 py-12 text-center', className)}>
      <span className="mb-1 grid size-12 place-items-center rounded-full bg-bad-bg text-bad"><AlertTriangle className="size-5" aria-hidden /></span>
      <p className="font-medium">{title}</p>
      <p className="max-w-sm text-sm text-muted-foreground">{e?.status === 404 ? 'It may have been removed, or it belongs to work you are not assigned to.' : errorText(error)}</p>
      {e?.requestId && e.status >= 500 && <p className="text-xs text-muted-foreground">Reference {e.requestId}</p>}
      {retry && e?.status !== 404 && e?.status !== 403 && <Button variant="outline" size="sm" className="mt-2" onClick={retry}><RefreshCw />Try again</Button>}
    </div>
  );
}
export const Loading = ({ rows = 5, className }: { rows?: number; className?: string }) => (
  <div className={cn('space-y-2.5', className)} role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-11 w-full rounded-xl" />)}</div>
);

interface Loadable<T> { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown }
/** Shows loading, failure or the content, so no page forgets a state. */
export function Load<T>({ of, children, rows, card }: { of: Loadable<T>; children: (d: T) => ReactNode; rows?: number; card?: boolean }) {
  const wrap = (x: ReactNode) => (card ? <div className="card p-6">{x}</div> : x);
  if (of.data !== undefined) return <>{children(of.data)}</>;
  if (of.error) return wrap(<Failed error={of.error} retry={() => void of.refetch()} />);
  return wrap(<Loading rows={rows} />);
}

export function Facts({ items, className }: { items: [string, ReactNode][]; className?: string }) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-4 sm:grid-cols-2', className)}>
      {items.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 text-sm break-words">{v === null || v === undefined || v === '' ? '—' : v}</dd></div>)}
    </dl>
  );
}
export function Figure({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: 'bad' }) {
  return <div className="card min-w-0 p-5"><p className="text-xs text-muted-foreground">{label}</p><p className={cn('mt-1.5 text-base font-semibold tracking-tight break-words sm:text-xl', tone === 'bad' && 'text-bad')}>{value}</p>{note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}</div>;
}
export const Figures = ({ children }: { children: ReactNode }) => <div className="mb-5 grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">{children}</div>;
export function Meter({ value, max, label, className }: { value: number; max: number; label: string; className?: string }) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)} className={cn('h-2 overflow-hidden rounded-full bg-secondary', className)}>
      <div className={cn('h-full rounded-full', pct > 100 ? 'bg-destructive' : 'bg-primary')} style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
}
export const Alert = ({ children, tone = 'warn', className }: { children: ReactNode; tone?: 'warn' | 'bad' | 'info' | 'good'; className?: string }) => <div role={tone === 'bad' ? 'alert' : 'note'} className={cn('rounded-xl px-4 py-3 text-sm', TONE_CLASS[tone], className)}>{children}</div>;

interface Ask { title: string; body?: string; action: string; danger?: boolean }
const ConfirmCtx = createContext<(a: Ask) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [open, setOpen] = useState(false);
  const answer = useRef<(v: boolean) => void>(() => {});
  const confirm = useCallback((a: Ask) => { setAsk(a); setOpen(true); return new Promise<boolean>((ok) => { answer.current = ok; }); }, []);
  const close = (v: boolean) => { answer.current(v); setOpen(false); };
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <AlertDialog open={open} onOpenChange={(o) => { if (!o) close(false); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{ask?.title}</AlertDialogTitle><AlertDialogDescription>{ask?.body ?? 'Please confirm.'}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction variant={ask?.danger ? 'destructive' : 'default'} onClick={() => close(true)}>{ask?.action}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ConfirmCtx.Provider>
  );
}
