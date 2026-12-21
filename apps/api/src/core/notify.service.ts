import { Injectable } from '@nestjs/common';
import type { NotificationType, PermissionKey } from '@ap/types';
import { env } from './env.js';
import { PrismaService, type Tx } from './prisma.service.js';

export interface Notice { type: NotificationType; title: string; body?: string; link?: string; dedupeKey?: string }

/** Writes in-app notices and queues emails as rows; the worker sends them. */
@Injectable()
export class NotifyService {
  constructor(private readonly db: PrismaService) {}

  async send(userIds: (string | null | undefined)[], n: Notice, tx: Tx = this.db) {
    const ids = [...new Set(userIds.filter((x): x is string => !!x))];
    if (!ids.length) return 0;
    const users = await tx.user.findMany({ where: { id: { in: ids }, status: 'ACTIVE' }, select: { id: true, email: true, preferences: { where: { type: n.type } } } });
    const inApp = users.filter((u) => u.preferences[0]?.inApp ?? true);
    const byMail = users.filter((u) => u.preferences[0]?.email ?? false);
    const made = await tx.notification.createMany({ skipDuplicates: true, data: inApp.map((u) => ({ userId: u.id, type: n.type, title: n.title, body: n.body ?? '', link: n.link ?? null, dedupeKey: n.dedupeKey ?? null })) });
    for (const u of byMail) {
      await this.email(u.email, n.title, `${n.body ?? ''}${n.link ? `\n\nOpen: ${env.WEB_URL}${n.link}` : ''}`, n.dedupeKey ? `${n.dedupeKey}:${u.id}` : undefined, tx);
    }
    return made.count;
  }

  async email(to: string, subject: string, body: string, dedupeKey?: string, tx: Tx = this.db) {
    await tx.emailMessage.createMany({ skipDuplicates: true, // With no mail server the body would only sit here, and it may hold a sign-in link.
      data: [env.SMTP_HOST ? { to, subject, body, dedupeKey: dedupeKey ?? null, status: 'QUEUED' as const } : { to, subject, body: '', dedupeKey: dedupeKey ?? null, status: 'NOT_CONFIGURED' as const }] });
  }

  /** Active users holding a permission through any role. */
  async holders(permission: PermissionKey, except?: string) {
    const rows = await this.db.user.findMany({ where: { status: 'ACTIVE', id: except ? { not: except } : undefined, roles: { some: { role: { permissions: { some: { permission: { key: permission } } } } } } }, select: { id: true } });
    return rows.map((r) => r.id);
  }
}
