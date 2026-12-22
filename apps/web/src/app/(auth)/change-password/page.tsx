'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { RecordForm } from '@/components/app/form';
import { newPassword, passwordFields } from '@/components/app/passwords';
import { Button } from '@/components/ui/button';
import { setupPath, useAuth } from '@/lib/auth';

export default function ChangePassword() {
  const { user, ready, reload, logout } = useAuth(); const router = useRouter();
  useEffect(() => { if (ready && !user) router.replace('/login'); }, [ready, user, router]);
  if (!user) return null;
  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-semibold tracking-tight">Choose your own password</h1><p className="mt-1 text-sm text-muted-foreground">Your account was set up with a temporary password. Replace it to continue.</p></div>
      <RecordForm schema={newPassword(true)} fields={passwordFields(true)} submit={{ path: '/auth/change-password', success: 'Password changed' }} submitLabel="Save and continue" transform={(v) => ({ currentPassword: v.currentPassword, newPassword: v.password })} onDone={() => { void reload().then((u) => router.replace(setupPath(u) ?? '/')); }} footer={<Button type="button" variant="ghost" onClick={() => void logout()}>Sign out</Button>} />
    </div>
  );
}
