'use client';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { Failed } from '@/components/app/bits';
import { Mark } from '@/components/app/brand';
import { Shell } from '@/components/app/shell';
import { useAuth } from '@/lib/auth';

export default function AppLayout({ children }: { children: ReactNode }) {
  const { user, ready, error, retry } = useAuth(); const router = useRouter(); const path = usePathname();
  useEffect(() => {
    if (!ready || error) return;
    if (!user) router.replace(`/login?next=${encodeURIComponent(path + window.location.search)}`);
    else if (user.mustChangePassword) router.replace('/change-password');
  }, [ready, error, user, router, path]);
  if (ready && error) return <div className="grid min-h-dvh place-items-center"><div className="card"><Failed error={null} retry={retry} /></div></div>;
  if (!ready || !user || user.mustChangePassword) return <div className="grid min-h-dvh place-items-center" role="status" aria-label="Loading"><Mark className="h-9 animate-pulse" /></div>;
  return <Shell>{children}</Shell>;
}
