import { ForbiddenException, Injectable } from '@nestjs/common';
import type { createUserSchema, ListQuery, updateUserSchema } from '@ap/shared';
import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { ActivityService, diff } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { randomToken } from '../../core/crypto.service.js';
import { conflict, invalid, like, orderBy, page, paging } from '../../core/http.js';
import { NotifyService } from '../../core/notify.service.js';
import { PrismaService, type Tx } from '../../core/prisma.service.js';
import { AuthService, hashPassword } from '../auth/auth.service.js';
import { TwoFactorService } from '../auth/two-factor.service.js';

const view = { id: true, email: true, firstName: true, lastName: true, status: true, lastLoginAt: true, lockedUntil: true, totpEnabledAt: true, createdAt: true, roles: { select: { role: { select: { id: true, key: true, name: true } } } } } satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(private readonly db: PrismaService, private readonly auth: AuthService, private readonly activity: ActivityService, private readonly notify: NotifyService, private readonly twoFactor: TwoFactorService) {}

  list(q: ListQuery) {
    const where: Prisma.UserWhereInput = q.q ? { OR: [{ email: like(q.q) }, { firstName: like(q.q) }, { lastName: like(q.q) }] } : {};
    return page(q, this.db.user.findMany({ where, select: view, ...paging(q), orderBy: orderBy(q, ['email', 'firstName', 'lastLoginAt', 'status'], { firstName: 'asc' }) }), this.db.user.count({ where }));
  }

  async directory() {
    const rows = await this.db.user.findMany({ where: { status: 'ACTIVE' }, select: { id: true, firstName: true, lastName: true, employee: { select: { jobTitle: { select: { name: true } } } } }, orderBy: { firstName: 'asc' } });
    return rows.map((r) => ({ id: r.id, name: `${r.firstName} ${r.lastName}`, title: r.employee?.jobTitle?.name ?? null }));
  }

  /** Without admin.roles, a user manager can only hand out access they already have. */
  private async checkRoles(u: AuthUser, roleIds: string[]) {
    const roles = await this.db.role.findMany({ where: { id: { in: roleIds } }, include: { permissions: { include: { permission: true } } } });
    if (roles.length !== new Set(roleIds).size) throw invalid('One of the roles does not exist.');
    if (!u.can('admin.roles') && roles.some((r) => r.permissions.some((p) => !u.permissions.has(p.permission.key)))) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can only assign roles whose permissions you hold.' });
    }
    return roles;
  }

  async create(u: AuthUser, b: z.output<typeof createUserSchema>) {
    const roles = await this.checkRoles(u, b.roleIds);
    const user = await this.db.user.create({ data: { email: b.email, firstName: b.firstName, lastName: b.lastName, passwordHash: await hashPassword(randomToken()), roles: { create: b.roleIds.map((roleId) => ({ roleId })) } }, select: view });
    // Link the login to an existing staff record with the same email.
    await this.db.employee.updateMany({ where: { email: b.email, userId: null }, data: { userId: user.id } });
    await this.activity.log(u, { module: 'admin', action: 'user.create', entityType: 'User', entityId: user.id, summary: `Created user ${b.email} (${roles.map((r) => r.name).join(', ')})` });
    return { user, setupUrl: await this.invite(user.id, b.email) };
  }

  private async invite(userId: string, email: string) {
    const url = await this.auth.issueResetLink(userId, 72);
    await this.notify.email(email, 'Set up your account', `An account has been created for you. Use this link within 72 hours to choose your password:\n\n${url}`);
    return url;
  }

  async update(u: AuthUser, id: string, b: z.output<typeof updateUserSchema>) {
    const before = await this.db.user.findUniqueOrThrow({ where: { id }, select: view });
    const { roleIds, ...fields } = b;
    if (id === u.id && (roleIds || b.status)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot change your own roles or status.' });
    // Someone with more access than you cannot be altered by you.
    if (roleIds || b.status) await this.checkRoles(u, before.roles.map((r) => r.role.id));
    const roles = roleIds ? await this.checkRoles(u, roleIds) : null;
    return this.db.$transaction(async (tx) => {
      if (roleIds) {
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({ data: roleIds.map((roleId) => ({ userId: id, roleId })) });
      }
      const after = await tx.user.update({ where: { id }, data: fields, select: view });
      if (b.status === 'SUSPENDED') await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'Account suspended' } });
      await keepAdministrator(tx);
      await this.activity.log(u, { module: 'admin', action: 'user.update', entityType: 'User', entityId: id, summary: `Updated user ${before.email}`, changes: { ...diff(before, fields), ...(roles ? { roles: { from: before.roles.map((r) => r.role.name).join(', '), to: roles.map((r) => r.name).join(', ') } } : {}) } }, tx);
      return after;
    });
  }

  async resetLink(u: AuthUser, id: string) {
    const user = await this.db.user.findUniqueOrThrow({ where: { id }, select: view });
    await this.checkRoles(u, user.roles.map((r) => r.role.id));
    await this.activity.log(u, { module: 'admin', action: 'user.reset_link', entityType: 'User', entityId: id, summary: `Issued a password link for ${user.email}` });
    return { setupUrl: await this.invite(id, user.email) };
  }

  async resetTwoFactor(u: AuthUser, id: string) {
    if (id === u.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Change your own two-factor sign-in under My account.' });
    const user = await this.db.user.findUniqueOrThrow({ where: { id }, select: view });
    await this.checkRoles(u, user.roles.map((r) => r.role.id));
    if (!user.totpEnabledAt) throw conflict('Two-factor sign-in is not on for this person.');
    await this.twoFactor.reset(user, u);
  }
}

/** Refuses any change that would leave nobody able to manage users and roles. */
export async function keepAdministrator(tx: Tx) {
  const n = await tx.user.count({ where: { status: 'ACTIVE', AND: (['admin.users', 'admin.roles'] as const).map((key) => ({ roles: { some: { role: { permissions: { some: { permission: { key } } } } } } })) } });
  if (!n) throw conflict('At least one active user must be able to manage users and roles.');
}
