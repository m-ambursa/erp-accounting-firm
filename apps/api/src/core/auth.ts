import {
  createParamDecorator, ForbiddenException, Injectable, SetMetadata, UnauthorizedException, type CanActivate, type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { PermissionKey } from '@ap/types';
import type { Request } from 'express';
import { PrismaService } from './prisma.service.js';
import { SettingsStore } from './settings.store.js';

export class AuthUser {
  constructor(
    readonly id: string, readonly sessionId: string | null, readonly name: string,
    readonly permissions: ReadonlySet<string>, readonly mustChangePassword = false, readonly ip: string | null = null,
  ) {}
  can(p: PermissionKey) { return this.permissions.has(p); }
  demand(p: PermissionKey, message = 'You do not have permission to do this.') {
    if (!this.can(p)) throw new ForbiddenException({ code: 'FORBIDDEN', message });
  }
}

interface Rule { kind: 'public' | 'signed-in' | 'all' | 'any'; keys: PermissionKey[]; allowSetup?: boolean }
const RULE = 'access-rule';
export const Public = () => SetMetadata(RULE, { kind: 'public', keys: [] } satisfies Rule);
/** `allowSetup` opens a route to people who still have to choose a password or set up two-factor sign-in. */
export const SignedIn = (allowSetup = false) => SetMetadata(RULE, { kind: 'signed-in', keys: [], allowSetup } satisfies Rule);
export const Require = (...keys: PermissionKey[]) => SetMetadata(RULE, { kind: 'all', keys } satisfies Rule);
export const RequireAny = (...keys: PermissionKey[]) => SetMetadata(RULE, { kind: 'any', keys } satisfies Rule);
export const Me = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<{ user: AuthUser }>().user);

export interface AccessClaims { sub: string; sid: string }

export async function loadPermissions(db: PrismaService, userId: string) {
  const rows = await db.rolePermission.findMany({ where: { role: { users: { some: { userId } } } }, select: { permission: { select: { key: true } } } });
  return new Set(rows.map((r) => r.permission.key));
}

/**
 * Runs on every route. Permissions are read from the database each time, so
 * revoking a role or session takes effect at once. A route with no rule is refused.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly jwt: JwtService, private readonly db: PrismaService, private readonly settings: SettingsStore) {}

  async canActivate(ctx: ExecutionContext) {
    const rule = this.reflector.getAllAndOverride<Rule | undefined>(RULE, [ctx.getHandler(), ctx.getClass()]);
    if (rule?.kind === 'public') return true;
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    const claims = token ? await this.jwt.verifyAsync<AccessClaims>(token).catch(() => null) : null;
    if (!claims) throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Sign in to continue.' });
    const session = await this.db.session.findFirst({
      where: { id: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { gt: new Date() }, user: { status: 'ACTIVE' } },
      select: { id: true, user: { select: { id: true, firstName: true, lastName: true, mustChangePassword: true, totpEnabledAt: true } } },
    });
    if (!session) throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Your session has ended. Sign in again.' });
    const u = session.user;
    const user = new AuthUser(u.id, session.id, `${u.firstName} ${u.lastName}`, await loadPermissions(this.db, u.id), u.mustChangePassword, req.ip ?? null);
    req.user = user;
    if (!rule) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'This route has no access rule.' });
    if (user.mustChangePassword && !rule.allowSetup) throw new ForbiddenException({ code: 'PASSWORD_CHANGE_REQUIRED', message: 'Choose a new password to continue.' });
    if (!u.totpEnabledAt && !rule.allowSetup && (await this.settings.get('security')).requireTwoFactor) throw new ForbiddenException({ code: 'TWO_FACTOR_SETUP_REQUIRED', message: 'Set up two-factor sign-in to continue.' });
    const ok = rule.kind === 'signed-in' || (rule.kind === 'all' ? rule.keys.every((k) => user.can(k)) : rule.keys.some((k) => user.can(k)));
    if (!ok) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You do not have permission to do this.' });
    return true;
  }
}
