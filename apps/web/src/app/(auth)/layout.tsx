'use client';
import type { ReactNode } from 'react';
import { Brand, Steps } from '@/components/app/brand';
import { useBranding } from '@/components/app/providers';

export default function AuthLayout({ children }: { children: ReactNode }) {
  const b = useBranding();
  return (
    <div className="grid min-h-dvh place-items-center p-4">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-[32px] border-[3px] border-(--frame-edge) bg-card shadow-[0_40px_80px_-30px_rgb(12_25_35/.45)] md:min-h-[560px] md:grid-cols-2 dark:border">
        <div className="relative flex flex-col justify-center overflow-hidden px-8 py-10 text-[#f8f8ff] md:py-12" style={{ backgroundImage: 'linear-gradient(135deg,#142638,#0c1923)' }}>
          <Brand name={b.name} logo={b.logoDataUrl} className="scale-110 md:scale-125" />
          <Steps className="absolute inset-x-0 bottom-0 h-3 md:h-16" />
        </div>
        <main className="flex flex-col justify-center px-6 py-10 sm:px-10">{children}</main>
      </div>
    </div>
  );
}
