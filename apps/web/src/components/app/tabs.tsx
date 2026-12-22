'use client';
import { Tabs as T } from 'radix-ui';
import { useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { setAddress } from '@/lib/address';

export interface Tab { key: string; label: string; count?: number; content: ReactNode }
/** The open tab is part of the address, so links from notifications land in the right place. */
export function PageTabs({ tabs, label, param = 'tab' }: { tabs: (Tab | false | null | undefined)[]; label: string; param?: string }) {
  const list = tabs.filter((t): t is Tab => !!t);
  const search = useSearchParams();
  const wanted = search.get(param);
  const value = list.some((t) => t.key === wanted) ? wanted! : list[0]!.key;
  return (
    <T.Root value={value} onValueChange={(v) => setAddress(new URLSearchParams(v === list[0]!.key ? {} : { [param]: v }))}>
      <T.List aria-label={label} className="mb-4 flex w-full gap-1 relative overflow-x-auto rounded-full border bg-card p-1 sm:w-fit" data-chrome>
        {list.map((t) => <T.Trigger key={t.key} value={t.key} className="flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=active]:bg-brand data-[state=active]:text-primary-foreground">{t.label}{!!t.count && <span className="nums rounded-full bg-current/15 px-1.5 text-xs">{t.count}</span>}</T.Trigger>)}
      </T.List>
      {list.map((t) => <T.Content key={t.key} value={t.key} className="outline-none">{t.content}</T.Content>)}
    </T.Root>
  );
}
