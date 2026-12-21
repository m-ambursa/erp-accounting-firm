import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import type { AuthUser } from './auth.js';
import { PrismaService, type Tx } from './prisma.service.js';

export interface Activity { module: string; action: string; entityType: string; entityId?: string | null; clientId?: string | null; summary: string; changes?: unknown }

const HIDDEN = /password|token|secret|bankDetails|taxId|logoDataUrl/i;

/** Before and after values of the fields that changed, without secrets. */
export function diff(before: object, after: object) {
  const b = before as Record<string, unknown>;
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, to] of Object.entries(after)) {
    if (to === undefined || k === 'updatedAt') continue;
    const s = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? null : typeof v === 'object' ? JSON.stringify(v) : String(v));
    if (s(b[k]) !== s(to)) out[k] = HIDDEN.test(k) ? { from: 'hidden', to: 'hidden' } : { from: s(b[k]), to: s(to) };
  }
  return out;
}

@Injectable()
export class ActivityService {
  constructor(private readonly db: PrismaService) {}
  /** Pass the transaction so that the action and its record commit together. */
  async log(user: Pick<AuthUser, 'id' | 'ip'> | null, a: Activity, tx: Tx = this.db) {
    await tx.activityLog.create({ data: {
      userId: user?.id ?? null, ip: user?.ip ?? null, module: a.module, action: a.action, entityType: a.entityType,
      entityId: a.entityId ?? null, clientId: a.clientId ?? null, summary: a.summary, changes: (a.changes ?? undefined) as Prisma.InputJsonValue | undefined,
    } });
  }
}
