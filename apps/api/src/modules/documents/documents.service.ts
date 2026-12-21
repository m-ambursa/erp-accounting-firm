import { ForbiddenException, Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import type { decisionSchema, documentSchema, documentUpdateSchema, folderSchema } from '@ap/shared';
import { listQuery } from '@ap/shared';
import { fileTypeFromBuffer } from 'file-type';
import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { AccessService } from '../../core/access.service.js';
import { ActivityService, diff } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { sha256 } from '../../core/crypto.service.js';
import { conflict, dayOrNull, invalid, like, orderBy, page, paging, today } from '../../core/http.js';
import { NotifyService } from '../../core/notify.service.js';
import { fileName } from '../../core/output.js';
import { PrismaService } from '../../core/prisma.service.js';
import { StorageService } from '../../core/storage.service.js';

export const documentQuery = listQuery.extend({
  category: z.string().max(60).optional(), status: z.enum(['DRAFT', 'PENDING', 'APPROVED', 'REJECTED']).optional(), folderId: z.union([z.uuid(), z.literal('root')]).optional(), clientId: z.uuid().optional(), engagementId: z.uuid().optional(),
  employeeId: z.uuid().optional(), taxRecordId: z.uuid().optional(), workingPaperId: z.uuid().optional(), expiring: z.enum(['true']).optional(),
});
export const folderQuery = z.object({ parentId: z.uuid().optional(), clientId: z.uuid().optional(), engagementId: z.uuid().optional() });

const OOXML = 'application/vnd.openxmlformats-officedocument.';
/** Extension → the content types its bytes may show. */
const ALLOWED: Record<string, string[]> = {
  '.pdf': ['application/pdf'], '.png': ['image/png'], '.jpg': ['image/jpeg'], '.jpeg': ['image/jpeg'], '.webp': ['image/webp'],
  '.xlsx': [`${OOXML}spreadsheetml.sheet`], '.docx': [`${OOXML}wordprocessingml.document`], '.xls': ['application/x-cfb'], '.doc': ['application/x-cfb'], '.csv': ['text/csv'],
};
const PREVIEW = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);

/** Trusts the bytes, not the name or the browser's claim. */
export async function checkFile(f: { originalname: string; buffer: Buffer }) {
  const ext = extname(f.originalname).toLowerCase();
  const allowed = ALLOWED[ext];
  if (!allowed) throw invalid('Upload a PDF, Word, Excel, CSV or image file.');
  if (!f.buffer.length) throw invalid('The file is empty.');
  const found = await fileTypeFromBuffer(f.buffer);
  const mime = found?.mime ?? (ext === '.csv' && !f.buffer.includes(0) ? 'text/csv' : null);
  if (!mime || !allowed.includes(mime)) throw invalid(`The contents of this file do not match its ${ext} extension.`);
  return mime;
}
const person = { select: { id: true, firstName: true, lastName: true } };

@Injectable()
export class DocumentsService {
  constructor(private readonly db: PrismaService, private readonly access: AccessService, private readonly storage: StorageService, private readonly activity: ActivityService, private readonly notify: NotifyService) {}

