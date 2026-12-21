/** Reads the CSV exports Nigerian banks produce: one signed amount column, an amount with a DR/CR column, or separate debit and credit columns. */
export interface ParsedLine { date: string; description: string; reference: string | null; amount: number }
export interface Parsed { lines: ParsedLine[]; problems: string[] }

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  const sep = /^[^\n]*;[^\n]*;/.test(text) && !/^[^\n]*,[^\n]*,/.test(text) ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
export function parseDate(v: string): string | null {
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v); const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/.exec(v); const named = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{4}|\d{2})\b/.exec(v);
  if (iso) [y, m, d] = [+iso[1]!, +iso[2]!, +iso[3]!];
  else if (dmy) [d, m, y] = [+dmy[1]!, +dmy[2]!, +dmy[3]!];
  else if (named) [d, m, y] = [+named[1]!, MONTHS.indexOf(named[2]!.toLowerCase()) + 1, +named[3]!];
  else return null;
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}
export function parseAmount(v: string): number {
  const s = v.replace(/[₦,\s]|NGN/gi, ''); if (!s || s === '-') return 0;
  const n = Number(s.replace(/^\((.*)\)$/, '-$1').replace(/^(.*?)(CR|DR)$/i, (_, x: string, k: string) => (k.toUpperCase() === 'DR' ? `-${x}` : x)));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}
const find = (head: string[], ...names: RegExp[]) => { for (const n of names) { const i = head.findIndex((h) => n.test(h)); if (i >= 0) return i; } return -1; };
export function parseStatement(text: string): Parsed {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  const at = rows.findIndex((r) => r.some((c) => /date/i.test(c)) && r.some((c) => /amount|debit|credit|withdraw|deposit|money (in|out)/i.test(c)));
  if (at < 0) return { lines: [], problems: ['No heading row found. The file needs a date column and an amount column, or debit and credit columns.'] };
  const head = rows[at]!.map((h) => h.toLowerCase());
  const date = find(head, /^(trans(action)?|posting|post|book)?\.? ?date/, /date/); const text_ = find(head, /desc|narration|particular|remark|detail/); const ref = find(head, /ref|cheque/);
  const side = find(head, /^(dr|debit) ?\/ ?(cr|credit)$/, /indicator/, /^(trans(action)? ?)?type$/); const plain = head.map((h, i) => (i === side ? '' : h));
  const debit = find(plain, /debit|withdraw|money out/); const credit = find(plain, /credit|deposit|money in/); const amount = find(plain, /^amount/, /amount/);
  if (amount < 0 && (debit < 0 || credit < 0)) return { lines: [], problems: ['The file needs an amount column, or both a debit and a credit column.'] };
  const lines: ParsedLine[] = []; const problems: string[] = [];
  rows.slice(at + 1).forEach((r, i) => {
    const n = at + i + 2; const raw = r[date] ?? '';
    if (!raw || /balance|total/i.test(`${raw} ${r[text_] ?? ''}`) && !parseDate(raw)) return;
    const d = parseDate(raw); const a = debit >= 0 && credit >= 0 ? parseAmount(r[credit] ?? '') - Math.abs(parseAmount(r[debit] ?? '')) : /^d(r|ebit)?$/i.test(r[side] ?? '') ? -Math.abs(parseAmount(r[amount] ?? '')) : parseAmount(r[amount] ?? '');
    if (!d) problems.push(`Row ${n}: “${raw}” is not a date.`);
    else if (Number.isNaN(a)) problems.push(`Row ${n}: the amount could not be read.`);
    else if (a !== 0) lines.push({ date: d, description: (r[text_] || 'No description').slice(0, 300), reference: (ref >= 0 && r[ref] ? r[ref] : '').slice(0, 100) || null, amount: Math.round(a * 100) / 100 });
  });
  if (!lines.length && !problems.length) problems.push('The file has a heading row but no transactions.');
  return { lines, problems };
}
