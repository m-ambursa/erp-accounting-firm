'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { date, figure } from '@/lib/format';
import type { Section, Statements } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Pill } from './bits';
import { PageTabs } from './tabs';

function Row({ label, value, level = 'line' }: { label: ReactNode; value: string; level?: 'line' | 'sub' | 'total' }) {
  return <tr className={cn(level === 'sub' && 'border-t font-medium', level === 'total' && 'border-y-2 border-foreground/70 font-semibold')}><td className={cn('py-1.5 pr-4', level === 'line' && 'pl-4 text-muted-foreground')}>{label}</td><td className="nums py-1.5 text-right whitespace-nowrap">{figure(value)}</td></tr>;
}
const Head = ({ children }: { children: ReactNode }) => <tr><th scope="rowgroup" colSpan={2} className="pt-5 pb-1 text-left text-sm font-semibold">{children}</th></tr>;
const Sections = ({ list }: { list: Section[] }) => <>{list.map((s) => <Group key={s.name} s={s} only={list.length === 1} />)}</>;
const Group = ({ s, only }: { s: Section; only: boolean }) => <><tr><td colSpan={2} className="pt-2 pb-0.5 text-xs text-muted-foreground">{s.name}</td></tr>{s.rows.map((r) => <Row key={r.code + r.name} label={r.id ? <Link className="hover:underline" href={`/accounting/ledger?account=${r.id}`}>{r.name}</Link> : r.name} value={r.amount} />)}{!only && <Row level="sub" label={`Total ${s.name.toLowerCase()}`} value={s.total} />}</>;
const Sheet = ({ title, sub, ok, children }: { title: string; sub: string; ok?: [boolean, string, string]; children: ReactNode }) => (
  <section className="card mx-auto max-w-3xl p-6 md:p-8"><header className="mb-2 flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">{title}</h2><p className="text-sm text-muted-foreground">{sub}</p></div>{ok && <Pill tone={ok[0] ? 'good' : 'bad'} text={ok[0] ? ok[1] : ok[2]} />}</header><table className="w-full text-sm"><caption className="sr-only">{title}</caption><tbody>{children}</tbody></table></section>);

export function StatementTabs({ s, param }: { s: Statements; param: string }) {
  const { profitAndLoss: pl, balanceSheet: bs, cashFlow: cf } = s;
  return (
    <PageTabs param={param} label="Statements" tabs={[
      { key: 'pl', label: 'Profit and loss', content: <Sheet title="Profit and loss" sub={`${date(pl.from)} to ${date(pl.to)}`}><Head>Income</Head><Sections list={pl.income} /><Row level="sub" label="Total income" value={pl.totalIncome} /><Head>Expenses</Head><Sections list={pl.expenses} /><Row level="sub" label="Total expenses" value={pl.totalExpenses} /><Row level="total" label={Number(pl.netProfit) < 0 ? 'Net loss' : 'Net profit'} value={pl.netProfit} /></Sheet> },
      { key: 'bs', label: 'Balance sheet', content: <Sheet title="Balance sheet" sub={`As at ${date(bs.asOf)}`} ok={[bs.balanced, 'In balance', 'Out of balance']}><Head>Assets</Head><Sections list={bs.assets} /><Row level="total" label="Total assets" value={bs.totalAssets} /><Head>Liabilities</Head><Sections list={bs.liabilities} /><Row level="sub" label="Total liabilities" value={bs.totalLiabilities} /><Head>Equity</Head><Sections list={bs.equity} /><Row label="Result not yet closed to reserves" value={bs.currentEarnings} /><Row level="sub" label="Total equity" value={bs.totalEquity} /><Row level="total" label="Total liabilities and equity" value={bs.totalLiabilitiesAndEquity} /></Sheet> },
      { key: 'cf', label: 'Cash flow', content: <Sheet title="Cash flow statement" sub={`${date(cf.from)} to ${date(cf.to)}, indirect method`} ok={[cf.reconciles, 'Agrees with the bank', 'Does not agree with the bank']}><Head>Operating activities</Head><Row label="Net profit" value={cf.netProfit} />{cf.operating.rows.map((r) => <Row key={r.code} label={`Change in ${r.name.toLowerCase()}`} value={r.amount} />)}<Row level="sub" label="Cash from operating activities" value={cf.operating.total} /><Head>Investing activities</Head>{cf.investing.rows.map((r) => <Row key={r.code} label={r.name} value={r.amount} />)}<Row level="sub" label="Cash from investing activities" value={cf.investing.total} /><Head>Financing activities</Head>{cf.financing.rows.map((r) => <Row key={r.code} label={r.name} value={r.amount} />)}<Row level="sub" label="Cash from financing activities" value={cf.financing.total} /><Row level="sub" label="Net change in cash" value={cf.netChange} /><Row label="Opening cash" value={cf.openingCash} /><Row level="total" label="Closing cash" value={cf.closingCash} /></Sheet> },
    ]} />
  );
}
