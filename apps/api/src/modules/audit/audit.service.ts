import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { actionSchema, actionStatusSchema, auditCompleteSchema, auditSchema, auditUpdateSchema, checklistSchema, checklistUpdateSchema, decisionSchema, findingResponseSchema, findingSchema, riskSchema, workingPaperSchema } from '@ap/shared';
import { E, listQuery } from '@ap/shared';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { AccessService } from '../../core/access.service.js';
import { ActivityService, diff } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { conflict, day, invalid, iso, like, page, paging } from '../../core/http.js';
import { NotifyService } from '../../core/notify.service.js';
import { money, Pdf, pdfFile } from '../../core/output.js';
import { PrismaService } from '../../core/prisma.service.js';
import { SettingsStore } from '../../core/settings.store.js';

export const auditQuery = listQuery.extend({ stage: z.enum(E.auditStage).optional() });
const person = { select: { id: true, firstName: true, lastName: true } };

export const DEFAULT_CHECKLIST: [string, string][] = [
  ['Acceptance', 'Confirm independence of every team member'], ['Acceptance', 'Obtain the signed engagement letter'],
  ['Planning', 'Document understanding of the entity and its environment'], ['Planning', 'Set overall and performance materiality'], ['Planning', 'Identify and assess risks of material misstatement'], ['Planning', 'Hold the team planning discussion, including fraud risks'],
  ['Fieldwork', 'Obtain bank confirmations'], ['Fieldwork', 'Test revenue recognition and cut-off'], ['Fieldwork', 'Test journal entries and other adjustments'], ['Fieldwork', 'Verify existence of significant assets'],
  ['Completion', 'Review events after the reporting date'], ['Completion', 'Evaluate going concern'], ['Completion', 'Obtain the signed management representation letter'], ['Completion', 'Clear all review points'],
];

@Injectable()
export class AuditService {
  constructor(private readonly db: PrismaService, private readonly access: AccessService, private readonly activity: ActivityService, private readonly notify: NotifyService, private readonly settings: SettingsStore) {}

  async list(u: AuthUser, q: z.output<typeof auditQuery>) {
    const where: Prisma.AuditEngagementWhereInput = { AND: [{ engagement: this.access.engagements(u) }, { stage: q.stage, ...(q.q ? { engagement: { OR: [{ name: like(q.q) }, { client: { name: like(q.q) } }] } } : {}) }] };
    const r = await page(q, this.db.auditEngagement.findMany({ where, include: { engagement: { select: { id: true, code: true, name: true, endDate: true, client: { select: { id: true, name: true } } } }, checklist: { select: { status: true } }, workingPapers: { select: { status: true } }, _count: { select: { findings: { where: { status: { not: 'RESOLVED' } } } } } }, ...paging(q), orderBy: { createdAt: 'desc' } }), this.db.auditEngagement.count({ where }));
    return { ...r, data: r.data.map(({ checklist, workingPapers, _count, ...a }) => ({ ...a, openFindings: _count.findings, checklistDone: checklist.filter((c) => c.status !== 'PENDING').length, checklistTotal: checklist.length, papersApproved: workingPapers.filter((p) => p.status === 'APPROVED').length, papersTotal: workingPapers.length })) };
  }
  private async find(u: AuthUser, id: string, write = false) {
    const a = await this.db.auditEngagement.findFirst({ where: { AND: [{ id }, { engagement: this.access.engagements(u) }] }, include: { engagement: { select: { id: true, code: true, name: true, clientId: true, partnerId: true, client: { select: { id: true, name: true, address: true } } } } } });
    if (!a) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Audit not found.' });
    if (write && a.stage === 'COMPLETED') throw conflict('This audit is complete and can no longer be changed.');
    return a;
  }
  async get(u: AuthUser, id: string) {
    const a = await this.find(u, id);
    const [checklist, risks, workingPapers, findings] = await Promise.all([
      this.db.auditChecklistItem.findMany({ where: { auditId: id }, orderBy: { sortOrder: 'asc' } }), this.db.auditRisk.findMany({ where: { auditId: id }, orderBy: { area: 'asc' } }),
      this.db.workingPaper.findMany({ where: { auditId: id }, include: { preparer: person, reviewer: person, evidence: { where: this.access.documents(u), select: { id: true, name: true } } }, orderBy: { reference: 'asc' } }),
      this.db.auditFinding.findMany({ where: { auditId: id }, include: { actions: { orderBy: { dueDate: 'asc' } } }, orderBy: { createdAt: 'asc' } }),
    ]);
    return { ...a, checklist, risks, workingPapers, findings };
  }
  private log(u: AuthUser, a: { id: string; engagement: { clientId: string } }, action: string, summary: string, changes?: unknown) { return this.activity.log(u, { module: 'audit', action, entityType: 'AuditEngagement', entityId: a.id, clientId: a.engagement.clientId, summary, changes }); }

