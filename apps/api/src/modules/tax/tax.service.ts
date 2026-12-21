import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { assessmentSchema, computationSchema, decisionSchema, filingSchema, generateCalendarSchema, obligationSchema, ruleSetSchema, taxPaymentSchema, taxRecordSchema, taxRecordUpdateSchema } from '@ap/shared';
import { computeTax, D, dateOnly, dueDateFor, E, listQuery, taxInputSchemas, type TaxResult } from '@ap/shared';
import { z } from 'zod';
import type { Prisma, TaxRecord } from '../../generated/prisma/client.js';
import type { TaxType } from '../../generated/prisma/enums.js';
import { AccessService } from '../../core/access.service.js';
import { ActivityService, diff } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { conflict, day, dayOrNull, invalid, like, orderBy, page, paging, today } from '../../core/http.js';
import { NotifyService } from '../../core/notify.service.js';
import { money, Pdf, pdfFile } from '../../core/output.js';
import { PrismaService } from '../../core/prisma.service.js';
import { SettingsStore } from '../../core/settings.store.js';

export const taxQuery = listQuery.extend({ taxType: z.enum(E.taxType).optional(), status: z.enum([...E.taxStatus, 'OPEN', 'OVERDUE']).optional(), clientId: z.uuid().optional(), from: dateOnly.optional(), to: dateOnly.optional() });
const person = { select: { id: true, firstName: true, lastName: true } };
export const TAX_NAMES: Record<TaxType, string> = { CIT: 'Companies income tax', PIT: 'Personal income tax', VAT: 'VAT', WHT: 'Withholding tax', PAYE: 'PAYE' };

export type Compliance = 'ON_TRACK' | 'DUE_SOON' | 'OVERDUE' | 'PAYMENT_DUE' | 'COMPLIANT';
export function compliance(r: Pick<TaxRecord, 'status' | 'dueDate' | 'taxDue' | 'amountPaid'>, now = today()): Compliance {
  if (r.status === 'FILED') return D(r.amountPaid).gte(D(r.taxDue)) ? 'COMPLIANT' : 'PAYMENT_DUE';
  const days = (r.dueDate.getTime() - now.getTime()) / 86_400_000;
  return days < 0 ? 'OVERDUE' : days <= 14 ? 'DUE_SOON' : 'ON_TRACK';
}

@Injectable()
export class TaxService {
  constructor(private readonly db: PrismaService, private readonly access: AccessService, private readonly activity: ActivityService, private readonly notify: NotifyService, private readonly settings: SettingsStore) {}

