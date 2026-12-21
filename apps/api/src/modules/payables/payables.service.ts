import { ForbiddenException, Injectable } from '@nestjs/common';
import type { billPaymentSchema, billSchema, decisionSchema, expenseSchema, reverseSchema, vendorSchema } from '@ap/shared';
import { computeLine, D, dateOnly, listQuery, sum } from '@ap/shared';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { AccessService } from '../../core/access.service.js';
import { ActivityService, diff } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { conflict, day, invalid, like, orderBy, page, paging, today } from '../../core/http.js';
import { ACC } from '../../core/ledger-accounts.js';
import { NotifyService } from '../../core/notify.service.js';
import { PostingService } from '../../core/posting.service.js';
import { PrismaService } from '../../core/prisma.service.js';
import { SettingsStore } from '../../core/settings.store.js';

export const billQuery = listQuery.extend({ status: z.enum(['DRAFT', 'APPROVED', 'PARTIALLY_PAID', 'PAID', 'VOID', 'OPEN', 'OVERDUE']).optional(), vendorId: z.uuid().optional() });
export const expenseQuery = listQuery.extend({ status: z.enum(['SUBMITTED', 'APPROVED', 'REJECTED', 'REVERSED']).optional(), from: dateOnly.optional(), to: dateOnly.optional() });
const person = { select: { id: true, firstName: true, lastName: true } };

@Injectable()
export class PayablesService {
  constructor(private readonly db: PrismaService, private readonly posting: PostingService, private readonly activity: ActivityService, private readonly notify: NotifyService, private readonly settings: SettingsStore, private readonly access: AccessService) {}

  vendors(q: z.output<typeof listQuery>) {
    const where = q.q ? { name: like(q.q) } : {};
    return page(q, this.db.vendor.findMany({ where, ...paging(q), orderBy: { name: 'asc' } }), this.db.vendor.count({ where }));
  }
  async saveVendor(u: AuthUser, b: z.output<typeof vendorSchema>, id?: string) {
    const before = id ? await this.db.vendor.findUniqueOrThrow({ where: { id } }) : null;
    const v = id ? await this.db.vendor.update({ where: { id }, data: b }) : await this.db.vendor.create({ data: b });
    await this.activity.log(u, { module: 'payables', action: id ? 'vendor.update' : 'vendor.create', entityType: 'Vendor', entityId: v.id, summary: `${id ? 'Updated' : 'Added'} vendor ${v.name}`, changes: before ? diff(before, b) : undefined });
    return v;
  }

