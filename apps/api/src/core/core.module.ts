import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AccessService } from './access.service.js';
import { ActivityService } from './activity.service.js';
import { AccessGuard } from './auth.js';
import { CryptoService } from './crypto.service.js';
import { env } from './env.js';
import { EnvelopeInterceptor, ErrorFilter } from './http.js';
import { NotifyService } from './notify.service.js';
import { PostingService } from './posting.service.js';
import { PrismaService } from './prisma.service.js';
import { SettingsStore } from './settings.store.js';
import { StorageService } from './storage.service.js';

const shared = [PrismaService, AccessService, ActivityService, CryptoService, NotifyService, PostingService, SettingsStore, StorageService];

@Global()
@Module({
  imports: [
    JwtModule.register({ global: true, secret: env.JWT_SECRET, signOptions: { expiresIn: '15m', algorithm: 'HS256' }, verifyOptions: { algorithms: ['HS256'] } }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: env.NODE_ENV === 'test' ? 100_000 : 600 }]),
  ],
  providers: [
    ...shared,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AccessGuard },
    { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
    { provide: APP_FILTER, useClass: ErrorFilter },
  ],
  exports: shared,
})
export class CoreModule {}
