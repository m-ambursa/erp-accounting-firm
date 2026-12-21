import { StreamableFile } from '@nestjs/common';
import { D } from '@ap/shared';
import type { Settings } from '@ap/shared';
import PDFDocument from 'pdfkit';

export interface Column { key: string; label: string; money?: boolean; width?: number }
export interface ReportTable { title: string; subtitle?: string; columns: Column[]; rows: Record<string, unknown>[]; totals?: Record<string, unknown>; note?: string }

const cell = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? '' : String(v));
export const money = (v: unknown) => D(cell(v) || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** Leading = + - @ would run as a formula in Excel, so such text is prefixed. Numbers are left alone. */
const csvCell = (v: unknown) => {
  let s = cell(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCsv(t: ReportTable) {
  const row = (r: Record<string, unknown>) => t.columns.map((c) => csvCell(c.money && r[c.key] != null && r[c.key] !== '' ? D(cell(r[c.key])).toFixed(2) : r[c.key])).join(',');
  return '\uFEFF' + [t.columns.map((c) => csvCell(c.label)).join(','), ...t.rows.map(row), ...(t.totals ? [row(t.totals)] : [])].join('\r\n') + '\r\n';
}

export const NAVY = '#142638';
const GREY = '#5b6875';

/** The built-in PDF fonts have no naira sign, so amounts print with the currency code. */
const ascii = (s: string) => s.replace(/₦/g, 'NGN ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/→/g, '->');

export class Pdf {
  readonly doc: InstanceType<typeof PDFDocument>;
  private readonly done: Promise<Buffer>;
  readonly left = 48;
  readonly width: number;
  constructor(private readonly s: Pick<Settings, 'firm' | 'brand'>, title: string, landscape = false) {
    this.doc = new PDFDocument({ size: 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 48, bufferPages: true, info: { Title: title, Author: s.firm.name } });
    this.width = this.doc.page.width - 96;
    const chunks: Buffer[] = [];
    this.done = new Promise((ok, fail) => { this.doc.on('data', (c: Buffer) => chunks.push(c)); this.doc.on('end', () => ok(Buffer.concat(chunks))); this.doc.on('error', fail); });
    this.letterhead(title);
  }
  private letterhead(title: string) {
    const { doc } = this;
    const { firm, brand } = this.s;
    const logo = brand.logoDataUrl?.split(',')[1];
    let x = this.left;
    if (logo) { try { doc.image(Buffer.from(logo, 'base64'), x, 44, { fit: [110, 40] }); x += 124; } catch { /* unreadable logo: print the name only */ } }
    else {
      [4, 7, 10, 12, 10, 7, 4].forEach((h, i) => doc.rect(x + i * 4, 58 - h, 1.6, h * 2).fill(NAVY));
      x += 40;
    }
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(13).text(ascii(firm.name), x, 46, { width: 260 });
    doc.fillColor(GREY).font('Helvetica').fontSize(8).text(ascii([firm.address, firm.email, firm.phone].filter(Boolean).join('  |  ')), x, doc.y + 2, { width: 260 });
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(17).text(ascii(title), this.left + 280, 46, { width: this.width - 280, align: 'right' });
    doc.moveTo(this.left, 104).lineTo(this.left + this.width, 104).lineWidth(0.8).stroke('#c9d0d7');
    doc.x = this.left; doc.y = 118;
  }
  space(h: number) { if (this.doc.y + h > this.doc.page.height - 64) { this.doc.addPage(); this.doc.x = this.left; this.doc.y = 48; } }
  heading(t: string) { this.space(48); this.doc.moveDown(0.7).fillColor(NAVY).font('Helvetica-Bold').fontSize(11).text(ascii(t), this.left, undefined, { width: this.width }).moveDown(0.3); }
  text(t: string, muted = false) { this.space(24); this.doc.fillColor(muted ? GREY : '#1d2733').font('Helvetica').fontSize(9.5).text(ascii(t), this.left, undefined, { width: this.width }).moveDown(0.4); }
  pairs(items: [string, string][]) {
    for (const [k, v] of items) {
      this.space(16);
      const y = this.doc.y;
      this.doc.fillColor(GREY).font('Helvetica').fontSize(9).text(ascii(k), this.left, y, { width: 130 });
      const y1 = this.doc.y;
      this.doc.fillColor('#1d2733').text(ascii(v), this.left + 135, y, { width: this.width - 135 });
      this.doc.y = Math.max(y1, this.doc.y) + 2;
    }
  }
  table(columns: Column[], rows: Record<string, unknown>[], totals?: Record<string, unknown>) {
    const { doc } = this;
    const units = columns.reduce((a, c) => a + (c.width ?? 1), 0);
    const w = columns.map((c) => ((c.width ?? 1) / units) * this.width);
    const draw = (r: Record<string, unknown>, bold: boolean, head = false) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
      const texts = columns.map((c) => ascii(head ? c.label : c.money ? (r[c.key] == null || r[c.key] === '' ? '' : money(r[c.key])) : cell(r[c.key])));
      const h = Math.max(...texts.map((t, i) => doc.heightOfString(t || ' ', { width: w[i]! - 10 }))) + 9;
      if (doc.y + h > doc.page.height - 64) { doc.addPage(); doc.y = 48; if (!head) draw({}, true, true); doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5); }
      const y = doc.y;
      if (head) doc.rect(this.left, y, this.width, h).fill(NAVY);
      let x = this.left;
      texts.forEach((t, i) => { doc.fillColor(head ? '#ffffff' : '#1d2733').text(t, x + 5, y + 5, { width: w[i]! - 10, align: columns[i]!.money ? 'right' : 'left' }); x += w[i]!; });
      if (!head) doc.moveTo(this.left, y + h).lineTo(this.left + this.width, y + h).lineWidth(0.4).stroke('#dcdfe3');
      doc.x = this.left; doc.y = y + h;
    };
    draw({}, true, true);
    if (!rows.length) this.text('Nothing to show.', true);
    rows.forEach((r) => draw(r, r.bold === true));
    if (totals) draw(totals, true);
    doc.moveDown(0.6);
  }
  async end(footer = '') {
    const { doc } = this;
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0;
      doc.fillColor(GREY).font('Helvetica').fontSize(7.5).text(ascii(footer), this.left, doc.page.height - 40, { width: this.width - 80, height: 20, ellipsis: true });
      doc.text(`Page ${i + 1} of ${range.count}`, this.left + this.width - 80, doc.page.height - 40, { width: 80, align: 'right', lineBreak: false });
    }
    doc.end();
    return this.done;
  }
}

export const fileName = (s: string) => s.replace(/[^\w.\- ]+/g, '_').slice(0, 120);
export const pdfFile = (buf: Buffer, name: string) => new StreamableFile(buf, { type: 'application/pdf', disposition: `attachment; filename="${fileName(name)}.pdf"` });

export async function exportTable(t: ReportTable, format: 'csv' | 'pdf', s: Pick<Settings, 'firm' | 'brand'>) {
  if (format === 'csv') return new StreamableFile(Buffer.from(toCsv(t), 'utf8'), { type: 'text/csv; charset=utf-8', disposition: `attachment; filename="${fileName(t.title)}.csv"` });
  const pdf = new Pdf(s, t.title, t.columns.length > 6);
  if (t.subtitle) pdf.text(t.subtitle, true);
  pdf.table(t.columns, t.rows, t.totals);
  if (t.note) pdf.text(t.note, true);
  return pdfFile(await pdf.end(`${s.firm.name} - generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`), t.title);
}
