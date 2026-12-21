import { describe, expect, it } from 'vitest';
import { parseAmount, parseCsv, parseDate, parseStatement } from '@/lib/statement';

describe('bank statement files', () => {
  it('reads debit and credit columns below a preamble', () => {
    const r = parseStatement('\uFEFFAccount,0123456789,\nTrans Date,Narration,Ref No,Debit,Credit,Balance\n01/12/2026,"TRANSFER, ACME ""LTD""",TX1,,"1,500,000.00","9,000,000.00"\n02-Dec-2026,COT,TX2,3750.50,,"8,996,249.50"\n');
    expect(r).toEqual({ problems: [], lines: [{ date: '2026-12-01', description: 'TRANSFER, ACME "LTD"', reference: 'TX1', amount: 1500000 }, { date: '2026-12-02', description: 'COT', reference: 'TX2', amount: -3750.5 }] });
  });
  it('reads one signed amount column', () => expect(parseStatement('Date,Description,Amount\n2026-12-01,A,-20\n2026-12-01,B,(30.10)\n').lines.map((l) => l.amount)).toEqual([-20, -30.1]));
  it('uses the DR/CR column for the direction', () => {
    expect(parseStatement('Date,Description,Amount,DR/CR\n2026-12-01,A,20,DR\n2026-12-01,B,30,CR\n').lines.map((l) => l.amount)).toEqual([-20, 30]);
    expect(parseStatement('Date,Description,Type,Amount\n2026-12-01,A,Debit,20\n2026-12-01,B,Credit,30\n').lines.map((l) => l.amount)).toEqual([-20, 30]);
  });
  it('names the rows it cannot read and keeps the rest', () => {
    const r = parseStatement('Date,Description,Amount\n31/02/2026,A,20\n2026-12-01,B,abc\n2026-12-02,C,5\n');
    expect(r.lines).toHaveLength(1); expect(r.problems).toEqual(['Row 2: “31/02/2026” is not a date.', 'Row 3: the amount could not be read.']);
  });
  it('explains a file it cannot use', () => { expect(parseStatement('hello').problems[0]).toMatch(/No heading row/); expect(parseStatement('Date,Debit\n').problems[0]).toMatch(/both a debit and a credit/); });
  it('handles quoting, day-first dates and money marks', () => {
    expect(parseCsv('a;b;c\n"x;1";2;3')).toEqual([['a', 'b', 'c'], ['x;1', '2', '3']]);
    expect([parseDate('5/12/26'), parseDate('2026-12-05T10:00'), parseDate('5 December 2026'), parseDate('soon')]).toEqual(['2026-12-05', '2026-12-05', '2026-12-05', null]);
    expect([parseAmount('₦1,200.00'), parseAmount('45.00DR'), parseAmount('45.00CR'), parseAmount('')]).toEqual([1200, -45, 45, 0]);
  });
});
