import Link from 'next/link';
export default function NotFound() {
  return <main className="grid min-h-dvh place-items-center p-6"><div className="card max-w-sm p-8 text-center"><h1 className="text-lg font-semibold">Page not found</h1><p className="mt-1 text-sm text-muted-foreground">The address may be wrong, or the page has moved.</p><Link href="/" className="mt-5 inline-block rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-primary-foreground">Go to the dashboard</Link></div></main>;
}
