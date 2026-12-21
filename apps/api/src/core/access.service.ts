import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import type { AuthUser } from './auth.js';
import { PrismaService } from './prisma.service.js';

const missing = (what: string) => new NotFoundException({ code: 'NOT_FOUND', message: `${what} not found.` });

/** Row-level scope. Records outside it look as if they do not exist. */
@Injectable()
export class AccessService {
  constructor(private readonly db: PrismaService) {}

  engagements(u: AuthUser): Prisma.EngagementWhereInput {
    if (u.can('engagements.read_all')) return {};
    return { OR: [{ partnerId: u.id }, { members: { some: { userId: u.id } } }, { client: { relationshipManagerId: u.id } }] };
  }
  clients(u: AuthUser): Prisma.ClientWhereInput {
    if (u.can('clients.read_all')) return {};
    return { OR: [{ relationshipManagerId: u.id }, { engagements: { some: { OR: [{ partnerId: u.id }, { members: { some: { userId: u.id } } }] } } }] };
  }
  tasks(u: AuthUser): Prisma.TaskWhereInput {
    if (u.can('engagements.read_all')) return {};
    const own: Prisma.TaskWhereInput[] = [{ assigneeId: u.id }, { createdById: u.id }];
    return { OR: u.can('engagements.read') ? [...own, { engagement: this.engagements(u) }] : own };
  }
  /** Records whose client or engagement is optional. An empty relation filter inside OR matches nothing in Prisma, so full access is spelled out. */
  linkedOrNone(u: AuthUser) {
    return {
      client: { OR: [{ clientId: null }, u.can('clients.read_all') ? { clientId: { not: null } } : { client: this.clients(u) }] },
      engagement: { OR: [{ engagementId: null }, u.can('engagements.read_all') ? { engagementId: { not: null } } : { engagement: this.engagements(u) }] },
    };
  }
  /**
   * Documents need every record they are attached to to be in scope.
   * Restricted ones also need a personal grant or the restricted permission.
   */
  documents(u: AuthUser): Prisma.DocumentWhereInput {
    const open: Prisma.DocumentWhereInput[] = [{ createdById: u.id }, { grants: { some: { userId: u.id } } }];
    const scope: Prisma.DocumentWhereInput[] = [
      this.linkedOrNone(u).client,
      this.linkedOrNone(u).engagement,
      { OR: [{ employeeId: null }, ...(u.can('hr.read') ? [{ employeeId: { not: null } }] : []), { employee: { userId: u.id }, restricted: false }] },
      { OR: [{ workingPaperId: null }, ...(u.can('audit.read') ? [{ workingPaperId: { not: null } }] : [])] },
      { OR: [{ taxRecordId: null }, ...(u.can('tax.read') ? [{ taxRecordId: { not: null } }] : [])] },
      ...(u.can('documents.restricted') ? [] : [{ OR: [{ restricted: false }, ...open, ...(u.can('hr.read') ? [{ employeeId: { not: null } }] : [])] }]),
    ];
    return { deletedAt: null, OR: [{ AND: scope }, { grants: { some: { userId: u.id } } }] };
  }

  async client(u: AuthUser, id: string) {
    const c = await this.db.client.findFirst({ where: { AND: [{ id }, this.clients(u)] } });
    if (!c) throw missing('Client');
    return c;
  }
  async engagement(u: AuthUser, id: string) {
    const e = await this.db.engagement.findFirst({ where: { AND: [{ id }, this.engagements(u)] } });
    if (!e) throw missing('Engagement');
    return e;
  }
}
