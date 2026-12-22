import { HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { ActivityService } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { CryptoService, sha256 } from '../../core/crypto.service.js';
import { conflict, invalid } from '../../core/http.js';
import { NotifyService } from '../../core/notify.service.js';
import { PrismaService, type Tx } from '../../core/prisma.service.js';
import { SettingsStore } from '../../core/settings.store.js';
import { base32, matchStep, newSecret, setupUri } from '../../core/totp.js';

const RECOVERY_CODES = 10;
/** 80 random bits, so a plain hash is enough to store them safely. */
const recoveryCode = () => base32(randomBytes(10));
const grouped = (code: string) => code.toLowerCase().replace(/.{4}(?=.)/g, '$&-');
export const locked = () => new HttpException({ code: 'LOCKED', message: 'Too many failed attempts. Try again later or reset your password.' }, 423);
const wrongCode = () => new UnauthorizedException({ code: 'BAD_CODE', message: 'That code is wrong or was already used. Wait for the next one and try again.' });

@Injectable()
export class TwoFactorService {
  constructor(
    private readonly db: PrismaService, private readonly crypto: CryptoService, private readonly settings: SettingsStore,
    private readonly activity: ActivityService, private readonly notify: NotifyService,
  ) {}

  /**
   * Accepts a code once. The attempt is counted before the code is checked, so
   * guesses sent at the same moment cannot get past the account lock.
   */
  async prove(userId: string, code: string, ip: string | null) {
    const { maxFailedLogins: max, lockoutMinutes } = await this.settings.get('security');
    const lock = () => this.db.user.update({ where: { id: userId }, data: { failedLogins: 0, lockedUntil: new Date(Date.now() + lockoutMinutes * 60_000) } });
    const { count } = await this.db.user.updateMany({
      where: { id: userId, failedLogins: { lt: max }, OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }] }, data: { failedLogins: { increment: 1 } },
    });
    const user = await this.db.user.findUniqueOrThrow({ where: { id: userId } });
    if (!count) {
      if (!user.lockedUntil || user.lockedUntil <= new Date()) await lock();
      throw locked();
    }
    const ok = /^\d{6}$/.test(code) ? await this.useAppCode(userId, user.totpSecret, code) : await this.useRecoveryCode(userId, user.email, code, ip);
    if (!ok) {
      if (user.failedLogins >= max) await lock();
      throw wrongCode();
    }
    await this.db.user.update({ where: { id: userId }, data: { failedLogins: 0 } });
  }

  private async useAppCode(userId: string, sealed: string | null, code: string) {
    const secret = this.crypto.decrypt(sealed);
    const step = secret ? matchStep(secret, code) : null;
    if (step === null) return false;
    return (await this.db.user.updateMany({ where: { id: userId, totpLastStep: { lt: step } }, data: { totpLastStep: step } })).count === 1;
  }

  private async useRecoveryCode(userId: string, email: string, code: string, ip: string | null) {
    const { count } = await this.db.recoveryCode.updateMany({ where: { userId, codeHash: sha256(code), usedAt: null }, data: { usedAt: new Date() } });
    if (!count) return false;
    const left = await this.db.recoveryCode.count({ where: { userId, usedAt: null } });
    await this.activity.log({ id: userId, ip }, { module: 'admin', action: 'two_factor.recovery_used', entityType: 'User', entityId: userId, summary: `Used a recovery code; ${left} left` });
    await this.notify.email(email, 'A recovery code was used', `Someone signed in to your account, or changed its two-factor settings, with one of your recovery codes. You have ${left} left.\n\nIf this was not you, tell your administrator now.`);
    return true;
  }

  /** A stolen session must not be enough to change how the account is protected. */
  private async confirm(u: AuthUser, password: string, code: string | undefined) {
    const user = await this.db.user.findUniqueOrThrow({ where: { id: u.id } });
    if (!(await argon2.verify(user.passwordHash, password))) throw invalid('Your password is incorrect.');
    if (user.totpEnabledAt) {
      if (!code) throw invalid('Enter a code from your app, or a recovery code.');
      // 400, not 401: the session is fine, and the browser would try to renew it.
      await this.prove(u.id, code, u.ip).catch((e: unknown) => { throw e instanceof UnauthorizedException ? invalid('That code is wrong or was already used. Wait for the next one and try again.') : e; });
    }
    return user;
  }

  /** Starts setup, or a move to a new phone. The old secret keeps working until the new one is proven. */
  async setup(u: AuthUser, password: string, code?: string) {
    const user = await this.confirm(u, password, code);
    const secret = newSecret();
    await this.db.user.update({ where: { id: u.id }, data: { totpPendingSecret: this.crypto.encrypt(secret) } });
    return { secret, uri: setupUri((await this.settings.get('firm')).name, user.email, secret) };
  }

  async enable(u: AuthUser, code: string) {
    const user = await this.db.user.findUniqueOrThrow({ where: { id: u.id } });
    const secret = this.crypto.decrypt(user.totpPendingSecret);
    if (!secret) throw conflict('Start again: this setup is no longer open.');
    const step = matchStep(secret, code);
    if (step === null) throw invalid('That code does not match. Check the time on your phone is set automatically, then try the next code.');
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({ where: { id: u.id, totpPendingSecret: user.totpPendingSecret }, data: { totpSecret: user.totpPendingSecret, totpPendingSecret: null, totpEnabledAt: new Date(), totpLastStep: step } });
      if (!count) throw conflict('Start again: this setup is no longer open.');
      await tx.session.updateMany({ where: { userId: u.id, revokedAt: null, id: { not: u.sessionId ?? undefined } }, data: { revokedAt: new Date(), revokeReason: 'Two-factor sign-in changed' } });
      await this.activity.log(u, { module: 'admin', action: 'two_factor.enable', entityType: 'User', entityId: u.id, summary: user.totpEnabledAt ? 'Moved two-factor sign-in to a new device' : 'Turned on two-factor sign-in' }, tx);
      await this.tell(user.email, user.totpEnabledAt ? 'was moved to a new device' : 'was turned on', tx);
      return { recoveryCodes: await this.issueCodes(u.id, tx) };
    });
  }

  async renewCodes(u: AuthUser, password: string, code: string) {
    const user = await this.confirm(u, password, code);
    if (!user.totpEnabledAt) throw conflict('Turn on two-factor sign-in first.');
    return this.db.$transaction(async (tx) => {
      await this.activity.log(u, { module: 'admin', action: 'two_factor.codes', entityType: 'User', entityId: u.id, summary: 'Replaced own recovery codes' }, tx);
      return { recoveryCodes: await this.issueCodes(u.id, tx) };
    });
  }

  async disable(u: AuthUser, password: string, code: string) {
    if ((await this.settings.get('security')).requireTwoFactor) throw conflict('Your firm requires two-factor sign-in.');
    const user = await this.confirm(u, password, code);
    if (!user.totpEnabledAt) return;
    await this.db.$transaction(async (tx) => {
      await this.clear(u.id, tx);
      await this.activity.log(u, { module: 'admin', action: 'two_factor.disable', entityType: 'User', entityId: u.id, summary: 'Turned off two-factor sign-in' }, tx);
      await this.tell(user.email, 'was turned off', tx);
    });
  }

  /** For someone who lost both their phone and their codes. The caller checks who may do this. */
  async reset(target: { id: string; email: string }, by: Pick<AuthUser, 'id' | 'ip'> | null) {
    await this.db.$transaction(async (tx) => {
      await this.clear(target.id, tx);
      await tx.session.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'Two-factor sign-in reset' } });
      await this.activity.log(by, { module: 'admin', action: 'two_factor.reset', entityType: 'User', entityId: target.id, summary: `Reset two-factor sign-in for ${target.email}${by ? '' : ' from the server'}` }, tx);
      await this.tell(target.email, 'was reset by an administrator', tx);
    });
  }

  private async clear(userId: string, tx: Tx) {
    await tx.user.update({ where: { id: userId }, data: { totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, failedLogins: 0, lockedUntil: null } });
    await tx.recoveryCode.deleteMany({ where: { userId } });
  }
  private async issueCodes(userId: string, tx: Tx) {
    const codes = Array.from({ length: RECOVERY_CODES }, recoveryCode);
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.recoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: sha256(c) })) });
    return codes.map(grouped);
  }
  private tell(email: string, what: string, tx: Tx) {
    return this.notify.email(email, `Two-factor sign-in ${what}`, `Two-factor sign-in on your account ${what}.\n\nIf you did not expect this, tell your administrator now.`, undefined, tx);
  }
}
