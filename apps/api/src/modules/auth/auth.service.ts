import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { CurrentUser, PermissionKey } from '@ap/types';
import * as argon2 from 'argon2';
import { ActivityService } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { randomToken, sha256 } from '../../core/crypto.service.js';
import { env } from '../../core/env.js';
import { conflict, invalid } from '../../core/http.js';
import { NotifyService } from '../../core/notify.service.js';
import { PrismaService } from '../../core/prisma.service.js';
import { SettingsStore } from '../../core/settings.store.js';
import { locked, TwoFactorService } from './two-factor.service.js';

export interface Client { ip: string | null; userAgent: string | null }
export const hashPassword = (p: string) => argon2.hash(p, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 });
const badLogin = () => new UnauthorizedException({ code: 'BAD_CREDENTIALS', message: 'The email or password is incorrect.' });
/** Two tabs can refresh at the same moment; the loser retries with the new cookie. */
const RACE_MS = 10_000;

@Injectable()
export class AuthService {
  private dummy = hashPassword(randomToken());
  constructor(
    private readonly db: PrismaService, private readonly jwt: JwtService, private readonly settings: SettingsStore,
    private readonly activity: ActivityService, private readonly notify: NotifyService,
    private readonly twoFactor: TwoFactorService,
  ) {}

  private access(userId: string, sessionId: string) { return this.jwt.signAsync({ sub: userId, sid: sessionId }); }