  async list(u: AuthUser, q: z.output<typeof taxQuery>) {
    const where: Prisma.TaxRecordWhereInput = { AND: [{ client: this.access.clients(u) }, {
      taxType: q.taxType, clientId: q.clientId, dueDate: { gte: q.from ? day(q.from) : undefined, lte: q.to ? day(q.to) : undefined },
      ...(q.status === 'OPEN' ? { status: { not: 'FILED' } } : q.status === 'OVERDUE' ? { status: { not: 'FILED' }, dueDate: { lt: today() } } : { status: q.status }), ...(q.q ? { OR: [{ client: { name: like(q.q) } }, { period: like(q.q) }, { filingRef: like(q.q) }] } : {}),
    }] };
    const r = await page(q, this.db.taxRecord.findMany({ where, include: { client: { select: { id: true, name: true, type: true } }, preparer: person }, ...paging(q), orderBy: orderBy(q, ['dueDate', 'taxType', 'status', 'taxDue', 'client.name'], { dueDate: 'asc' }) }), this.db.taxRecord.count({ where }));
    return { ...r, data: r.data.map((x) => ({ ...x, compliance: compliance(x) })) };
  }
  private async find(u: AuthUser, id: string) {
    const r = await this.db.taxRecord.findFirst({ where: { AND: [{ id }, { client: this.access.clients(u) }] }, include: { client: { select: { id: true, name: true, type: true, tin: true } }, engagement: { select: { id: true, name: true } }, preparer: person, payments: { orderBy: { date: 'desc' } }, assessments: { orderBy: { receivedDate: 'desc' } }, computations: { orderBy: { createdAt: 'desc' }, include: { ruleSet: { select: { id: true, name: true, version: true, verifiedAt: true } } } } } });
    if (!r) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Tax record not found.' });
    return r;
  }
  async get(u: AuthUser, id: string) {
    const r = await this.find(u, id);
    const ids = [...new Set(r.computations.flatMap((c) => [c.preparedById, c.reviewedById]).filter((x): x is string => !!x))];
    const people = await this.db.user.findMany({ where: { id: { in: ids } }, select: person.select });
    const name = (x: string | null) => { const p = people.find((y) => y.id === x); return p ? `${p.firstName} ${p.lastName}` : null; };
    const history = await this.db.activityLog.findMany({ where: { entityType: 'TaxRecord', entityId: id }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, summary: true, createdAt: true, user: person } });
    return { ...r, compliance: compliance(r), history, computations: r.computations.map((c) => ({ ...c, preparedBy: name(c.preparedById), reviewedBy: name(c.reviewedById) })) };
  }
  async create(u: AuthUser, b: z.output<typeof taxRecordSchema>) {
    await this.access.client(u, b.clientId);
    const obligation = b.dueDate ? null : await this.db.taxObligation.findFirst({ where: { taxType: b.taxType, isActive: true } });
    if (!b.dueDate && !obligation) throw invalid('Enter a due date: no filing calendar rule covers this tax.');
    const dueDate = b.dueDate ? day(b.dueDate) : dueDateFor(day(b.periodEnd), obligation!.dueMonths, obligation!.dueDay);
    const r = await this.db.taxRecord.create({ data: { ...b, dueDate, periodStart: day(b.periodStart), periodEnd: day(b.periodEnd), preparerId: b.preparerId ?? u.id } });
    await this.activity.log(u, { module: 'tax', action: 'tax.create', entityType: 'TaxRecord', entityId: r.id, clientId: r.clientId, summary: `Opened ${TAX_NAMES[r.taxType]} ${r.period}` });
    return r;
  }
  async update(u: AuthUser, id: string, b: z.output<typeof taxRecordUpdateSchema>) {
    const before = await this.find(u, id);
    const data = { ...b, dueDate: b.dueDate ? day(b.dueDate) : undefined };
    const r = await this.db.taxRecord.update({ where: { id }, data });
    await this.activity.log(u, { module: 'tax', action: 'tax.update', entityType: 'TaxRecord', entityId: id, clientId: r.clientId, summary: `Updated ${TAX_NAMES[r.taxType]} ${r.period}`, changes: diff(before, data) });
    return r;
  }
  /** Creates a year of returns for a client. Existing periods are left alone. */
  async generate(u: AuthUser, b: z.output<typeof generateCalendarSchema>) {
    const c = await this.access.client(u, b.clientId);
    const rules = await this.db.taxObligation.findMany({ where: { id: { in: b.obligationIds }, isActive: true } });
    const rows = rules.flatMap((o) => {
      const span = { MONTHLY: 1, QUARTERLY: 3, ANNUALLY: 12 }[o.frequency];
      // Annual company returns follow the client's own year end.
      const shift = o.frequency === 'ANNUALLY' && o.taxType === 'CIT' ? (c.yearEndMonth ?? 12) - 12 : 0;
      return Array.from({ length: 12 / span }, (_, i) => {
        const start = new Date(Date.UTC(b.year, i * span + shift, 1));
        const end = new Date(Date.UTC(b.year, (i + 1) * span + shift, 0));
        const period = span === 1 ? start.toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : span === 3 ? `Q${i + 1} ${b.year}` : `FY ${b.year}`;
        return { clientId: b.clientId, taxType: o.taxType, period, periodStart: start, periodEnd: end, dueDate: dueDateFor(end, o.dueMonths, o.dueDay), preparerId: u.id };
      });
    });
    const { count } = await this.db.taxRecord.createMany({ data: rows, skipDuplicates: true });
    await this.activity.log(u, { module: 'tax', action: 'tax.generate', entityType: 'Client', entityId: b.clientId, clientId: b.clientId, summary: `Created ${count} returns for ${b.year}` });
    return { created: count, skipped: rows.length - count };
  }

  private async ruleFor(type: TaxType, periodEnd: Date) {
    const r = await this.db.taxRuleSet.findFirst({ where: { taxType: type, status: 'ACTIVE', effectiveFrom: { lte: periodEnd }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: periodEnd } }] }, orderBy: { version: 'desc' } });
    if (!r) throw conflict(`No active ${TAX_NAMES[type]} rules cover this period. Add them under Tax rules.`);
    return r;
  }
  async rulePreview(u: AuthUser, id: string) { const r = await this.find(u, id); return this.ruleFor(r.taxType, r.periodEnd); }

  async compute(u: AuthUser, id: string, b: z.output<typeof computationSchema>) {
    const r = await this.find(u, id);
    if (r.status === 'FILED') throw conflict('This return was filed. Record an assessment or open an amended return instead.');
    const rule = await this.ruleFor(r.taxType, r.periodEnd);
    const parsed = taxInputSchemas[r.taxType].safeParse(b.inputs);
    if (!parsed.success) throw invalid(`${parsed.error.issues[0]!.path.join('.')}: ${parsed.error.issues[0]!.message}`);
    let result: TaxResult;
    try { result = computeTax(r.taxType, rule.config, parsed.data); } catch (e) { throw invalid(e instanceof Error ? e.message : 'The figures could not be computed.'); }
    const c = await this.db.$transaction(async (tx) => {
      const c = await tx.taxComputation.create({ data: { taxRecordId: id, ruleSetId: rule.id, inputs: parsed.data as Prisma.InputJsonValue, result: result as unknown as Prisma.InputJsonValue, taxDue: result.taxDue, preparedById: u.id } });
      await tx.taxRecord.update({ where: { id }, data: { status: 'IN_REVIEW' } });
      await this.activity.log(u, { module: 'tax', action: 'tax.compute', entityType: 'TaxRecord', entityId: id, clientId: r.clientId, summary: `Computed ${TAX_NAMES[r.taxType]} ${r.period}: ${result.taxDue}` }, tx);
      return c;
    });
    const reviewers = await this.notify.holders('tax.review', u.id);
    await this.notify.send(reviewers, { type: 'approval', title: `Tax computation to review: ${r.client.name}`, body: `${TAX_NAMES[r.taxType]} ${r.period}`, link: `/tax/${id}` });
    return c;
  }
  async review(u: AuthUser, id: string, computationId: string, d: z.output<typeof decisionSchema>) {
    const r = await this.find(u, id);
    const c = r.computations.find((x) => x.id === computationId);
    if (!c) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Computation not found.' });
    if (c.id !== r.computations[0]!.id) throw conflict('A newer computation exists. Review that one.');
    if (c.preparedById === u.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Someone other than the preparer must review this computation.' });
    if (d.approve && !c.ruleSet.verifiedAt) throw conflict('The tax rules used here have not been verified. A tax lead must confirm them under Tax rules first.');
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.taxComputation.updateMany({ where: { id: c.id, status: 'DRAFT' }, data: { status: d.approve ? 'REVIEWED' : 'REJECTED', reviewedById: u.id, reviewedAt: new Date(), reviewNote: d.note } });
      if (!count) throw conflict('This computation was already reviewed.');
      await tx.taxRecord.update({ where: { id }, data: d.approve ? { status: 'APPROVED', taxDue: c.taxDue } : { status: 'IN_PROGRESS' } });
      await this.activity.log(u, { module: 'tax', action: d.approve ? 'tax.approve' : 'tax.return', entityType: 'TaxRecord', entityId: id, clientId: r.clientId, summary: `${d.approve ? 'Approved' : 'Returned'} the computation for ${TAX_NAMES[r.taxType]} ${r.period}` }, tx);
    });
    await this.notify.send([c.preparedById], { type: 'approval', title: `Computation ${d.approve ? 'approved' : 'returned'}: ${r.client.name}`, body: d.note ?? `${TAX_NAMES[r.taxType]} ${r.period}`, link: `/tax/${id}` });
  }
  async file(u: AuthUser, id: string, b: z.output<typeof filingSchema>) {
    const r = await this.find(u, id);
    if (r.status !== 'APPROVED') throw conflict('Only a return with an approved computation can be filed.');
    await this.db.taxRecord.update({ where: { id }, data: { status: 'FILED', filedAt: day(b.filedAt), filingRef: b.filingRef } });
    await this.activity.log(u, { module: 'tax', action: 'tax.file', entityType: 'TaxRecord', entityId: id, clientId: r.clientId, summary: `Filed ${TAX_NAMES[r.taxType]} ${r.period}, reference ${b.filingRef}` });
  }
  async pay(u: AuthUser, id: string, b: z.output<typeof taxPaymentSchema>) {
    const r = await this.find(u, id);
    return this.db.$transaction(async (tx) => {
      const p = await tx.taxPayment.create({ data: { taxRecordId: id, date: day(b.date), amount: b.amount as number, reference: b.reference, createdById: u.id } });
      await tx.taxRecord.update({ where: { id }, data: { amountPaid: { increment: b.amount as number } } });
      await this.activity.log(u, { module: 'tax', action: 'tax.payment', entityType: 'TaxRecord', entityId: id, clientId: r.clientId, summary: `Recorded tax payment of ${money(b.amount)}, reference ${b.reference}` }, tx);
      return p;
    });
  }
  async assess(u: AuthUser, id: string, b: z.output<typeof assessmentSchema>, assessmentId?: string) {
    const r = await this.find(u, id);
    const data = { ...b, amount: b.amount as number, receivedDate: day(b.receivedDate), objectionDeadline: dayOrNull(b.objectionDeadline) };
    const a = assessmentId ? await this.db.taxAssessment.update({ where: { id: assessmentId, taxRecordId: id }, data }) : await this.db.taxAssessment.create({ data: { ...data, taxRecordId: id } });
    await this.activity.log(u, { module: 'tax', action: 'tax.assessment', entityType: 'TaxRecord', entityId: id, clientId: r.clientId, summary: `Assessment ${b.reference}: ${b.status.toLowerCase()}` });
    return a;
  }
  async worksheet(u: AuthUser, id: string, computationId: string) {
    const r = await this.get(u, id);
    const c = r.computations.find((x) => x.id === computationId);
    if (!c) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Computation not found.' });
    const s = await this.settings.all();
    const res = c.result as unknown as TaxResult;
    const pdf = new Pdf(s, 'TAX COMPUTATION');
    pdf.pairs([['Client', r.client.name], ['TIN', r.client.tin ?? '-'], ['Tax', TAX_NAMES[r.taxType]], ['Period', r.period], ['Rules used', `${c.ruleSet.name}, version ${c.ruleSet.version}`], ['Prepared by', c.preparedBy ?? '-'], ['Status', c.status === 'REVIEWED' ? `Reviewed by ${c.reviewedBy}` : 'NOT REVIEWED - working draft only']]);
    pdf.doc.moveDown(0.8);
    pdf.table([{ key: 'label', label: 'Item', width: 3 }, { key: 'amount', label: `Amount (${s.currency.code})`, money: true }], res.lines.map((l) => ({ ...l })));
    res.notes.forEach((n) => pdf.text(n));
    pdf.text('This worksheet applies the rule set named above to figures supplied by the preparer. It is an internal working paper, not an assessment by a tax authority.', true);
    return pdfFile(await pdf.end(s.firm.name), `Tax computation ${r.client.name} ${r.period}`);
  }

  // ── rules and calendar ──
  rules() { return this.db.taxRuleSet.findMany({ orderBy: [{ taxType: 'asc' }, { version: 'desc' }], include: { _count: { select: { computations: true } } } }); }
  async createRule(u: AuthUser, b: z.output<typeof ruleSetSchema>) {
    const last = await this.db.taxRuleSet.aggregate({ where: { taxType: b.taxType }, _max: { version: true } });
    const r = await this.db.taxRuleSet.create({ data: { taxType: b.taxType, name: b.name, source: b.source, effectiveFrom: day(b.effectiveFrom), config: b.config as Prisma.InputJsonValue, version: (last._max.version ?? 0) + 1 } });
    await this.activity.log(u, { module: 'tax', action: 'rule.create', entityType: 'TaxRuleSet', entityId: r.id, summary: `Drafted ${TAX_NAMES[r.taxType]} rules, version ${r.version}` });
    return r;
  }
  /** Activating a version ends the previous one the day before. Neither can be edited afterwards. */
  async activateRule(u: AuthUser, id: string) {
    return this.db.$transaction(async (tx) => {
      const r = await tx.taxRuleSet.findUniqueOrThrow({ where: { id } });
      if (r.status !== 'DRAFT') throw conflict('Only a draft version can be activated.');
      const prev = await tx.taxRuleSet.findFirst({ where: { taxType: r.taxType, status: 'ACTIVE', effectiveTo: null } });
      if (prev && prev.effectiveFrom >= r.effectiveFrom) throw invalid(`This version must start after version ${prev.version} did.`);
      if (prev) await tx.taxRuleSet.update({ where: { id: prev.id }, data: { effectiveTo: new Date(r.effectiveFrom.getTime() - 86_400_000) } });
      await tx.taxRuleSet.update({ where: { id }, data: { status: 'ACTIVE' } });
      await this.activity.log(u, { module: 'tax', action: 'rule.activate', entityType: 'TaxRuleSet', entityId: id, summary: `Activated ${TAX_NAMES[r.taxType]} rules, version ${r.version}` }, tx);
    });
  }
  async verifyRule(u: AuthUser, id: string) {
    const r = await this.db.taxRuleSet.update({ where: { id }, data: { verifiedAt: new Date(), verifiedById: u.id } });
    await this.activity.log(u, { module: 'tax', action: 'rule.verify', entityType: 'TaxRuleSet', entityId: id, summary: `Verified ${TAX_NAMES[r.taxType]} rules, version ${r.version}` });
  }
  obligations() { return this.db.taxObligation.findMany({ orderBy: { name: 'asc' } }); }
  async saveObligation(u: AuthUser, b: z.output<typeof obligationSchema>, id?: string) {
    const o = id ? await this.db.taxObligation.update({ where: { id }, data: b }) : await this.db.taxObligation.create({ data: b });
    await this.activity.log(u, { module: 'tax', action: 'obligation.save', entityType: 'TaxObligation', entityId: o.id, summary: `Saved filing rule “${o.name}”` });
    return o;
  }
}