  async list(u: AuthUser, q: z.output<typeof documentQuery>) {
    const where: Prisma.DocumentWhereInput = { AND: [this.access.documents(u), {
      category: q.category, status: q.status, folderId: q.folderId === 'root' ? null : q.folderId, clientId: q.clientId, engagementId: q.engagementId, employeeId: q.employeeId, taxRecordId: q.taxRecordId, workingPaperId: q.workingPaperId,
      ...(q.expiring ? { expiresAt: { lte: new Date(today().getTime() + 30 * 86_400_000) } } : {}), ...(q.q ? { OR: [{ name: like(q.q) }, { client: { name: like(q.q) } }, { versions: { some: { fileName: like(q.q) } } }] } : {}),
    }] };
    return page(q, this.db.document.findMany({ where, include: { client: { select: { id: true, name: true } }, engagement: { select: { id: true, name: true } }, folder: { select: { id: true, name: true } }, versions: { orderBy: { version: 'desc' }, take: 1, select: { version: true, fileName: true, size: true, mimeType: true, createdAt: true, uploadedBy: person } } }, ...paging(q), orderBy: orderBy(q, ['name', 'category', 'status', 'expiresAt', 'updatedAt'], { updatedAt: 'desc' }) }), this.db.document.count({ where }));
  }
  private async find(u: AuthUser, id: string) {
    const d = await this.db.document.findFirst({ where: { AND: [{ id }, this.access.documents(u)] } });
    if (!d) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Document not found.' });
    return d;
  }
  private canManage(u: AuthUser, d: { createdById: string; employeeId: string | null }) { return d.employeeId ? u.can('hr.write') : d.createdById === u.id || u.can('documents.approve'); }
  async get(u: AuthUser, id: string) {
    const base = await this.find(u, id);
    const d = await this.db.document.findUniqueOrThrow({ where: { id }, include: { client: { select: { id: true, name: true } }, engagement: { select: { id: true, name: true } }, versions: { orderBy: { version: 'desc' }, omit: { storageKey: true }, include: { uploadedBy: person } }, grants: { include: { user: person } }, accessLogs: { orderBy: { createdAt: 'desc' }, take: 50, include: { user: person } } } });
    const manage = this.canManage(u, base);
    return { ...d, canManage: manage, accessLogs: manage ? d.accessLogs : [] };
  }

