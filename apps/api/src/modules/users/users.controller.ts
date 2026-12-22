import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { createUserSchema, listQuery, updateUserSchema, type ListQuery } from '@ap/shared';
import type { z } from 'zod';
import { AuthUser, Me, Require, SignedIn } from '../../core/auth.js';
import { ZBody, ZQuery } from '../../core/http.js';
import { UsersService } from './users.service.js';

@ApiTags('Users') @ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}
  @Get('directory') @SignedIn() directory() { return this.users.directory(); }
  @Get() @Require('admin.users') list(@ZQuery(listQuery) q: ListQuery) { return this.users.list(q); }
  @Post() @Require('admin.users') create(@Me() u: AuthUser, @ZBody(createUserSchema) b: z.output<typeof createUserSchema>) { return this.users.create(u, b); }
  @Patch(':id') @Require('admin.users') update(@Me() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ZBody(updateUserSchema) b: z.output<typeof updateUserSchema>) { return this.users.update(u, id, b); }
  @Post(':id/reset-link') @Require('admin.users') reset(@Me() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.users.resetLink(u, id); }
  @Post(':id/reset-two-factor') @HttpCode(200) @Require('admin.users') resetTwoFactor(@Me() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.users.resetTwoFactor(u, id); }
}
