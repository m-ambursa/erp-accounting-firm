import { Controller, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { D, dateOnly, E, listQuery, paymentSchema, reverseSchema } from '@ap/shared';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { AccessService } from '../../core/access.service.js';
import { ActivityService } from '../../core/activity.service.js';
import { AuthUser, Me, Require } from '../../core/auth.js';
import { conflict, day, invalid, iso, like, orderBy, page, paging, ZBody, ZQuery } from '../../core/http.js';
import { ACC } from '../../core/ledger-accounts.js';
import { money, Pdf, pdfFile } from '../../core/output.js';
import { PostingService } from '../../core/posting.service.js';
import { PrismaService } from '../../core/prisma.service.js';
import { SettingsStore } from '../../core/settings.store.js';
import { settle } from '../invoices/invoices.service.js';

const paymentQuery = listQuery.extend({ clientId: z.uuid().optional(), method: z.enum(E.paymentMethod).optional(), from: dateOnly.optional(), to: dateOnly.optional() });

@Injectable()
export class PaymentsService {
  constructor(private readonly db: PrismaService, private readonly access: AccessService, private readonly posting: PostingService, private readonly activity: ActivityService, private readonly settings: SettingsStore) {}

  list(u: AuthUser, q: z.output<typeof paymentQuery>) {
    const where: Prisma.PaymentWhereInput = { AND: [{ client: this.access.clients(u) }, { clientId: q.clientId, method: q.method, date: { gte: q.from ? day(q.from) : undefined, lte: q.to ? day(q.to) : undefined }, ...(q.q ? { OR: [{ number: like(q.q) }, { reference: like(q.q) }, { client: { name: like(q.q) } }, { invoice: { number: like(q.q) } }] } : {}) }] };
    return page(q, this.db.payment.findMany({ where, include: { client: { select: { id: true, name: true } }, invoice: { select: { id: true, number: true } }, bankAccount: { select: { bankName: true } } }, ...paging(q), orderBy: orderBy(q, ['number', 'date', 'amount', 'method', 'client.name'], { createdAt: 'desc' }) }), this.db.payment.count({ where }));
  }
  private async find(u: AuthUser, id: string) {
    const p = await this.db.payment.findFirst({ where: { AND: [{ id }, { client: this.access.clients(u) }] }, include: { client: true, invoice: true, bankAccount: true } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Payment not found.' });
    return p;
  }
  /** Tax the client withheld settles the invoice but reaches us as a tax credit, not cash. */
  async record(u: AuthUser, b: z.output<typeof paymentSchema>) {
    const settled = D(b.amount as number).plus(b.whtAmount as number);
    if (settled.lte(0)) throw invalid('Enter the amount received.');
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${b.invoiceId}::uuid FOR UPDATE`;
      const i = await tx.invoice.findFirst({ where: { AND: [{ id: b.invoiceId }, { client: this.access.clients(u) }] }, include: { client: true } });
      if (!i) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Invoice not found.' });
      if (i.status !== 'ISSUED' && i.status !== 'PARTIALLY_PAID') throw conflict('Payments can only be recorded on issued invoices with a balance.');
      if (settled.gt(D(i.balance))) throw invalid(`That is more than the ${D(i.balance).toFixed(2)} outstanding.`);
      if (day(b.date) < i.issueDate) throw invalid('A payment cannot be dated before its invoice.');
      const bank = await tx.bankAccount.findUniqueOrThrow({ where: { id: b.bankAccountId } });
      const number = await this.posting.nextNumber(tx, 'receipt', 'RCT', day(b.date));
      const e = await this.posting.post(tx, u.id, { date: day(b.date), description: `${number} from ${i.client.name} for ${i.number}`, reference: b.reference ?? number, sourceType: 'Payment', sourceId: i.id, lines: [
        { account: { id: bank.accountId }, debit: b.amount as number }, { account: { code: ACC.WHT_CREDIT }, debit: b.whtAmount as number, description: 'Withholding tax deducted by client' }, { account: { code: ACC.RECEIVABLE }, credit: settled },
      ] });
      const p = await tx.payment.create({ data: { number, clientId: i.clientId, invoiceId: i.id, bankAccountId: b.bankAccountId, date: day(b.date), amount: b.amount as number, whtAmount: b.whtAmount as number, method: b.method, reference: b.reference, journalEntryId: e.id, createdById: u.id } });
      await tx.invoice.update({ where: { id: i.id }, data: settle(i, D(i.amountPaid).plus(settled), i.amountCredited) });
      await this.activity.log(u, { module: 'payments', action: 'payment.record', entityType: 'Payment', entityId: p.id, clientId: i.clientId, summary: `Recorded ${settled.toFixed(2)} on ${i.number} (${number})` }, tx);
      return p;
    });
  }
  async reverse(u: AuthUser, id: string, b: z.output<typeof reverseSchema>) {
    const p = await this.find(u, id);
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${p.invoiceId}::uuid FOR UPDATE`;
      const { count } = await tx.payment.updateMany({ where: { id, reversedAt: null }, data: { reversedAt: new Date() } });
      if (!count) throw conflict('This payment was already reversed.');
      const i = await tx.invoice.findUniqueOrThrow({ where: { id: p.invoiceId } });
      await this.posting.reverse(tx, u.id, p.journalEntryId, day(b.date), b.reason);
      await tx.invoice.update({ where: { id: i.id }, data: settle(i, D(i.amountPaid).minus(D(p.amount)).minus(D(p.whtAmount)), i.amountCredited) });
      await this.activity.log(u, { module: 'payments', action: 'payment.reverse', entityType: 'Payment', entityId: id, clientId: p.clientId, summary: `Reversed ${p.number}: ${b.reason}` }, tx);
    });
  }
  async receipt(u: AuthUser, id: string) {
    const [p, s] = await Promise.all([this.find(u, id), this.settings.all()]);
    const cur = s.currency.code;
    const pdf = new Pdf(s, p.reversedAt ? 'REVERSED RECEIPT' : 'RECEIPT');
    pdf.pairs([['Receipt number', p.number], ['Date', iso(p.date)], ['Received from', p.client.name], ['For invoice', p.invoice.number], ['Method', p.method.replace('_', ' ').toLowerCase()], ['Reference', p.reference ?? '-'], ['Amount received', `${cur} ${money(p.amount)}`], ...(D(p.whtAmount).gt(0) ? [['Withholding tax credited', `${cur} ${money(p.whtAmount)}`] as [string, string]] : []), ['Invoice balance now', `${cur} ${money(p.invoice.balance)}`]]);
    return pdfFile(await pdf.end(s.firm.legalName), p.number);
  }
}
const Id = () => Param('id', ParseUUIDPipe);
@ApiTags('Payments') @ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
  constructor(private readonly s: PaymentsService) {}
  @Get() @Require('invoices.read') list(@Me() u: AuthUser, @ZQuery(paymentQuery) q: z.output<typeof paymentQuery>) { return this.s.list(u, q); }
  @Post() @Require('payments.record') record(@Me() u: AuthUser, @ZBody(paymentSchema) b: z.output<typeof paymentSchema>) { return this.s.record(u, b); }
  @Post(':id/reverse') @HttpCode(200) @Require('payments.record') reverse(@Me() u: AuthUser, @Id() id: string, @ZBody(reverseSchema) b: z.output<typeof reverseSchema>) { return this.s.reverse(u, id, b); }
  @Get(':id/receipt') @Require('invoices.read') receipt(@Me() u: AuthUser, @Id() id: string) { return this.s.receipt(u, id); }
}
@Module({ controllers: [PaymentsController], providers: [PaymentsService] })
export class PaymentsModule {}
