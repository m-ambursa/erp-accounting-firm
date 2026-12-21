'use client';
import { Bell, ChevronDown, KeyRound, LogOut, Menu, Moon, Search, Sun, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useEffect, useState, type ReactNode } from 'react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth, useUser } from '@/lib/auth';
import { initials, stamp } from '@/lib/format';
import { useDebounced, usePage, useSend } from '@/lib/hooks';
import type { Notice } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Failed, Loading } from './bits';
import { Brand } from './brand';
import { activeLink, visibleNav } from './nav';
import { useBranding } from './providers';

export const Face = ({ name, className }: { name: string; className?: string }) => <Avatar className={cn('size-9', className)}><AvatarFallback className="bg-brand text-xs font-medium text-primary-foreground">{initials(name)}</AvatarFallback></Avatar>;
const useUnread = () => useQuery({ queryKey: ['/notifications/unread'], queryFn: () => api.get<{ count: number }>('/notifications/unread'), refetchInterval: 60_000 }).data?.count ?? 0;

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { user, can } = useUser(); const path = usePathname(); const brand = useBranding();
  const groups = visibleNav((k) => can(k));
  const current = activeLink(path, groups.flatMap((g) => g.children ?? [g]));
  const [opened, setOpened] = useState<string | null>(null);
  const unread = useUnread();
  return (
    <div className="flex h-full flex-col">
      <Link href="/" onClick={onNavigate} className="mx-auto mt-8 mb-7 rounded-xl px-4 focus-visible:outline-2"><Brand name={brand.name} logo={brand.logoDataUrl} /></Link>
      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <ul className="space-y-1.5">
          {groups.map((g) => {
            const on = current === g || !!g.children?.includes(current!);
            const expanded = !!g.children && (opened === g.label || (on && opened !== `-${g.label}`));
            const pill = cn('group flex h-11 w-full items-center gap-3 rounded-full pr-3 pl-1 text-left text-sm outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50', on ? 'bg-brand font-medium text-primary-foreground shadow-chip' : 'text-muted-foreground hover:text-foreground');
            const chip = <span className={cn('grid size-9 shrink-0 place-items-center rounded-full border bg-chip text-foreground shadow-chip', on && 'border-transparent bg-card')}><g.icon className="size-4" aria-hidden /></span>;
            return (
              <li key={g.label}>
                {g.children ? <button className={pill} aria-expanded={expanded} onClick={() => setOpened(expanded ? `-${g.label}` : g.label)}>{chip}<span className="flex-1">{g.label}</span><ChevronDown aria-hidden className={cn('size-4 transition-transform', expanded && 'rotate-180')} /></button>
                  : <Link href={g.href} className={pill} aria-current={on ? 'page' : undefined} onClick={onNavigate}>{chip}{g.label}</Link>}
                {expanded && <ul className="my-1 ml-5 border-l py-1 pl-4">{g.children!.map((c) => <li key={c.href}><Link href={c.href} aria-current={current === c ? 'page' : undefined} onClick={onNavigate} className={cn('block rounded-lg px-3 py-1.5 text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground', current === c && 'font-medium text-foreground')}>{c.label}</Link></li>)}</ul>}
              </li>);
          })}
        </ul>
      </nav>
      <Link href="/account" onClick={onNavigate} className="mx-4 mb-5 flex items-center gap-3 rounded-2xl bg-strip p-3 hover:bg-accent">
        <span className="relative"><Face name={`${user.firstName} ${user.lastName}`} className="size-10" />{unread > 0 && <span className="nums absolute -top-1.5 -right-2 rounded-full border-2 border-sidebar bg-primary px-1.5 text-[11px] font-medium text-primary-foreground">{unread > 99 ? '99+' : unread}</span>}</span>
        <span className="min-w-0 pl-1"><span className="block truncate text-sm font-medium">{user.firstName} {user.lastName}</span><span className="block truncate text-xs text-muted-foreground">{user.roles.map((r) => r.name).join(', ')}</span></span>
      </Link>
    </div>
  );
}

