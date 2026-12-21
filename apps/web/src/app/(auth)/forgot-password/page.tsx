'use client';
import { forgotSchema } from '@ap/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Alert } from '@/components/app/bits';
import { RecordForm } from '@/components/app/form';

export default function Forgot() {
  const [sent, setSent] = useState(false);
  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1><p className="mt-1 text-sm text-muted-foreground">We will email you a link that works for one hour.</p></div>
      {sent ? <Alert tone="info">If that address has an account, a link is on its way. If nothing arrives, ask an administrator for a reset link.</Alert>
        : <RecordForm schema={forgotSchema} fields={[{ name: 'email', label: 'Email', type: 'email', autoComplete: 'username', wide: true, required: true }]} submit={{ path: '/auth/forgot-password', success: 'Request sent' }} submitLabel="Email me a link" onDone={() => setSent(true)} />}
      <p className="text-center text-sm"><Link href="/login" className="text-muted-foreground underline-offset-4 hover:underline">Back to sign in</Link></p>
    </div>
  );
}