  async create(u: AuthUser, b: z.output<typeof auditSchema>) {
    const e = await this.access.engagement(u, b.engagementId);
    if (e.serviceType !== 'AUDIT') throw invalid('Choose an engagement whose service is audit.');
    const a = await this.db.auditEngagement.create({ data: { engagementId: b.engagementId, framework: b.framework, periodEnd: day(b.periodEnd), checklist: { create: DEFAULT_CHECKLIST.map(([section, procedure], i) => ({ section, procedure, sortOrder: i })) } }, include: { engagement: { select: { clientId: true } } } });
    await this.log(u, a, 'audit.create', `Opened the audit file for ${e.name}`);
    return a;
  }
  async update(u: AuthUser, id: string, b: z.output<typeof auditUpdateSchema>) {
    const a = await this.find(u, id, true);
    const m = (b.materiality ?? Number(a.materiality)) as number, pm = (b.performanceMateriality ?? Number(a.performanceMateriality)) as number;
    if (pm > m) throw invalid('Performance materiality cannot be higher than overall materiality.');
    const r = await this.db.auditEngagement.update({ where: { id }, data: b as Prisma.AuditEngagementUpdateInput });
    await this.log(u, a, 'audit.update', `Updated the audit plan for ${a.engagement.name}`, diff(a, b));
    return r;
  }
  async addChecklist(u: AuthUser, id: string, b: z.output<typeof checklistSchema>) {
    await this.find(u, id, true);
    return this.db.auditChecklistItem.create({ data: { ...b, auditId: id, sortOrder: await this.db.auditChecklistItem.count({ where: { auditId: id } }) } });
  }
  async setChecklist(u: AuthUser, id: string, itemId: string, b: z.output<typeof checklistUpdateSchema>) {
    const a = await this.find(u, id, true);
    if (b.status === 'NOT_APPLICABLE' && !b.note) throw invalid('Say why this procedure does not apply.');
    const done = b.status !== 'PENDING';
    const i = await this.db.auditChecklistItem.update({ where: { id: itemId, auditId: id }, data: { ...b, completedById: done ? u.id : null, completedAt: done ? new Date() : null } });
    await this.log(u, a, 'audit.checklist', `${b.status === 'DONE' ? 'Completed' : b.status === 'PENDING' ? 'Reopened' : 'Marked not applicable'}: ${i.procedure}`);
    return i;
  }
  async saveRisk(u: AuthUser, id: string, b: z.output<typeof riskSchema>, riskId?: string) {
    const a = await this.find(u, id, true);
    const r = riskId ? await this.db.auditRisk.update({ where: { id: riskId, auditId: id }, data: b }) : await this.db.auditRisk.create({ data: { ...b, auditId: id } });
    await this.log(u, a, 'audit.risk', `${riskId ? 'Updated' : 'Added'} risk: ${b.area}`);
    return r;
  }
  async removeRisk(u: AuthUser, id: string, riskId: string) { const a = await this.find(u, id, true); const r = await this.db.auditRisk.delete({ where: { id: riskId, auditId: id } }); await this.log(u, a, 'audit.risk_delete', `Removed risk: ${r.area}`); }

