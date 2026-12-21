import { Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { commentSchema, dateOnly, taskSchema, taskUpdateSchema, timeDecisionSchema, timeEntrySchema } from '@ap/shared';
import { z } from 'zod';
import { AuthUser, Me, Require, SignedIn } from '../../core/auth.js';
import { ZBody, ZQuery } from '../../core/http.js';
import { EngagementsModule } from '../engagements/engagements.module.js';
import { taskQuery, TasksService, timeQuery } from './tasks.service.js';

const Id = () => Param('id', ParseUUIDPipe);
const weekQuery = z.object({ from: dateOnly });

@ApiTags('Tasks') @ApiBearerAuth()
@Controller('tasks')
export class TasksController {
  constructor(private readonly s: TasksService) {}
  @Get() @SignedIn() list(@Me() u: AuthUser, @ZQuery(taskQuery) q: z.output<typeof taskQuery>) { return this.s.list(u, q); }
  @Post() @SignedIn() create(@Me() u: AuthUser, @ZBody(taskSchema) b: z.output<typeof taskSchema>) { return this.s.create(u, b); }
  @Patch(':id') @SignedIn() update(@Me() u: AuthUser, @Id() id: string, @ZBody(taskUpdateSchema) b: z.output<typeof taskUpdateSchema>) { return this.s.update(u, id, b); }
  @Delete(':id') @SignedIn() remove(@Me() u: AuthUser, @Id() id: string) { return this.s.remove(u, id); }
  @Get(':id') @SignedIn() get(@Me() u: AuthUser, @Id() id: string) { return this.s.get(u, id); }
  @Get(':id/comments') @SignedIn() comments(@Me() u: AuthUser, @Id() id: string) { return this.s.comments(u, id); }
  @Post(':id/comments') @SignedIn() comment(@Me() u: AuthUser, @Id() id: string, @ZBody(commentSchema) b: z.output<typeof commentSchema>) { return this.s.comment(u, id, b); }
}
@ApiTags('Timesheets') @ApiBearerAuth()
@Controller('timesheets')
export class TimesheetsController {
  constructor(private readonly s: TasksService) {}
  @Get() @Require('time.own') list(@Me() u: AuthUser, @ZQuery(timeQuery) q: z.output<typeof timeQuery>) { return this.s.time(u, q); }
  @Get('week') @Require('time.own') week(@Me() u: AuthUser, @ZQuery(weekQuery) q: z.output<typeof weekQuery>) { return this.s.week(u, q.from); }
  @Post() @Require('time.own') add(@Me() u: AuthUser, @ZBody(timeEntrySchema) b: z.output<typeof timeEntrySchema>) { return this.s.addTime(u, b); }
  @Post('submit') @HttpCode(200) @Require('time.own') submit(@Me() u: AuthUser) { return this.s.submitTime(u); }
  @Post('decide') @HttpCode(200) @Require('time.approve') decide(@Me() u: AuthUser, @ZBody(timeDecisionSchema) b: z.output<typeof timeDecisionSchema>) { return this.s.decideTime(u, b); }
  @Put(':id') @Require('time.own') edit(@Me() u: AuthUser, @Id() id: string, @ZBody(timeEntrySchema) b: z.output<typeof timeEntrySchema>) { return this.s.editTime(u, id, b); }
  @Delete(':id') @Require('time.own') remove(@Me() u: AuthUser, @Id() id: string) { return this.s.removeTime(u, id); }
}
@Module({ imports: [EngagementsModule], controllers: [TasksController, TimesheetsController], providers: [TasksService] })
export class TasksModule {}