  async login(email: string, password: string, code: string | undefined, c: Client) {
    const user = await this.db.user.findUnique({ where: { email } });
    const record = (success: boolean, reason?: string) => this.db.loginEvent.create({ data: { userId: user?.id, email, success, reason, ip: c.ip, userAgent: c.userAgent } });
    // Hash either way, so timing does not reveal which emails exist.
    const ok = await argon2.verify(user?.passwordHash ?? (await this.dummy), password);
    if (!user) { await record(false, 'Unknown email'); throw badLogin(); }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await record(false, 'Locked');
      throw locked();
    }
    const sec = await this.settings.get('security');
    if (!ok) {
      const { failedLogins } = await this.db.user.update({ where: { id: user.id }, data: { failedLogins: { increment: 1 } }, select: { failedLogins: true } });
      if (failedLogins >= sec.maxFailedLogins) await this.db.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: new Date(Date.now() + sec.lockoutMinutes * 60_000) } });
      await record(false, 'Wrong password');
      throw badLogin();
    }
    if (user.status !== 'ACTIVE') { await record(false, 'Suspended'); throw badLogin(); }
    if (user.totpEnabledAt) {
      // Asking here creates nothing: the browser sends the password again with the code.
      if (!code) throw new UnauthorizedException({ code: 'TWO_FACTOR_REQUIRED', message: 'Enter the code from your authenticator app.' });
      try { await this.twoFactor.prove(user.id, code, c.ip); } catch (e) { await record(false, 'Wrong sign-in code'); throw e; }
    }
    await this.db.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
    await record(true);
    const token = randomToken();
    const session = await this.db.session.create({ data: { userId: user.id, tokenHash: sha256(token), ip: c.ip, userAgent: c.userAgent, expiresAt: new Date(Date.now() + sec.sessionDays * 86_400_000) } });
    return { accessToken: await this.access(user.id, session.id), refreshToken: token, expiresAt: session.expiresAt };
  }

  /** Single-use refresh tokens. Reusing a spent one means it was copied: the session ends. */
  async refresh(token: string | undefined, c: Client) {
    const ended = () => new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Your session has ended. Sign in again.' });
    if (!token) throw ended();
    const hash = sha256(token);
    const next = randomToken();
    const { count } = await this.db.session.updateMany({
      where: { tokenHash: hash, revokedAt: null, expiresAt: { gt: new Date() }, user: { status: 'ACTIVE' } },
      data: { tokenHash: sha256(next), previousHash: hash, lastUsedAt: new Date(), ip: c.ip },
    });
    if (count === 1) {
      const s = await this.db.session.findUniqueOrThrow({ where: { tokenHash: sha256(next) } });
      return { accessToken: await this.access(s.userId, s.id), refreshToken: next, expiresAt: s.expiresAt };
    }
    const spent = await this.db.session.findUnique({ where: { previousHash: hash } });
    if (spent && !spent.revokedAt) {
      if (Date.now() - spent.lastUsedAt.getTime() < RACE_MS) throw conflict('Session was just refreshed. Try again.', 'REFRESH_RACE');
      await this.db.session.update({ where: { id: spent.id }, data: { revokedAt: new Date(), revokeReason: 'Refresh token reused' } });
      await this.activity.log({ id: spent.userId, ip: c.ip }, { module: 'admin', action: 'session.reuse_detected', entityType: 'Session', entityId: spent.id, summary: 'A spent refresh token was used again; the session was ended' });
    }
    throw ended();
  }

  async logout(token: string | undefined) {
    if (token) await this.db.session.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'Signed out' } });
  }

  async issueResetLink(userId: string, hours: number) {
    const token = randomToken();
    await this.db.$transaction([
      this.db.passwordResetToken.deleteMany({ where: { userId, usedAt: null } }),
      this.db.passwordResetToken.create({ data: { userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + hours * 3_600_000) } }),
    ]);
    return `${env.WEB_URL}/reset-password?token=${token}`;
  }

  /** Always succeeds from the caller's view, so it cannot be used to discover accounts. */
  async forgot(email: string) {
    const user = await this.db.user.findFirst({ where: { email, status: 'ACTIVE' } });
    if (user && env.SMTP_HOST) {
      const url = await this.issueResetLink(user.id, 1);
      await this.notify.email(email, 'Reset your password', `Use this link within one hour to choose a new password:\n\n${url}\n\nIf you did not ask for this, ignore this email.`);
    }
  }

  async reset(token: string, password: string, c: Client) {
    const row = await this.db.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!row || row.usedAt || row.expiresAt < new Date()) throw invalid('This link has expired or was already used. Ask for a new one.');
    const passwordHash = await hashPassword(password);
    await this.db.$transaction(async (tx) => {
      const used = await tx.passwordResetToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
      if (!used.count) throw invalid('This link was already used.');
      await tx.user.update({ where: { id: row.userId }, data: { passwordHash, mustChangePassword: false, failedLogins: 0, lockedUntil: null } });
      await tx.session.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'Password reset' } });
      await this.activity.log({ id: row.userId, ip: c.ip }, { module: 'admin', action: 'password.reset', entityType: 'User', entityId: row.userId, summary: 'Password set through a reset link' }, tx);
    });
  }

  async changePassword(u: AuthUser, current: string, next: string) {
    const user = await this.db.user.findUniqueOrThrow({ where: { id: u.id } });
    if (!(await argon2.verify(user.passwordHash, current))) throw invalid('Your current password is incorrect.');
    if (current === next) throw invalid('Choose a password you are not already using.');
    const passwordHash = await hashPassword(next);
    await this.db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: u.id }, data: { passwordHash, mustChangePassword: false } });
      await tx.session.updateMany({ where: { userId: u.id, revokedAt: null, id: { not: u.sessionId ?? undefined } }, data: { revokedAt: new Date(), revokeReason: 'Password changed' } });
      await this.activity.log(u, { module: 'admin', action: 'password.change', entityType: 'User', entityId: u.id, summary: 'Changed own password' }, tx);
    });
  }

  async me(u: AuthUser): Promise<CurrentUser> {
    const { requireTwoFactor } = await this.settings.get('security');
    const x = await this.db.user.findUniqueOrThrow({ where: { id: u.id }, include: { roles: { include: { role: true } }, employee: { select: { id: true } }, _count: { select: { recoveryCodes: { where: { usedAt: null } } } } } });
    return { id: x.id, email: x.email, firstName: x.firstName, lastName: x.lastName, mustChangePassword: x.mustChangePassword, employeeId: x.employee?.id ?? null, twoFactor: { enabled: !!x.totpEnabledAt, required: requireTwoFactor, recoveryCodesLeft: x._count.recoveryCodes }, roles: x.roles.map((r) => ({ key: r.role.key, name: r.role.name })), permissions: [...u.permissions] as PermissionKey[] };
  }

  async sessions(u: AuthUser) {
    const rows = await this.db.session.findMany({ where: { userId: u.id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastUsedAt: 'desc' }, select: { id: true, ip: true, userAgent: true, createdAt: true, lastUsedAt: true } });
    return rows.map((s) => ({ ...s, current: s.id === u.sessionId }));
  }
  async revoke(u: AuthUser, id: string) {
    await this.db.session.updateMany({ where: { id, userId: u.id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'Ended by user' } });
  }
}
