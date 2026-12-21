import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Require } from '../../core/auth.js';
import { PrismaService } from '../../core/prisma.service.js';

@Injectable()
export class PermissionsService {
  constructor(private readonly db: PrismaService) {}
  list() { return this.db.permission.findMany({ orderBy: [{ module: 'asc' }, { key: 'asc' }] }); }
}
@ApiTags('Permissions') @ApiBearerAuth()
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly permissions: PermissionsService) {}
  @Get() @Require('admin.roles') list() { return this.permissions.list(); }
}
@Module({ controllers: [PermissionsController], providers: [PermissionsService] })
export class PermissionsModule {}
