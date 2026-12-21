import { Injectable } from '@nestjs/common';
import type { clientSchema, communicationSchema, contactSchema } from '@ap/shared';
import { E, listQuery } from '@ap/shared';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { AccessService } from '../../core/access.service.js';
import { ActivityService, diff } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { conflict, day, dayOrNull, like, orderBy, page, paging } from '../../core/http.js';
import { PostingService } from '../../core/posting.service.js';
import { PrismaService } from '../../core/prisma.service.js';

export const clientQuery = listQuery.extend({ status: z.enum(E.clientStatus).optional(), type: z.enum(E.clientType).optional(), tier: z.enum(E.clientTier).optional(), managerId: z.uuid().optional() });
type ClientInput = z.output<typeof clientSchema>;
const person = { select: { id: true, firstName: true, lastName: true } };

@Injectable()
export class ClientsService {
  constructor(private readonly db: PrismaService, private readonly access: AccessService, private readonly activity: ActivityService, private readonly posting: PostingService) {}

  list(u: AuthUser, q: z.output<typeof clientQuery>) {
    const where: Prisma.ClientWhereInput = { AND: [this.access.clients(u), {
      status: q.status ?? { not: 'ARCHIVED' }, type: q.type, tier: q.tier, relationshipManagerId: q.managerId,
      ...(q.q ? { OR: [{ name: like(q.q) }, { code: like(q.q) }, { email: like(q.q) }, { tin: like(q.q) }, { registrationNumber: like(q.q) }] } : {}),
    }] };
    return page(q, this.db.client.findMany({ where, include: { relationshipManager: person, _count: { select: { engagements: { where: { status: 'ACTIVE' } } } } }, ...paging(q), orderBy: orderBy(q, ['name', 'code', 'status', 'tier', 'type', 'createdAt'], { name: 'asc' }) }), this.db.client.count({ where }));
  }
  options(u: AuthUser) {
    return this.db.client.findMany({ where: { AND: [this.access.clients(u), { status: { not: 'ARCHIVED' } }] }, select: { id: true, code: true, name: true, paymentTermsDays: true }, orderBy: { name: 'asc' } });
  }
  async get(u: AuthUser, id: string) {
    await this.access.client(u, id);
    const c = await this.db.client.findUniqueOrThrow({ where: { id }, include: { relationshipManager: person, contacts: { orderBy: [{ isPrimary: 'desc' }, { name: 'asc' }] } } });
    const billing = u.can('invoices.read') ? await this.db.invoice.aggregate({ where: { clientId: id, status: { notIn: ['DRAFT', 'VOID'] } }, _sum: { total: true, balance: true, amountPaid: true } }) : null;
    return { ...c, billing: billing && { invoiced: billing._sum.total ?? 0, outstanding: billing._sum.balance ?? 0, paid: billing._sum.amountPaid ?? 0 } };
  }
  private data(b: ClientInput) { return { ...b, incorporationDate: dayOrNull(b.incorporationDate) }; }

  create(u: AuthUser, b: ClientInput) {
    return this.db.$transaction(async (tx) => {
      // A creator without firm-wide access would otherwise lose sight of the record.
      const relationshipManagerId = b.relationshipManagerId ?? (u.can('clients.read_all') ? null : u.id);
      const c = await tx.client.create({ data: { ...this.data(b), relationshipManagerId, code: await this.posting.nextNumber(tx, 'client', 'CL', new Date()) } });
      await this.activity.log(u, { module: 'clients', action: 'client.create', entityType: 'Client', entityId: c.id, clientId: c.id, summary: `Added client ${c.name}` }, tx);
      return c;
    });
  }
  async update(u: AuthUser, id: string, b: ClientInput) {
    const before = await this.access.client(u, id);
    if (before.status === 'ARCHIVED') throw conflict('Restore the client before editing it.');
    const data = this.data(b);
    return this.db.$transaction(async (tx) => {
      const c = await tx.client.update({ where: { id }, data });
      await this.activity.log(u, { module: 'clients', action: 'client.update', entityType: 'Client', entityId: id, clientId: id, summary: `Updated client ${c.name}`, changes: diff(before, data) }, tx);
      return c;
    });
  }
  async archive(u: AuthUser, id: string, archived: boolean) {
    const c = await this.access.client(u, id);
    if (archived) {
      const active = await this.db.engagement.count({ where: { clientId: id, status: { in: ['ACTIVE', 'PLANNED', 'ON_HOLD'] } } });
      if (active) throw conflict(`${c.name} has ${active} open engagement${active > 1 ? 's' : ''}. Complete or cancel ${active > 1 ? 'them' : 'it'} first.`);
    }
    await this.db.client.update({ where: { id }, data: archived ? { status: 'ARCHIVED', archivedAt: new Date() } : { status: 'ACTIVE', archivedAt: null } });
    await this.activity.log(u, { module: 'clients', action: archived ? 'client.archive' : 'client.restore', entityType: 'Client', entityId: id, clientId: id, summary: `${archived ? 'Archived' : 'Restored'} client ${c.name}` });
  }

  async saveContact(u: AuthUser, clientId: string, b: z.output<typeof contactSchema>, id?: string) {
    await this.access.client(u, clientId);
    return this.db.$transaction(async (tx) => {
      if (b.isPrimary) await tx.clientContact.updateMany({ where: { clientId }, data: { isPrimary: false } });
      return id ? tx.clientContact.update({ where: { id, clientId }, data: b }) : tx.clientContact.create({ data: { ...b, clientId } });
    });
  }
  async removeContact(u: AuthUser, clientId: string, id: string) {
    await this.access.client(u, clientId);
    await this.db.clientContact.delete({ where: { id, clientId } });
  }
  async communications(u: AuthUser, clientId: string) {
    await this.access.client(u, clientId);
    return this.db.communication.findMany({ where: { clientId }, include: { user: person }, orderBy: { occurredAt: 'desc' }, take: 200 });
  }
  async addCommunication(u: AuthUser, clientId: string, b: z.output<typeof communicationSchema>) {
    await this.access.client(u, clientId);
    return this.db.communication.create({ data: { ...b, occurredAt: day(b.occurredAt), clientId, userId: u.id } });
  }
  async notes(u: AuthUser, clientId: string) {
    await this.access.client(u, clientId);
    return this.db.clientNote.findMany({ where: { clientId }, include: { user: person }, orderBy: { createdAt: 'desc' }, take: 200 });
  }
  async addNote(u: AuthUser, clientId: string, body: string) {
    await this.access.client(u, clientId);
    return this.db.clientNote.create({ data: { body, clientId, userId: u.id } });
  }
}
