import { Injectable, NotFoundException } from '@nestjs/common';
import type { Amount, creditNoteSchema, invoiceItemSchema, recurringSchema, reverseSchema } from '@ap/shared';
import { computeTotals, D, dateOnly, invoiceSchema, listQuery, round2 } from '@ap/shared';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Invoice, Prisma } from '../../generated/prisma/client.js';
import type { InvoiceStatus } from '../../generated/prisma/enums.js';
import { AccessService } from '../../core/access.service.js';
import { ActivityService } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { conflict, day, dayOrNull, invalid, iso, like, orderBy, page, paging, today, readableDate } from '../../core/http.js';
import { ACC } from '../../core/ledger-accounts.js';
import { Pdf, pdfFile, money } from '../../core/output.js';
import { PostingService } from '../../core/posting.service.js';
import { PrismaService, type Tx } from '../../core/prisma.service.js';
import { SettingsStore } from '../../core/settings.store.js';

export const invoiceQuery = listQuery.extend({ status: z.enum(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID', 'OPEN', 'OVERDUE']).optional(), clientId: z.uuid().optional(), engagementId: z.uuid().optional(), from: dateOnly.optional(), to: dateOnly.optional() });
type InvoiceInput = z.output<typeof invoiceSchema>;
type Item = z.output<typeof invoiceItemSchema>;
type Actor = Pick<AuthUser, 'id' | 'ip'>;
const OPEN: InvoiceStatus[] = ['ISSUED', 'PARTIALLY_PAID'];

/** Balance and status always follow from the three amounts. */
export function settle(i: Pick<Invoice, 'total'>, paid: Amount, credited: Amount) {
  const settled = D(paid).plus(D(credited));
  const balance = D(i.total).minus(settled);
  return { amountPaid: D(paid).toFixed(2), amountCredited: D(credited).toFixed(2), balance: balance.toFixed(2), status: (balance.isZero() ? 'PAID' : settled.gt(0) ? 'PARTIALLY_PAID' : 'ISSUED') as InvoiceStatus };
}
export function advance(d: Date, f: 'MONTHLY' | 'QUARTERLY' | 'ANNUALLY') { return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + { MONTHLY: 1, QUARTERLY: 3, ANNUALLY: 12 }[f], d.getUTCDate())); }

@Injectable()
export class InvoicesService {
  constructor(private readonly db: PrismaService, private readonly access: AccessService, private readonly posting: PostingService, private readonly activity: ActivityService, private readonly settings: SettingsStore) {}

  list(u: AuthUser, q: z.output<typeof invoiceQuery>) {
    const where: Prisma.InvoiceWhereInput = { AND: [{ client: this.access.clients(u) }, {
      ...(q.status === 'OPEN' ? { status: { in: OPEN } } : q.status === 'OVERDUE' ? { status: { in: OPEN }, dueDate: { lt: today() } } : { status: q.status }), clientId: q.clientId, engagementId: q.engagementId,
      issueDate: { gte: q.from ? day(q.from) : undefined, lte: q.to ? day(q.to) : undefined }, ...(q.q ? { OR: [{ number: like(q.q) }, { client: { name: like(q.q) } }] } : {}),
    }] };
    return page(q, this.db.invoice.findMany({ where, include: { client: { select: { id: true, name: true } } }, ...paging(q), orderBy: orderBy(q, ['number', 'issueDate', 'dueDate', 'total', 'balance', 'status', 'client.name'], { createdAt: 'desc' }) }), this.db.invoice.count({ where }));
  }
  async get(u: AuthUser, id: string) {
    const i = await this.db.invoice.findFirst({ where: { AND: [{ id }, { client: this.access.clients(u) }] }, include: { client: true, engagement: { select: { id: true, name: true, code: true } }, items: { orderBy: { lineNo: 'asc' } }, payments: { orderBy: { date: 'asc' }, include: { bankAccount: { select: { bankName: true } } } }, creditNotes: { orderBy: { date: 'asc' } }, timeEntries: { select: { id: true } } } });
    if (!i) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Invoice not found.' });
    return i;
  }

  private build(items: Item[]) {
    const t = computeTotals(items as { quantity: number; unitPrice: number; discountPct: number; taxRate: number }[]);
    if (t.total.lte(0)) throw invalid('The invoice total must be more than zero.');
    return {
      header: { subtotal: t.subtotal.toFixed(2), discountTotal: t.discountTotal.toFixed(2), taxTotal: t.taxTotal.toFixed(2), total: t.total.toFixed(2), balance: t.total.toFixed(2) },
      rows: items.map((i, n) => ({ lineNo: n + 1, description: i.description, quantity: i.quantity as number, unitPrice: i.unitPrice as number, discountPct: i.discountPct, taxRate: i.taxRate, netAmount: t.rows[n]!.net.toFixed(2), taxAmount: t.rows[n]!.tax.toFixed(2) })),
    };
  }
  private async check(u: AuthUser, b: { clientId: string; engagementId?: string | null }) {
    const c = await this.access.client(u, b.clientId);
    if (c.status === 'ARCHIVED') throw conflict('This client is archived.');
    if (b.engagementId && (await this.access.engagement(u, b.engagementId)).clientId !== b.clientId) throw invalid('That engagement belongs to another client.');
  }
  private async attachTime(tx: Tx, invoiceId: string, engagementId: string | null | undefined, ids: string[]) {
    await tx.timeEntry.updateMany({ where: { invoiceId }, data: { invoiceId: null } });
    if (!ids.length) return;
    const { count } = await tx.timeEntry.updateMany({ where: { id: { in: ids }, engagementId: engagementId ?? '00000000-0000-0000-0000-000000000000', status: 'APPROVED', billable: true, invoiceId: null }, data: { invoiceId } });
    if (count !== new Set(ids).size) throw conflict('Some of the time entries were already billed or are not approved.');
  }
  async create(u: AuthUser, b: InvoiceInput) {
    await this.check(u, b);
    const { header, rows } = this.build(b.items);
    return this.db.$transaction(async (tx) => {
      const i = await tx.invoice.create({ data: { ...header, number: `DRAFT-${randomUUID().slice(0, 8).toUpperCase()}`, clientId: b.clientId, engagementId: b.engagementId, issueDate: day(b.issueDate), dueDate: day(b.dueDate), notes: b.notes, createdById: u.id, items: { create: rows } } });
      await this.attachTime(tx, i.id, b.engagementId, b.timeEntryIds);
      await this.activity.log(u, { module: 'invoices', action: 'invoice.create', entityType: 'Invoice', entityId: i.id, clientId: b.clientId, summary: `Drafted an invoice for ${header.total}` }, tx);
      return i;
    });
  }
  private async draft(u: AuthUser, id: string) {
    const i = await this.get(u, id);
    if (i.status !== 'DRAFT') throw conflict('Issued invoices cannot be changed. Raise a credit note or void it.');
    return i;
  }
  async update(u: AuthUser, id: string, b: InvoiceInput) {
    await this.draft(u, id);
    await this.check(u, b);
    const { header, rows } = this.build(b.items);
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.invoice.updateMany({ where: { id, status: 'DRAFT' }, data: { ...header, clientId: b.clientId, engagementId: b.engagementId, issueDate: day(b.issueDate), dueDate: day(b.dueDate), notes: b.notes } });
      if (!count) throw conflict('This invoice has just been issued.');
      await tx.invoiceItem.deleteMany({ where: { invoiceId: id } });
      await tx.invoiceItem.createMany({ data: rows.map((r) => ({ ...r, invoiceId: id })) });
      await this.attachTime(tx, id, b.engagementId, b.timeEntryIds);
      await this.activity.log(u, { module: 'invoices', action: 'invoice.update', entityType: 'Invoice', entityId: id, clientId: b.clientId, summary: `Edited a draft invoice, now ${header.total}` }, tx);
    });
  }
  async remove(u: AuthUser, id: string) {
    const i = await this.draft(u, id);
    await this.db.invoice.delete({ where: { id, status: 'DRAFT' } });
    await this.activity.log(u, { module: 'invoices', action: 'invoice.delete', entityType: 'Invoice', entityId: id, clientId: i.clientId, summary: `Deleted a draft invoice for ${D(i.total).toFixed(2)}` });
  }

  async issue(u: AuthUser, id: string) { await this.draft(u, id); return this.db.$transaction((tx) => this.issueIn(tx, u, id)); }
  private async issueIn(tx: Tx, u: Actor, id: string) {
    const { prefix } = await this.settings.get('invoicing');
    const { count } = await tx.invoice.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'ISSUED', issuedAt: new Date() } });
    if (!count) throw conflict('This invoice was already issued.');
    const i = await tx.invoice.findUniqueOrThrow({ where: { id }, include: { client: true } });
    const number = await this.posting.nextNumber(tx, 'invoice', prefix, i.issueDate);
    const e = await this.posting.post(tx, u.id, { date: i.issueDate, description: `${number} to ${i.client.name}`, reference: number, sourceType: 'Invoice', sourceId: id, lines: [
      { account: { code: ACC.RECEIVABLE }, debit: i.total }, { account: { code: ACC.FEES }, credit: D(i.subtotal).minus(D(i.discountTotal)) }, { account: { code: ACC.OUTPUT_VAT }, credit: i.taxTotal },
    ] });
    await this.activity.log(u, { module: 'invoices', action: 'invoice.issue', entityType: 'Invoice', entityId: id, clientId: i.clientId, summary: `Issued ${number} to ${i.client.name}` }, tx);
    return tx.invoice.update({ where: { id }, data: { number, journalEntryId: e.id } });
  }
  async void(u: AuthUser, id: string, b: z.output<typeof reverseSchema>) {
    const i = await this.get(u, id);
    if (i.status !== 'ISSUED') throw conflict(i.status === 'DRAFT' ? 'Delete the draft instead.' : 'Only an invoice with no payments or credits can be voided.');
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.invoice.updateMany({ where: { id, status: 'ISSUED', amountPaid: 0, amountCredited: 0 }, data: { status: 'VOID' } });
      if (!count) throw conflict('Someone else changed this invoice. Reload and try again.');
      await tx.timeEntry.updateMany({ where: { invoiceId: id }, data: { invoiceId: null } });
      await this.posting.reverse(tx, u.id, i.journalEntryId!, day(b.date), b.reason);
      await this.activity.log(u, { module: 'invoices', action: 'invoice.void', entityType: 'Invoice', entityId: id, clientId: i.clientId, summary: `Voided ${i.number}: ${b.reason}` }, tx);
    });
  }
  async credit(u: AuthUser, id: string, b: z.output<typeof creditNoteSchema>) {
    await this.get(u, id);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const i = await tx.invoice.findUniqueOrThrow({ where: { id }, include: { creditNotes: true, client: true } });
      const amount = D(b.amount as number);
      if (!OPEN.includes(i.status)) throw conflict('Credit notes apply to issued invoices with a balance.');
      if (amount.gt(D(i.balance))) throw invalid(`That is more than the ${D(i.balance).toFixed(2)} outstanding.`);
      if (day(b.date) < i.issueDate) throw invalid('A credit note cannot be dated before its invoice.');
      // Tax follows the running total, so several part credits never drift from the invoice's tax.
      const credited = D(i.amountCredited).plus(amount);
      const taxSoFar = i.creditNotes.reduce((a, c) => a.plus(D(c.taxAmount)), D(0));
      const tax = round2(credited.times(D(i.taxTotal)).div(D(i.total))).minus(taxSoFar);
      const number = await this.posting.nextNumber(tx, 'credit', 'CN', day(b.date));
      const e = await this.posting.post(tx, u.id, { date: day(b.date), description: `${number} against ${i.number}: ${b.reason}`, reference: number, sourceType: 'CreditNote', sourceId: id, lines: [
        { account: { code: ACC.FEES }, debit: amount.minus(tax) }, { account: { code: ACC.OUTPUT_VAT }, debit: tax }, { account: { code: ACC.RECEIVABLE }, credit: amount },
      ] });
      const cn = await tx.creditNote.create({ data: { number, invoiceId: id, date: day(b.date), netAmount: amount.minus(tax).toFixed(2), taxAmount: tax.toFixed(2), total: amount.toFixed(2), reason: b.reason, journalEntryId: e.id, createdById: u.id } });
      await tx.invoice.update({ where: { id }, data: settle(i, i.amountPaid, credited) });
      await this.activity.log(u, { module: 'invoices', action: 'credit_note.create', entityType: 'Invoice', entityId: id, clientId: i.clientId, summary: `Raised ${number} for ${amount.toFixed(2)} against ${i.number}` }, tx);
      return cn;
    });
  }

  // ── recurring ──
  recurring(u: AuthUser, q: z.output<typeof listQuery>) {
    const where: Prisma.RecurringInvoiceWhereInput = { client: this.access.clients(u), ...(q.q ? { name: like(q.q) } : {}) };
    return page(q, this.db.recurringInvoice.findMany({ where, include: { client: { select: { id: true, name: true } }, _count: { select: { invoices: true } } }, ...paging(q), orderBy: { nextRunDate: 'asc' } }), this.db.recurringInvoice.count({ where }));
  }
  async saveRecurring(u: AuthUser, b: z.output<typeof recurringSchema>, id?: string) {
    await this.check(u, b);
    this.build(b.items);
    if (b.autoIssue) u.demand('invoices.issue', 'You need permission to issue invoices to have them issued automatically.');
    if (id && !(await this.db.recurringInvoice.count({ where: { id, client: this.access.clients(u) } }))) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Schedule not found.' });
    const data = { ...b, nextRunDate: day(b.nextRunDate), endDate: dayOrNull(b.endDate) ?? null, items: b.items as Prisma.InputJsonValue };
    const r = id ? await this.db.recurringInvoice.update({ where: { id }, data }) : await this.db.recurringInvoice.create({ data: { ...data, createdById: u.id } });
    await this.activity.log(u, { module: 'invoices', action: id ? 'recurring.update' : 'recurring.create', entityType: 'RecurringInvoice', entityId: r.id, clientId: b.clientId, summary: `${id ? 'Updated' : 'Scheduled'} recurring invoice “${b.name}”` });
    return r;
  }
  async toggleRecurring(u: AuthUser, id: string) {
    const r = await this.db.recurringInvoice.findFirst({ where: { id, client: this.access.clients(u) } });
    if (!r) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Schedule not found.' });
    await this.activity.log(u, { module: 'invoices', action: 'recurring.toggle', entityType: 'RecurringInvoice', entityId: id, clientId: r.clientId, summary: `${r.isActive ? 'Paused' : 'Resumed'} recurring invoice “${r.name}”` });
    return this.db.recurringInvoice.update({ where: { id }, data: { isActive: !r.isActive } });
  }
  /** Called by the worker. Creating the invoice and moving the date on are one transaction, so a rerun never bills twice. */
  async runRecurring(asOf = today()) {
    let made = 0;
    const failures: string[] = [];
    const due = await this.db.recurringInvoice.findMany({ where: { isActive: true, nextRunDate: { lte: asOf }, client: { status: { not: 'ARCHIVED' } } }, select: { id: true, name: true } });
    for (const { id, name } of due) {
      try {
        for (let more = true; more;) {
          more = await this.db.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT "id" FROM "RecurringInvoice" WHERE "id" = ${id}::uuid FOR UPDATE`;
            const r = await tx.recurringInvoice.findUniqueOrThrow({ where: { id }, include: { client: true } });
            if (!r.isActive || r.nextRunDate > asOf) return false;
            if (r.endDate && r.nextRunDate > r.endDate) { await tx.recurringInvoice.update({ where: { id }, data: { isActive: false } }); return false; }
            const { header, rows } = this.build(r.items as unknown as Item[]);
            const i = await tx.invoice.create({ data: { ...header, number: `DRAFT-${randomUUID().slice(0, 8).toUpperCase()}`, clientId: r.clientId, engagementId: r.engagementId, recurringId: id, issueDate: r.nextRunDate, dueDate: new Date(r.nextRunDate.getTime() + r.client.paymentTermsDays * 86_400_000), notes: r.notes, createdById: r.createdById, items: { create: rows } } });
            if (r.autoIssue) await this.issueIn(tx, { id: r.createdById, ip: null }, i.id);
            await tx.recurringInvoice.update({ where: { id }, data: { nextRunDate: advance(r.nextRunDate, r.frequency) } });
            made++;
            return true;
          });
        }
      } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
    }
    return { made, failures };
  }

  // ── PDFs ──
  async pdf(u: AuthUser, id: string) {
    const [i, s] = await Promise.all([this.get(u, id), this.settings.all()]);
    const cur = s.currency.code;
    const pdf = new Pdf(s, i.status === 'DRAFT' ? 'DRAFT INVOICE' : i.status === 'VOID' ? 'VOID INVOICE' : 'INVOICE');
    pdf.pairs([['Invoice number', i.number], ['Issue date', readableDate(i.issueDate)], ['Due date', readableDate(i.dueDate)], ['Bill to', i.client.name], ['Address', i.client.billingAddress ?? i.client.address ?? '-'], ...(i.client.tin ? [['Client TIN', i.client.tin] as [string, string]] : []), ...(i.engagement ? [['Engagement', `${i.engagement.code} ${i.engagement.name}`] as [string, string]] : []), ...(s.firm.tin ? [['Our TIN', s.firm.tin] as [string, string]] : [])]);
    pdf.doc.moveDown(0.8);
    pdf.table([{ key: 'description', label: 'Description', width: 4 }, { key: 'quantity', label: 'Qty', money: true }, { key: 'unitPrice', label: 'Unit price', money: true, width: 1.6 }, { key: 'disc', label: 'Discount' }, { key: 'tax', label: 'VAT' }, { key: 'netAmount', label: `Amount (${cur})`, money: true, width: 1.7 }],
      i.items.map((x) => ({ ...x, disc: D(x.discountPct).isZero() ? '' : `${D(x.discountPct)}%`, tax: `${D(x.taxRate)}%` })));
    pdf.pairs([['Subtotal', `${cur} ${money(i.subtotal)}`], ...(D(i.discountTotal).gt(0) ? [['Discount', `${cur} -${money(i.discountTotal)}`] as [string, string]] : []), ['VAT', `${cur} ${money(i.taxTotal)}`], ['Total', `${cur} ${money(i.total)}`], ...(D(i.amountPaid).gt(0) ? [['Paid', `${cur} -${money(i.amountPaid)}`] as [string, string]] : []), ...(D(i.amountCredited).gt(0) ? [['Credited', `${cur} -${money(i.amountCredited)}`] as [string, string]] : []), ['Balance due', `${cur} ${money(i.status === 'VOID' ? 0 : i.balance)}`]]);
    if (i.notes) { pdf.heading('Notes'); pdf.text(i.notes); }
    if (s.invoicing.paymentInstructions) { pdf.heading('How to pay'); pdf.text(s.invoicing.paymentInstructions); }
    return pdfFile(await pdf.end(s.invoicing.footer || s.firm.legalName), i.number);
  }
  async creditPdf(u: AuthUser, id: string) {
    const c = await this.db.creditNote.findUniqueOrThrow({ where: { id } });
    const [i, s] = await Promise.all([this.get(u, c.invoiceId), this.settings.all()]);
    const pdf = new Pdf(s, 'CREDIT NOTE');
    const cur = s.currency.code;
    pdf.pairs([['Credit note', c.number], ['Date', readableDate(c.date)], ['Client', i.client.name], ['Against invoice', i.number], ['Reason', c.reason], ['Net', `${cur} ${money(c.netAmount)}`], ['VAT', `${cur} ${money(c.taxAmount)}`], ['Total credited', `${cur} ${money(c.total)}`]]);
    return pdfFile(await pdf.end(s.firm.legalName), c.number);
  }
}
