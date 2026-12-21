'use client';
import { loginSchema } from '@ap/shared';
import { Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { Alert } from '@/components/app/bits';
import { FormField, resolverFor } from '@/components/app/form';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { errorText } from '@/lib/hooks';

/** Only paths on this site: anything else could send people to a look-alike page. */
const safe = (p: string | null) => (p && /^\/(?![/\\])/.test(p) && !p.startsWith('/login') ? p : '/');
export default function Login() {
  const { login, user, ready } = useAuth(); const router = useRouter(); const next = safe(useSearchParams().get('next'));
  const [failure, setFailure] = useState('');
  const form = useForm({ resolver: resolverFor(loginSchema), defaultValues: { email: '', password: '' } });
  useEffect(() => { if (ready && user) router.replace(user.mustChangePassword ? '/change-password' : next); }, [ready, user, router, next]);
  const go = form.handleSubmit(async (v) => { setFailure(''); try { await login(v.email, v.password); } catch (e) { setFailure(errorText(e)); form.setFocus('password'); } });
  return (
    <FormProvider {...form}>
      <form onSubmit={(e) => void go(e)} noValidate className="space-y-5">
        <div><h1 className="text-2xl font-semibold tracking-tight">Sign in</h1><p className="mt-1 text-sm text-muted-foreground">Use your work email and password.</p></div>
        <FormField f={{ name: 'email', label: 'Email', type: 'email', autoComplete: 'username' }} />
        <FormField f={{ name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' }} />
        {failure && <Alert tone="bad">{failure}</Alert>}
        <Button type="submit" className="w-full" disabled={form.formState.isSubmitting || !ready}>{form.formState.isSubmitting && <Loader2 className="animate-spin" />}Sign in</Button>
        <p className="text-center text-sm"><Link href="/forgot-password" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Forgot your password?</Link></p>
      </form>
    </FormProvider>
  );
}
