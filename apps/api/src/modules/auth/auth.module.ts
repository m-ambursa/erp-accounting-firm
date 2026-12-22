import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { TwoFactorService } from './two-factor.service.js';

@Module({ controllers: [AuthController], providers: [AuthService, TwoFactorService], exports: [AuthService, TwoFactorService] })
export class AuthModule {}
