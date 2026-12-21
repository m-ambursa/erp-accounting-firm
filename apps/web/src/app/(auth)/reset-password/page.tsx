'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Alert } from '@/components/app/bits';
import { RecordForm } from '@/components/app/form';
import { newPassword, passwordFields } from '@/components/app/passwords';
import { Button } from '@/components/ui/button';

export default function Reset() {
  const token = useSearchParams().get('token'); const [done, setDone] = useState(false);
  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-semibold tracking-tight">Choose a password</h1><p className="mt-1 text-sm text-muted-foreground">This also signs you out everywhere else.</p></div>
      {done ? <><Alert tone="good">Your password is set.</Alert><Button asChild className="w-full"><Link href="/login">Sign in</Link></Button></>
        : !token ? <Alert tone="bad">This link is incomplete. Open the full link from your email, or <Link className="underline" href="/forgot-password">ask for a new one</Link>.</Alert>
        : <RecordForm schema={newPassword(false)} fields={passwordFields(false)} submit={{ path: '/auth/reset-password', success: 'Password set' }} submitLabel="Set password" transform={(v) => ({ token, password: v.password })} onDone={() => setDone(true)} />}
    </div>
  );
}
