import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { Providers } from '@/components/app/providers';
import './globals.css';

export const metadata: Metadata = { title: 'Practice management', robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: '#d9dade' }, { media: '(prefers-color-scheme: dark)', color: '#0c1923' }] };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return <html lang="en" suppressHydrationWarning><body><Providers nonce={nonce}>{children}</Providers></body></html>;
}
