import { cn } from '@/lib/utils';

/** Vertical bars rising to the middle and fading out: a ledger read as a skyline. */
const BARS = [5, 8, 12, 17, 22, 22, 17, 12, 8, 5];
export const Mark = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 38 24" className={cn('h-6 w-auto', className)} aria-hidden fill="currentColor">
    {BARS.map((h, i) => <rect key={i} x={i * 4 + (i > 4 ? 0.6 : 0)} y={(24 - h) / 2} width={1.6} height={h} rx={0.8} opacity={i < 5 ? 0.45 + i * 0.1375 : 1 - (i - 5) * 0.1375} />)}
  </svg>
);
export function Brand({ name, logo, className }: { name: string; logo: string | null; className?: string }) {
  return (
    <span className={cn('flex flex-col items-center gap-2 text-center', className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small data URL from settings */}
      {logo ? <img src={logo} alt="" className="max-h-12 max-w-40 object-contain" /> : <Mark className="h-7" />}
      <span className="font-mark text-[11px] leading-relaxed tracking-wide uppercase">{name}</span>
    </span>
  );
}
/** The stepped tonal strip from the brand board. */
export const Steps = ({ className }: { className?: string }) => (
  <div aria-hidden className={cn('flex', className)}>
    {['#0c1923', '#101f2d', '#142638', '#253648', '#36475a', '#4a596a', '#5f6c7b', '#76818e', '#8f98a2', '#a9b0b7', '#c3c7cc', '#dcdcdc', '#e9e9ee', '#f8f8ff'].map((c) => <span key={c} className="flex-1" style={{ background: c }} />)}
  </div>
);
