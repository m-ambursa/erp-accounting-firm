'use client';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { ThemeProvider, useTheme } from 'next-themes';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { api, ApiError } from '@/lib/api';
import { AuthProvider } from '@/lib/auth';
import { setCurrency } from '@/lib/format';
import { ConfirmProvider } from './bits';

export interface Branding { name: string; logoDataUrl: string | null; currency: { code: string; symbol: string } }
const BrandingCtx = createContext<Branding>({ name: '', logoDataUrl: null, currency: { code: 'NGN', symbol: '₦' } });
export const useBranding = () => useContext(BrandingCtx);
function BrandingProvider({ children }: { children: ReactNode }) {
  const { data } = useQuery({ queryKey: ['/settings/branding'], queryFn: () => api.get<Branding>('/settings/branding'), staleTime: 300_000 });
  if (data) setCurrency(data.currency.symbol);
  return <BrandingCtx.Provider value={data ?? { name: '', logoDataUrl: null, currency: { code: 'NGN', symbol: '₦' } }}>{children}</BrandingCtx.Provider>;
}
function Toasts() { const { resolvedTheme } = useTheme(); return <Toaster theme={resolvedTheme === 'dark' ? 'dark' : 'light'} position="bottom-right" richColors closeButton toastOptions={{ style: { fontFamily: 'var(--font-sans)', borderRadius: 16 } }} />; }

export function Providers({ children, nonce }: { children: ReactNode; nonce?: string }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: (n, e) => n < 2 && (!(e instanceof ApiError) || e.status === 0 || e.status >= 500), refetchOnWindowFocus: true } } }));
  // Forms rendered on the server do nothing until React attaches; tests and assistive tools can wait for this.
  useEffect(() => { document.documentElement.dataset.ready = 'true'; }, []);
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange nonce={nonce}>
      <QueryClientProvider client={client}><AuthProvider><BrandingProvider><TooltipProvider><ConfirmProvider>{children}</ConfirmProvider></TooltipProvider></BrandingProvider></AuthProvider><Toasts /></QueryClientProvider>
    </ThemeProvider>
  );
}
