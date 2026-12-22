'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { TwoFactorSetup } from '@/components/app/two-factor';
import { setupPath, useAuth } from '@/lib/auth';

export default function TwoFactor() {
  const { user, ready, reload, logout } = useAuth(); const router = useRouter();
  // The user is only reloaded once the recovery codes are saved, so this cannot take them off the screen.
  useEffect(() => { if (!ready) return; if (!user) router.replace('/login'); else if (setupPath(user) !== '/two-factor') router.replace(setupPath(user) ?? '/'); }, [ready, user, router]);
  if (!user || setupPath(user) !== '/two-factor') return null;
  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-semibold tracking-tight">Protect your account</h1><p className="mt-1 text-sm text-muted-foreground">Your firm requires a code from your phone as well as your password. You need an authenticator app.</p></div>
      <TwoFactorSetup enabled={false} onDone={() => void reload()} onSignOut={() => void logout()} />
    </div>
  );
}