  bills(q: z.output<typeof billQuery>) {
    const open = { in: ['APPROVED', 'PARTIALLY_PAID'] as ('APPROVED' | 'PARTIALLY_PAID')[] };
    const where: Prisma.BillWhereInput = { vendorId: q.vendorId, ...(q.status === 'OPEN' ? { status: open } : q.status === 'OVERDUE' ? { status: open, dueDate: { lt: today() } } : { status: q.status }), ...(q.q ? { OR: [{ number: like(q.q) }, { vendorRef: like(q.q) }, { vendor: { name: like(q.q) } }] } : {}) };
    return page(q, this.db.bill.findMany({ where, include: { vendor: { select: { id: true, name: true } } }, ...paging(q), orderBy: orderBy(q, ['number', 'issueDate', 'dueDate', 'total', 'status', 'vendor.name'], { createdAt: 'desc' }) }), this.db.bill.count({ where }));
  }
  bill(id: string) { return this.db.bill.findUniqueOrThrow({ where: { id }, include: { vendor: true, items: { include: { account: { select: { code: true, name: true } } } }, payments: { orderBy: { date: 'asc' }, include: { bankAccount: { select: { bankName: true } } } } } }); }
  async createBill(u: AuthUser, b: z.output<typeof billSchema>) {
    if (b.dueDate < b.issueDate) throw invalid('The due date must be on or after the bill date.');
    if (b.vendorRef && (await this.db.bill.count({ where: { vendorId: b.vendorId, vendorRef: b.vendorRef, status: { not: 'VOID' } } }))) throw conflict(`Bill ${b.vendorRef} from this vendor is already entered.`, 'DUPLICATE');
    const items = b.items.map((i) => { const c = computeLine({ quantity: 1, unitPrice: i.amount as number, taxRate: i.taxRate }); return { accountId: i.accountId, description: i.description, taxRate: i.taxRate, amount: c.net.toFixed(2), taxAmount: c.tax.toFixed(2) }; });
    const subtotal = sum(items.map((i) => i.amount));
    const taxTotal = sum(items.map((i) => i.taxAmount));
    const bill = await this.db.$transaction(async (tx) => {
      const x = await tx.bill.create({ data: { number: await this.posting.nextNumber(tx, 'bill', 'BILL', day(b.issueDate)), vendorId: b.vendorId, vendorRef: b.vendorRef, issueDate: day(b.issueDate), dueDate: day(b.dueDate), subtotal: subtotal.toFixed(2), taxTotal: taxTotal.toFixed(2), total: subtotal.plus(taxTotal).toFixed(2), createdById: u.id, items: { create: items } }, include: { vendor: true } });
      await this.activity.log(u, { module: 'payables', action: 'bill.create', entityType: 'Bill', entityId: x.id, summary: `Entered bill ${x.number} from ${x.vendor.name}` }, tx);
      return x;
    });
    await this.notify.send(await this.notify.holders('payables.approve', u.id), { type: 'approval', title: `Bill to approve: ${bill.vendor.name}`, body: bill.number, link: `/accounting/payables?bill=${bill.id}` });
    return bill;
  }
  async approveBill(u: AuthUser, id: string) {
    const b = await this.bill(id);
    if (b.createdById === u.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Someone other than the person who entered this bill must approve it.' });
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.bill.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'APPROVED', approvedById: u.id } });
      if (!count) throw conflict('Only draft bills can be approved.');
      const e = await this.posting.post(tx, u.id, { date: b.issueDate, description: `${b.number} from ${b.vendor.name}`, reference: b.vendorRef ?? b.number, sourceType: 'Bill', sourceId: id, lines: [
        ...b.items.map((i) => ({ account: { id: i.accountId }, debit: i.amount, description: i.description })), { account: { code: ACC.INPUT_VAT }, debit: b.taxTotal, description: 'Input VAT' }, { account: { code: ACC.PAYABLE }, credit: b.total },
      ] });
      await tx.bill.update({ where: { id }, data: { journalEntryId: e.id } });
      await this.activity.log(u, { module: 'payables', action: 'bill.approve', entityType: 'Bill', entityId: id, summary: `Approved bill ${b.number}` }, tx);
    });
  }
  async voidBill(u: AuthUser, id: string, r: z.output<typeof reverseSchema>) {
    const b = await this.bill(id);
    if (b.payments.some((p) => !p.reversedAt) || b.status === 'VOID') throw conflict(b.status === 'VOID' ? 'This bill is already void.' : 'A bill with payments cannot be voided.');
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.bill.updateMany({ where: { id, status: b.status, amountPaid: 0 }, data: { status: 'VOID' } });
      if (!count) throw conflict('Someone else changed this bill. Reload and try again.');
      if (b.journalEntryId) await this.posting.reverse(tx, u.id, b.journalEntryId, day(r.date), r.reason);
      await this.activity.log(u, { module: 'payables', action: 'bill.void', entityType: 'Bill', entityId: id, summary: `Voided bill ${b.number}: ${r.reason}` }, tx);
    });
  }
  payBill(u: AuthUser, id: string, p: z.output<typeof billPaymentSchema>) {
    const settled = D(p.amount as number).plus(p.whtAmount as number);
    if (settled.lte(0)) throw invalid('Enter an amount.');
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Bill" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const b = await tx.bill.findUniqueOrThrow({ where: { id }, include: { vendor: true } });
      if (b.status !== 'APPROVED' && b.status !== 'PARTIALLY_PAID') throw conflict('Only approved bills can be paid.');
      const left = D(b.total).minus(D(b.amountPaid));
      if (settled.gt(left)) throw invalid(`That is more than the ${left.toFixed(2)} still owed.`);
      const bank = await tx.bankAccount.findUniqueOrThrow({ where: { id: p.bankAccountId } });
      const e = await this.posting.post(tx, u.id, { date: day(p.date), description: `Payment of ${b.number} to ${b.vendor.name}`, reference: p.reference, sourceType: 'BillPayment', sourceId: id, lines: [
        { account: { code: ACC.PAYABLE }, debit: settled }, { account: { id: bank.accountId }, credit: p.amount as number }, { account: { code: ACC.WHT_PAYABLE }, credit: p.whtAmount as number, description: 'Withholding tax deducted' },
      ] });
      await tx.billPayment.create({ data: { billId: id, bankAccountId: p.bankAccountId, date: day(p.date), amount: p.amount as number, whtAmount: p.whtAmount as number, reference: p.reference, journalEntryId: e.id, createdById: u.id } });
      await tx.bill.update({ where: { id }, data: { amountPaid: D(b.amountPaid).plus(settled).toFixed(2), status: settled.equals(left) ? 'PAID' : 'PARTIALLY_PAID' } });
      await this.activity.log(u, { module: 'payables', action: 'bill.pay', entityType: 'Bill', entityId: id, summary: `Paid ${settled.toFixed(2)} on ${b.number}` }, tx);
    });
  }

  /** People without payables access see only what they submitted. */
  expenses(u: AuthUser, q: z.output<typeof expenseQuery>) {
    const where: Prisma.ExpenseWhereInput = { ...(u.can('payables.read') || u.can('expenses.approve') ? {} : { createdById: u.id }), status: q.status, date: { gte: q.from ? day(q.from) : undefined, lte: q.to ? day(q.to) : undefined }, ...(q.q ? { OR: [{ number: like(q.q) }, { description: like(q.q) }] } : {}) };
    return page(q, this.db.expense.findMany({ where, include: { account: { select: { code: true, name: true } }, engagement: { select: { id: true, name: true } }, createdBy: person }, ...paging(q), orderBy: orderBy(q, ['number', 'date', 'amount', 'status'], { createdAt: 'desc' }) }), this.db.expense.count({ where }));
  }
  async submitExpense(u: AuthUser, b: z.output<typeof expenseSchema>) {
    if (b.engagementId) await this.access.engagement(u, b.engagementId);
    const a = await this.db.account.findUniqueOrThrow({ where: { id: b.accountId } });
    if (a.type !== 'EXPENSE') throw invalid('Choose an expense account.');
    const x = await this.db.$transaction(async (tx) => {
      const x = await tx.expense.create({ data: { ...b, amount: b.amount as number, date: day(b.date), number: await this.posting.nextNumber(tx, 'expense', 'EXP', day(b.date)), createdById: u.id } });
      await this.activity.log(u, { module: 'payables', action: 'expense.submit', entityType: 'Expense', entityId: x.id, summary: `Submitted expense ${x.number}` }, tx);
      return x;
    });
    await this.notify.send(await this.notify.holders('expenses.approve', u.id), { type: 'approval', title: `Expense to approve: ${x.number}`, body: x.description, link: '/accounting/expenses' });
    return x;
  }
  async decideExpense(u: AuthUser, id: string, d: z.output<typeof decisionSchema>) {
    const x = await this.db.expense.findUniqueOrThrow({ where: { id }, include: { bankAccount: true } });
    if (x.createdById === u.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot approve your own expense.' });
    const limit = (await this.settings.get('accounting')).expensePartnerThreshold as number;
    if (d.approve && D(x.amount).gt(limit)) u.demand('accounting.approve_statements', `Expenses above ${limit.toLocaleString('en-NG')} need a partner’s approval.`);
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.expense.updateMany({ where: { id, status: 'SUBMITTED' }, data: { status: d.approve ? 'APPROVED' : 'REJECTED', decidedById: u.id, decidedAt: new Date() } });
      if (!count) throw conflict('This expense was already decided.');
      if (d.approve) {
        const e = await this.posting.post(tx, u.id, { date: x.date, description: `${x.number}: ${x.description}`, reference: x.number, sourceType: 'Expense', sourceId: id, lines: [{ account: { id: x.accountId }, debit: x.amount }, { account: { id: x.bankAccount.accountId }, credit: x.amount }] });
        await tx.expense.update({ where: { id }, data: { journalEntryId: e.id } });
      }
      await this.activity.log(u, { module: 'payables', action: d.approve ? 'expense.approve' : 'expense.reject', entityType: 'Expense', entityId: id, summary: `${d.approve ? 'Approved' : 'Rejected'} expense ${x.number}` }, tx);
    });
    await this.notify.send([x.createdById], { type: 'approval', title: `${x.number} was ${d.approve ? 'approved' : 'rejected'}`, body: d.note ?? '', link: '/accounting/expenses' });
  }
}
