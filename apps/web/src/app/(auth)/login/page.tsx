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
import { codeField } from '@/components/app/two-factor';
import { ApiError } from '@/lib/api';
import { setupPath, useAuth } from '@/lib/auth';
import { errorText } from '@/lib/hooks';

/** Only paths on this site: anything else could send people to a look-alike page. */
const safe = (p: string | null) => (p && /^\/(?![/\\])/.test(p) && !p.startsWith('/login') ? p : '/');
export default function Login() {
  const { login, user, ready } = useAuth(); const router = useRouter(); const next = safe(useSearchParams().get('next'));
  const [failure, setFailure] = useState(''); const [askCode, setAskCode] = useState(false);
  const form = useForm({ resolver: resolverFor(loginSchema, ['code']), defaultValues: { email: '', password: '', code: '' } });
  useEffect(() => { if (ready && user) router.replace(setupPath(user) ?? next); }, [ready, user, router, next]);
  useEffect(() => { if (askCode) form.setFocus('code'); }, [askCode, form]);
  const back = () => { setAskCode(false); setFailure(''); form.reset({ email: form.getValues('email'), password: '', code: '' }); };
  const go = form.handleSubmit(async (v) => {
    setFailure('');
    if (askCode && !v.code) { form.setError('code', { message: 'Required' }); return; }
    try { await login(v.email, v.password, v.code); } catch (e) {
      if (e instanceof ApiError && e.code === 'TWO_FACTOR_REQUIRED') { setAskCode(true); return; }
      setFailure(errorText(e));
      if (askCode) { form.setValue('code', ''); form.setFocus('code'); } else form.setFocus('password');
    }
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={(e) => void go(e)} noValidate className="space-y-5">
        <div><h1 className="text-2xl font-semibold tracking-tight">{askCode ? 'Enter your code' : 'Sign in'}</h1><p className="mt-1 text-sm text-muted-foreground">{askCode ? `Signing in as ${form.getValues('email')}.` : 'Use your work email and password.'}</p></div>
        {askCode ? <FormField f={codeField} /> : <><FormField f={{ name: 'email', label: 'Email', type: 'email', autoComplete: 'username' }} />
        <FormField f={{ name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' }} /></>}
        {failure && <Alert tone="bad">{failure}</Alert>}
        <Button type="submit" className="w-full" disabled={form.formState.isSubmitting || !ready}>{form.formState.isSubmitting && <Loader2 className="animate-spin" />}Sign in</Button>
        <p className="text-center text-sm">{askCode ? <button type="button" onClick={back} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Use a different account</button> : <Link href="/forgot-password" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Forgot your password?</Link>}</p>
        {askCode && <p className="text-center text-xs text-muted-foreground">Lost your phone and your recovery codes? Ask your administrator to reset two-factor sign-in.</p>}
      </form>
    </FormProvider>
  );
}