  /** The caller must be able to reach every record the file is being attached to. */
  private async checkLinks(u: AuthUser, b: z.output<typeof documentSchema>) {
    const links = { ...b };
    if (b.taxRecordId) {
      u.demand('tax.write');
      const t = await this.db.taxRecord.findFirst({ where: { id: b.taxRecordId, client: this.access.clients(u) } });
      if (!t) throw invalid('Tax record not found.');
      links.clientId = t.clientId;
    }
    if (b.workingPaperId) {
      u.demand('audit.write');
      const p = await this.db.workingPaper.findFirst({ where: { id: b.workingPaperId, audit: { engagement: this.access.engagements(u) } }, include: { audit: { include: { engagement: true } } } });
      if (!p) throw invalid('Working paper not found.');
      if (p.audit.stage === 'COMPLETED' || p.status === 'APPROVED') throw conflict('Evidence cannot be added to an approved paper or a completed audit.');
      links.engagementId = p.audit.engagementId; links.clientId = p.audit.engagement.clientId;
    }
    if (links.engagementId) { const e = await this.access.engagement(u, links.engagementId); if (links.clientId && links.clientId !== e.clientId) throw invalid('That engagement belongs to another client.'); links.clientId = e.clientId; }
    if (links.clientId) await this.access.client(u, links.clientId);
    if (b.employeeId) u.demand('hr.write', 'Only HR can add staff documents.');
    if (b.folderId) {
      const f = await this.folder(u, b.folderId);
      if ((f.clientId ?? null) !== (links.clientId ?? null) && f.clientId) throw invalid('That folder belongs to another client.');
    }
    return links;
  }
  private async store(documentId: string, version: number, f: Express.Multer.File, mime: string) {
    const storageKey = `documents/${documentId}/${version}-${randomUUID()}`;
    await this.storage.put(storageKey, f.buffer, mime);
    // Multer reads the header as latin1; browsers send UTF-8.
    return { version, storageKey, fileName: fileName(Buffer.from(f.originalname, 'latin1').toString('utf8')), mimeType: mime, size: f.size, sha256: sha256(f.buffer) };
  }
  async upload(u: AuthUser, b: z.output<typeof documentSchema>, f: Express.Multer.File) {
    const mime = await checkFile(f);
    const links = await this.checkLinks(u, b);
    const id = randomUUID();
    const v = await this.store(id, 1, f, mime);
    try {
      const d = await this.db.document.create({ data: { ...links, id, expiresAt: dayOrNull(b.expiresAt), createdById: u.id, versions: { create: { ...v, uploadedById: u.id } } } });
      await this.activity.log(u, { module: b.employeeId ? 'hr' : 'documents', action: 'document.upload', entityType: 'Document', entityId: id, clientId: d.clientId, summary: `Uploaded “${d.name}”` });
      return d;
    } catch (e) { await this.storage.remove(v.storageKey); throw e; }
  }
  async addVersion(u: AuthUser, id: string, f: Express.Multer.File) {
    const d = await this.find(u, id);
    if (d.employeeId) u.demand('hr.write');
    const mime = await checkFile(f);
    const last = await this.db.documentVersion.aggregate({ where: { documentId: id }, _max: { version: true } });
    const v = await this.store(id, (last._max.version ?? 0) + 1, f, mime);
    try {
      await this.db.$transaction([this.db.documentVersion.create({ data: { ...v, documentId: id, uploadedById: u.id } }), this.db.document.update({ where: { id }, data: { status: 'DRAFT', decidedById: null, decidedAt: null } })]);
    } catch (e) { await this.storage.remove(v.storageKey); throw e; }
    await this.activity.log(u, { module: d.employeeId ? 'hr' : 'documents', action: 'document.version', entityType: 'Document', entityId: id, clientId: d.clientId, summary: `Added version ${v.version} of “${d.name}”` });
  }
  async download(u: AuthUser, id: string, version: number | undefined, preview: boolean) {
    const d = await this.find(u, id);
    const v = await this.db.documentVersion.findFirst({ where: { documentId: id, version }, orderBy: { version: 'desc' } });
    if (!v) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Version not found.' });
    if (preview && !PREVIEW.has(v.mimeType)) throw invalid('This file type cannot be previewed. Download it instead.');
    const body = await this.storage.get(v.storageKey);
    if (sha256(body) !== v.sha256) throw conflict('The stored file does not match its recorded fingerprint. Contact an administrator.', 'INTEGRITY');
    await this.db.documentAccessLog.create({ data: { documentId: d.id, userId: u.id, version: v.version, action: preview ? 'PREVIEW' : 'DOWNLOAD', ip: u.ip } });
    return new StreamableFile(body, { type: preview ? v.mimeType : 'application/octet-stream', disposition: `${preview ? 'inline' : 'attachment'}; filename="${v.fileName}"` });
  }
  async update(u: AuthUser, id: string, b: z.output<typeof documentUpdateSchema>) {
    const d = await this.find(u, id);
    if (!this.canManage(u, d)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only the uploader or an approver can change this document.' });
    if (b.folderId) { const f = await this.folder(u, b.folderId); if (f.clientId && f.clientId !== d.clientId) throw invalid('That folder belongs to another client.'); }
    const { grantUserIds, ...fields } = b;
    const data = { ...fields, expiresAt: dayOrNull(b.expiresAt) };
    await this.db.$transaction(async (tx) => {
      await tx.document.update({ where: { id }, data });
      if (grantUserIds) { await tx.documentGrant.deleteMany({ where: { documentId: id } }); await tx.documentGrant.createMany({ data: [...new Set(grantUserIds)].map((userId) => ({ documentId: id, userId })) }); }
      await this.activity.log(u, { module: d.employeeId ? 'hr' : 'documents', action: 'document.update', entityType: 'Document', entityId: id, clientId: d.clientId, summary: `Updated “${d.name}”`, changes: { ...diff(d, data), ...(grantUserIds ? { grants: { from: null, to: grantUserIds.join(',') } } : {}) } }, tx);
    });
  }
  async submit(u: AuthUser, id: string) {
    const d = await this.find(u, id);
    const { count } = await this.db.document.updateMany({ where: { id, status: { in: ['DRAFT', 'REJECTED'] } }, data: { status: 'PENDING' } });
    if (!count) throw conflict('This document is already waiting for approval or approved.');
    await this.notify.send(await this.approvers(u, id), { type: 'approval', title: `Document to approve: ${d.name}`, link: `/documents?doc=${id}` });
  }
  /** Only people who can already open the file are told about it. */
  private async approvers(u: AuthUser, id: string) {
    const ids = await this.notify.holders('documents.approve', u.id);
    const d = await this.db.document.findUniqueOrThrow({ where: { id } });
    if (!d.engagementId && !d.clientId) return ids;
    const all = new Set(await this.notify.holders('clients.read_all'));
    const team = d.engagementId ? await this.db.engagement.findUnique({ where: { id: d.engagementId }, include: { members: true } }) : null;
    return ids.filter((x) => all.has(x) || team?.partnerId === x || team?.members.some((m) => m.userId === x));
  }
  async decide(u: AuthUser, id: string, b: z.output<typeof decisionSchema>) {
    const d = await this.find(u, id);
    if (d.createdById === u.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot approve a document you uploaded.' });
    const { count } = await this.db.document.updateMany({ where: { id, status: 'PENDING' }, data: { status: b.approve ? 'APPROVED' : 'REJECTED', decidedById: u.id, decidedAt: new Date() } });
    if (!count) throw conflict('This document is not waiting for approval.');
    await this.activity.log(u, { module: 'documents', action: b.approve ? 'document.approve' : 'document.reject', entityType: 'Document', entityId: id, clientId: d.clientId, summary: `${b.approve ? 'Approved' : 'Rejected'} “${d.name}”` });
    await this.notify.send([d.createdById], { type: 'approval', title: `“${d.name}” was ${b.approve ? 'approved' : 'rejected'}`, body: b.note ?? '', link: `/documents?doc=${id}` });
  }
  /** Hidden, not erased: versions and access history are kept. */
  async remove(u: AuthUser, id: string) {
    const d = await this.find(u, id);
    if (!this.canManage(u, d)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only the uploader or an approver can remove this document.' });
    if (d.workingPaperId && (await this.db.workingPaper.count({ where: { id: d.workingPaperId, status: 'APPROVED' } }))) throw conflict('This is evidence for an approved working paper.');
    await this.db.document.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.activity.log(u, { module: d.employeeId ? 'hr' : 'documents', action: 'document.remove', entityType: 'Document', entityId: id, clientId: d.clientId, summary: `Removed “${d.name}”` });
  }

  private folderScope(u: AuthUser): Prisma.DocumentFolderWhereInput { const s = this.access.linkedOrNone(u); return { AND: [s.client, s.engagement] }; }
  async folder(u: AuthUser, id: string) {
    const f = await this.db.documentFolder.findFirst({ where: { AND: [{ id }, this.folderScope(u)] } });
    if (!f) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Folder not found.' });
    return f;
  }
  async folders(u: AuthUser, q: z.output<typeof folderQuery>) {
    const path: { id: string; name: string }[] = [];
    for (let id: string | null | undefined = q.parentId; id && path.length < 20;) { const f = await this.folder(u, id); path.unshift({ id: f.id, name: f.name }); id = f.parentId; }
    const folders = await this.db.documentFolder.findMany({ where: { AND: [this.folderScope(u), { parentId: q.clientId || q.engagementId ? undefined : (q.parentId ?? null), clientId: q.clientId, engagementId: q.engagementId }] }, include: { client: { select: { name: true } }, engagement: { select: { name: true } }, _count: { select: { documents: { where: this.access.documents(u) }, children: true } } }, orderBy: { name: 'asc' } });
    return { path, folders };
  }
  async createFolder(u: AuthUser, b: z.output<typeof folderSchema>) {
    const parent = b.parentId ? await this.folder(u, b.parentId) : null;
    const engagementId = b.engagementId ?? parent?.engagementId ?? null;
    const clientId = engagementId ? (await this.access.engagement(u, engagementId)).clientId : (b.clientId ?? parent?.clientId ?? null);
    if (clientId) await this.access.client(u, clientId);
    if (parent?.clientId && parent.clientId !== clientId) throw invalid('A sub-folder must belong to the same client.');
    return this.db.documentFolder.create({ data: { name: b.name, parentId: b.parentId, clientId, engagementId } });
  }
  async removeFolder(u: AuthUser, id: string) {
    await this.folder(u, id);
    if ((await this.db.document.count({ where: { folderId: id, deletedAt: null } })) || (await this.db.documentFolder.count({ where: { parentId: id } }))) throw conflict('Empty the folder first.');
    await this.db.documentFolder.delete({ where: { id } });
  }
}