  async savePaper(u: AuthUser, id: string, b: z.output<typeof workingPaperSchema>, paperId?: string) {
    const a = await this.find(u, id, true);
    if (paperId) {
      const { count } = await this.db.workingPaper.updateMany({ where: { id: paperId, auditId: id, status: { in: ['DRAFT', 'RETURNED'] } }, data: { ...b, preparerId: u.id } });
      if (!count) throw conflict('A paper in review or approved cannot be edited. Ask the reviewer to return it.');
      await this.log(u, a, 'paper.update', `Edited working paper ${b.reference}`);
      return this.db.workingPaper.findUniqueOrThrow({ where: { id: paperId } });
    }
    const p = await this.db.workingPaper.create({ data: { ...b, auditId: id, preparerId: u.id } });
    await this.log(u, a, 'paper.create', `Added working paper ${b.reference} ${b.title}`);
    return p;
  }
  async submitPaper(u: AuthUser, id: string, paperId: string) {
    const a = await this.find(u, id, true);
    const p = await this.db.workingPaper.findUniqueOrThrow({ where: { id: paperId, auditId: id } });
    if (!p.workDone || !p.conclusion) throw invalid('Record the work done and a conclusion before sending this for review.');
    const { count } = await this.db.workingPaper.updateMany({ where: { id: paperId, status: { in: ['DRAFT', 'RETURNED'] } }, data: { status: 'IN_REVIEW' } });
    if (!count) throw conflict('This paper is already in review or approved.');
    await this.log(u, a, 'paper.submit', `Sent ${p.reference} for review`);
    const members = await this.db.engagementMember.findMany({ where: { engagementId: a.engagementId }, select: { userId: true } });
    const reviewers = new Set(await this.notify.holders('audit.review', u.id));
    await this.notify.send([a.engagement.partnerId, ...members.map((m) => m.userId)].filter((x) => reviewers.has(x)), { type: 'approval', title: `Working paper to review: ${p.reference}`, body: `${p.title}, ${a.engagement.client.name}`, link: `/audit/${id}?tab=papers` });
  }
  async reviewPaper(u: AuthUser, id: string, paperId: string, d: z.output<typeof decisionSchema>) {
    const a = await this.find(u, id, true);
    const p = await this.db.workingPaper.findUniqueOrThrow({ where: { id: paperId, auditId: id } });
    if (p.preparerId === u.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Someone other than the preparer must review this paper.' });
    if (!d.approve && !d.note) throw invalid('Say what needs to change.');
    const { count } = await this.db.workingPaper.updateMany({ where: { id: paperId, status: 'IN_REVIEW' }, data: { status: d.approve ? 'APPROVED' : 'RETURNED', reviewerId: u.id, reviewedAt: new Date(), reviewNote: d.note } });
    if (!count) throw conflict('This paper is not waiting for review.');
    await this.log(u, a, d.approve ? 'paper.approve' : 'paper.return', `${d.approve ? 'Approved' : 'Returned'} working paper ${p.reference}`);
    await this.notify.send([p.preparerId], { type: 'approval', title: `${p.reference} was ${d.approve ? 'approved' : 'returned'}`, body: d.note ?? '', link: `/audit/${id}?tab=papers` });
  }

  async addFinding(u: AuthUser, id: string, b: z.output<typeof findingSchema>) { const a = await this.find(u, id, true); const f = await this.db.auditFinding.create({ data: { ...b, auditId: id } }); await this.log(u, a, 'finding.create', `Raised finding: ${b.title}`); return f; }
  /** Follow-up on findings and actions continues after the audit itself is signed off. */
  async respondFinding(u: AuthUser, id: string, fid: string, b: z.output<typeof findingResponseSchema>) {
    const a = await this.find(u, id);
    const f = await this.db.auditFinding.findUniqueOrThrow({ where: { id: fid, auditId: id }, include: { actions: true } });
    if (b.status === 'RESOLVED' && f.actions.some((x) => x.status !== 'DONE')) throw conflict('Finish the corrective actions before resolving this finding.');
    const r = await this.db.auditFinding.update({ where: { id: fid }, data: { ...b, status: b.status ?? (b.managementResponse && f.status === 'OPEN' ? 'RESPONDED' : undefined) } });
    await this.log(u, a, 'finding.update', `Updated finding: ${f.title}`, diff(f, b));
    return r;
  }
  async addAction(u: AuthUser, id: string, fid: string, b: z.output<typeof actionSchema>) {
    const a = await this.find(u, id);
    await this.db.auditFinding.findUniqueOrThrow({ where: { id: fid, auditId: id } });
    const x = await this.db.correctiveAction.create({ data: { ...b, dueDate: day(b.dueDate), findingId: fid } });
    await this.log(u, a, 'action.create', `Added corrective action for ${b.owner}`);
    return x;
  }
  async setAction(u: AuthUser, id: string, actionId: string, b: z.output<typeof actionStatusSchema>) {
    const a = await this.find(u, id);
    const x = await this.db.correctiveAction.update({ where: { id: actionId, finding: { auditId: id } }, data: { status: b.status, completedAt: b.status === 'DONE' ? new Date() : null } });
    await this.log(u, a, 'action.update', `Corrective action ${b.status.toLowerCase().replace('_', ' ')}`);
    return x;
  }

  async complete(u: AuthUser, id: string, b: z.output<typeof auditCompleteSchema>) {
    const a = await this.find(u, id, true);
    const [pending, papers, unapproved] = await Promise.all([this.db.auditChecklistItem.count({ where: { auditId: id, status: 'PENDING' } }), this.db.workingPaper.count({ where: { auditId: id } }), this.db.workingPaper.count({ where: { auditId: id, status: { not: 'APPROVED' } } })]);
    const why = [pending && `${pending} checklist item${pending > 1 ? 's' : ''} outstanding`, !papers && 'no working papers', unapproved && `${unapproved} working paper${unapproved > 1 ? 's' : ''} not approved`].filter(Boolean);
    if (why.length) throw conflict(`This audit cannot be completed yet: ${why.join(', ')}.`);
    await this.db.auditEngagement.update({ where: { id }, data: { stage: 'COMPLETED', opinion: b.opinion, conclusion: b.conclusion, completedAt: new Date(), completedById: u.id } });
    await this.log(u, a, 'audit.complete', `Completed the audit of ${a.engagement.client.name} with an ${b.opinion.toLowerCase()} opinion`);
  }

  async letter(u: AuthUser, id: string) {
    const [a, s] = await Promise.all([this.get(u, id), this.settings.all()]);
    const pdf = new Pdf(s, 'MANAGEMENT LETTER');
    pdf.text(new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }));
    pdf.text(`The Directors\n${a.engagement.client.name}${a.engagement.client.address ? `\n${a.engagement.client.address}` : ''}`);
    pdf.text(`Matters arising from our audit for the period ended ${iso(a.periodEnd)}`);
    pdf.text('During our audit we noted the matters below. Our work was designed to support an opinion on the financial statements, so it may not have identified every weakness that exists.');
    if (!a.findings.length) pdf.text('We have no matters to report.');
    a.findings.forEach((f, i) => {
      pdf.heading(`${i + 1}. ${f.title} (${f.severity.toLowerCase()} priority)`);
      pdf.pairs([['Observation', f.condition], ...(f.effect ? [['Effect', f.effect] as [string, string]] : []), ['Recommendation', f.recommendation], ['Management response', f.managementResponse || 'Awaiting response']]);
      if (f.actions.length) pdf.table([{ key: 'action', label: 'Agreed action', width: 3 }, { key: 'owner', label: 'Owner' }, { key: 'dueDate', label: 'Due' }, { key: 'status', label: 'Status' }], f.actions.map((x) => ({ ...x, status: x.status.toLowerCase().replace('_', ' ') })));
    });
    return pdfFile(await pdf.end(s.firm.legalName), `Management letter ${a.engagement.client.name}`);
  }
  async report(u: AuthUser, id: string) {
    const [a, s] = await Promise.all([this.get(u, id), this.settings.all()]);
    const pdf = new Pdf(s, 'AUDIT COMPLETION REPORT');
    const n = (x: { firstName: string; lastName: string } | null) => (x ? `${x.firstName} ${x.lastName}` : '-');
    pdf.pairs([['Client', a.engagement.client.name], ['Engagement', `${a.engagement.code} ${a.engagement.name}`], ['Period end', iso(a.periodEnd)], ['Framework', a.framework], ['Stage', a.stage.toLowerCase()], ['Materiality', `${s.currency.code} ${money(a.materiality)}`], ['Performance materiality', `${s.currency.code} ${money(a.performanceMateriality)}`], ['Opinion', a.opinion ?? 'Not yet issued'], ['Completed', a.completedAt ? iso(a.completedAt) : 'In progress']]);
    if (a.conclusion) { pdf.heading('Conclusion'); pdf.text(a.conclusion); }
    if (a.scope) { pdf.heading('Scope'); pdf.text(a.scope); }
    pdf.heading('Assessed risks');
    pdf.table([{ key: 'area', label: 'Area' }, { key: 'description', label: 'Risk', width: 2.4 }, { key: 'inherent', label: 'Inherent' }, { key: 'control', label: 'Control' }, { key: 'response', label: 'Response', width: 2.4 }], a.risks.map((r) => ({ ...r })));
    pdf.heading('Working papers');
    pdf.table([{ key: 'reference', label: 'Ref' }, { key: 'title', label: 'Title', width: 3 }, { key: 'prep', label: 'Prepared by', width: 1.5 }, { key: 'rev', label: 'Reviewed by', width: 1.5 }, { key: 'status', label: 'Status', width: 1.2 }], a.workingPapers.map((p) => ({ ...p, prep: n(p.preparer), rev: n(p.reviewer), status: p.status.toLowerCase().replace('_', ' ') })));
    pdf.heading('Checklist');
    pdf.table([{ key: 'section', label: 'Section' }, { key: 'procedure', label: 'Procedure', width: 4 }, { key: 'status', label: 'Status', width: 1.2 }], a.checklist.map((c) => ({ ...c, status: c.status.toLowerCase().replace('_', ' ') })));
    return pdfFile(await pdf.end(s.firm.name), `Audit completion ${a.engagement.client.name}`);
  }
}
