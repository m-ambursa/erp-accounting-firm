import { Controller, Delete, Get, Module, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { roleSchema } from '@ap/shared';
import type { z } from 'zod';
import { AuthUser, Me, Require, RequireAny } from '../../core/auth.js';
import { ZBody } from '../../core/http.js';
import { RolesService } from './roles.service.js';

@ApiTags('Roles') @ApiBearerAuth()
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}
  @Get() @RequireAny('admin.roles', 'admin.users') list() { return this.roles.list(); }
  @Post() @Require('admin.roles') create(@Me() u: AuthUser, @ZBody(roleSchema) b: z.output<typeof roleSchema>) { return this.roles.create(u, b); }
  @Put(':id') @Require('admin.roles') update(@Me() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ZBody(roleSchema) b: z.output<typeof roleSchema>) { return this.roles.update(u, id, b); }
  @Delete(':id') @Require('admin.roles') remove(@Me() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.roles.remove(u, id); }
}
@Module({ controllers: [RolesController], providers: [RolesService] })
export class RolesModule {}
