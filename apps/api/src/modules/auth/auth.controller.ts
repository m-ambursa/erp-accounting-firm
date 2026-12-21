import { Controller, Delete, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { changePasswordSchema, forgotSchema, loginSchema, resetSchema } from '@ap/shared';
import type { CookieOptions, Request, Response } from 'express';
import type { z } from 'zod';
import { AuthUser, Me, Public, SignedIn } from '../../core/auth.js';
import { env } from '../../core/env.js';
import { ZBody } from '../../core/http.js';
import { AuthService, type Client } from './auth.service.js';

const COOKIE = 'ap_refresh';
const secure = env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : env.NODE_ENV === 'production';
const cookie: CookieOptions = { httpOnly: true, secure, sameSite: 'strict', path: '/api/v1/auth' };
const client = (r: Request): Client => ({ ip: r.ip ?? null, userAgent: r.headers['user-agent']?.slice(0, 300) ?? null });
const strict = { default: { ttl: 60_000, limit: env.NODE_ENV === 'test' ? 100_000 : 10 } };
/** Browsers cannot add this header across sites without CORS approval, which is never given. */
const sameSite = (r: Request) => { if (r.headers['x-requested-with'] !== 'ap-web') throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Missing request header.' }); };

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  private send(res: Response, s: { accessToken: string; refreshToken: string; expiresAt: Date }) {
    res.cookie(COOKIE, s.refreshToken, { ...cookie, expires: s.expiresAt });
    return { accessToken: s.accessToken };
  }
  private token(req: Request) { return (req.cookies as Record<string, string> | undefined)?.[COOKIE]; }

  @Post('login') @HttpCode(200) @Public() @Throttle(strict)
  async login(@ZBody(loginSchema) b: z.output<typeof loginSchema>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.send(res, await this.auth.login(b.email, b.password, client(req)));
  }
  @Post('refresh') @HttpCode(200) @Public()
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    sameSite(req);
    return this.send(res, await this.auth.refresh(this.token(req), client(req)));
  }
  @Post('logout') @HttpCode(200) @Public()
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    sameSite(req);
    await this.auth.logout(this.token(req));
    res.clearCookie(COOKIE, cookie);
  }
  @Post('forgot-password') @HttpCode(200) @Public() @Throttle(strict)
  async forgot(@ZBody(forgotSchema) b: z.output<typeof forgotSchema>) { await this.auth.forgot(b.email); }
  @Post('reset-password') @HttpCode(200) @Public() @Throttle(strict)
  async reset(@ZBody(resetSchema) b: z.output<typeof resetSchema>, @Req() req: Request) { await this.auth.reset(b.token, b.password, client(req)); }

  @Get('me') @SignedIn(true) @ApiBearerAuth()
  me(@Me() u: AuthUser) { return this.auth.me(u); }
  @Post('change-password') @HttpCode(200) @SignedIn(true) @ApiBearerAuth() @Throttle(strict)
  change(@Me() u: AuthUser, @ZBody(changePasswordSchema) b: z.output<typeof changePasswordSchema>) { return this.auth.changePassword(u, b.currentPassword, b.newPassword); }
  @Get('sessions') @SignedIn() @ApiBearerAuth()
  sessions(@Me() u: AuthUser) { return this.auth.sessions(u); }
  @Delete('sessions/:id') @SignedIn() @ApiBearerAuth()
  revoke(@Me() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.auth.revoke(u, id); }
}