function GlobalSearch() {
  const [open, setOpen] = useState(false); const [q, setQ] = useState('');
  const term = useDebounced(q.trim(), 200); const router = useRouter(); const { can } = useUser();
  const r = useQuery({ queryKey: ['/search', term], queryFn: () => api.get<{ type: string; id: string; title: string; detail: string; link: string }[]>('/search', { q: term }), enabled: open && term.length >= 2 });
  useEffect(() => {
    const f = (e: KeyboardEvent) => { const typing = (e.target as HTMLElement).closest('input,textarea,[contenteditable]'); if ((e.key === '/' && !typing) || (e.key === 'k' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); setOpen(true); } };
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f);
  }, []);
  const go = (href: string) => { setOpen(false); setQ(''); router.push(href); };
  const pages = visibleNav((k) => can(k)).flatMap((g) => g.children ?? [g]).filter((p) => q && p.label.toLowerCase().includes(q.trim().toLowerCase()));
  const kinds = [...new Set(r.data?.map((x) => x.type))];
  return (
    <>
      <button onClick={() => setOpen(true)} className="flex h-10 w-10 items-center justify-center gap-2 rounded-full border bg-card text-sm text-muted-foreground hover:text-foreground sm:w-64 sm:justify-start sm:px-4" aria-label="Search"><Search className="size-4" aria-hidden /><span className="hidden flex-1 text-left sm:block">Search</span><kbd className="hidden rounded border px-1.5 text-xs sm:block">/</kbd></button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="overflow-hidden p-0 sm:max-w-lg"><DialogTitle className="sr-only">Search</DialogTitle><DialogDescription className="sr-only">Find clients, engagements, invoices and pages</DialogDescription>
          <Command shouldFilter={false}>
            <CommandInput placeholder="Clients, engagements, invoices, pages…" value={q} onValueChange={setQ} />
            <CommandList className="max-h-96">
              {q.trim().length < 2 ? <p className="py-8 text-center text-sm text-muted-foreground">Type at least two letters.</p> : <CommandEmpty>{r.isFetching ? 'Searching…' : r.isError ? 'Search is not available right now.' : 'No results.'}</CommandEmpty>}
              {kinds.map((k) => <CommandGroup key={k} heading={k}>{r.data!.filter((x) => x.type === k).map((x) => <CommandItem key={x.id} value={x.id} onSelect={() => go(x.link)}><span className="min-w-0"><span className="block truncate">{x.title}</span><span className="block truncate text-xs text-muted-foreground">{x.detail}</span></span></CommandItem>)}</CommandGroup>)}
              {pages.length > 0 && <CommandGroup heading="Pages">{pages.map((p) => <CommandItem key={p.href} value={p.href} onSelect={() => go(p.href)}>{p.label}</CommandItem>)}</CommandGroup>}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
function Notifications() {
  const unread = useUnread(); const [open, setOpen] = useState(false); const router = useRouter();
  const r = usePage<Notice>(open ? '/notifications' : null, { pageSize: 8 });
  const send = useSend();
  const pick = (n: Notice) => { if (!n.readAt) send.mutate({ path: `/notifications/${n.id}/read` }); setOpen(false); if (n.link) router.push(n.link); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button variant="outline" size="icon" className="relative" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}><Bell />{unread > 0 && <span className="absolute top-2 right-2.5 size-2 rounded-full bg-destructive" />}</Button></PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between px-4 pt-4 pb-2"><p className="font-semibold">Notifications</p>{unread > 0 && <Button variant="ghost" size="sm" onClick={() => send.mutate({ path: '/notifications/read-all' })}>Mark all read</Button>}</div>
        <div className="max-h-96 overflow-y-auto px-2">
          {r.isPending ? <Loading rows={3} className="p-2" /> : r.error ? <Failed error={r.error} retry={() => void r.refetch()} className="py-6" /> : !r.data.data.length ? <p className="py-8 text-center text-sm text-muted-foreground">You are up to date.</p>
            : r.data.data.map((n) => <button key={n.id} onClick={() => pick(n)} className="flex w-full gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-accent"><span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-primary')} /><span className="min-w-0"><span className={cn('block text-sm', !n.readAt && 'font-medium')}>{n.title}{!n.readAt && <span className="sr-only"> (unread)</span>}</span><span className="text-xs text-muted-foreground">{stamp(n.createdAt)}</span></span></button>)}
        </div>
        <div className="border-t p-2"><Button variant="ghost" size="sm" className="w-full" asChild><Link href="/notifications" onClick={() => setOpen(false)}>See all</Link></Button></div>
      </PopoverContent>
    </Popover>
  );
}
function Topbar() {
  const { user } = useUser(); const { logout } = useAuth(); const { resolvedTheme, setTheme } = useTheme(); const router = useRouter();
  const [menu, setMenu] = useState(false);
  const name = `${user.firstName} ${user.lastName}`;
  return (
    <div className="flex items-center gap-2 px-4 pt-4 md:px-6 md:pt-5" data-chrome>
      <Sheet open={menu} onOpenChange={setMenu}><SheetTrigger asChild><Button variant="outline" size="icon" className="lg:hidden" aria-label="Open menu"><Menu /></Button></SheetTrigger><SheetContent side="left" className="w-72 bg-sidebar p-0"><SheetTitle className="sr-only">Menu</SheetTitle><SheetDescription className="sr-only">Main navigation</SheetDescription><Sidebar onNavigate={() => setMenu(false)} /></SheetContent></Sheet>
      <div className="ml-auto flex items-center gap-2">
        <GlobalSearch />
        <Button variant="outline" size="icon" aria-label="Switch between light and dark" onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}><Sun className="hidden dark:block" /><Moon className="dark:hidden" /></Button>
        <Notifications />
        <DropdownMenu>
          <DropdownMenuTrigger className="flex items-center gap-2.5 rounded-full pl-1 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" aria-label="Your account"><span className="hidden font-medium md:block">{name}</span><Face name={name} /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60"><DropdownMenuLabel className="font-normal"><span className="block truncate font-medium">{name}</span><span className="block truncate text-xs text-muted-foreground">{user.email}</span></DropdownMenuLabel><DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => router.push('/account')}><UserRound />My account</DropdownMenuItem><DropdownMenuItem onSelect={() => router.push('/account?tab=security')}><KeyRound />Password and sessions</DropdownMenuItem><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => void logout()}><LogOut />Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh md:p-4 xl:p-6 print:p-0">
      <a href="#content" className="sr-only z-50 rounded-full bg-card px-4 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to content</a>
      <div className="mx-auto flex min-h-dvh max-w-[1680px] overflow-clip bg-frame md:min-h-[calc(100dvh-2rem)] md:rounded-[32px] md:border-[3px] md:border-(--frame-edge) md:shadow-[0_40px_80px_-30px_rgb(12_25_35/.45)] dark:md:border print:block print:border-0 print:shadow-none">
        <aside className="hidden w-64 shrink-0 border-r bg-sidebar lg:block" data-chrome><div className="sticky top-0 h-[calc(100dvh-2rem)]"><Sidebar /></div></aside>
        <div className="flex min-w-0 flex-1 flex-col"><Topbar /><main id="content" className="min-w-0 flex-1 px-4 pt-5 pb-10 md:px-6" tabIndex={-1}>{children}</main></div>
      </div>
    </div>
  );
}
