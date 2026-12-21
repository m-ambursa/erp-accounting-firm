import { Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { commentSchema, engagementSchema, memberSchema, milestoneSchema, projectSchema } from '@ap/shared';
import type { z } from 'zod';
import { AuthUser, Me, Require } from '../../core/auth.js';
import { ZBody, ZQuery } from '../../core/http.js';
import { engagementQuery, EngagementsService } from './engagements.service.js';

const Id = (n = 'id') => Param(n, ParseUUIDPipe);

@ApiTags('Engagements') @ApiBearerAuth()
@Controller('engagements')
export class EngagementsController {
  constructor(private readonly s: EngagementsService) {}
  @Get() @Require('engagements.read') list(@Me() u: AuthUser, @ZQuery(engagementQuery) q: z.output<typeof engagementQuery>) { return this.s.list(u, q); }
  @Get('options') @Require('engagements.read') options(@Me() u: AuthUser) { return this.s.options(u); }
  @Post() @Require('engagements.write') create(@Me() u: AuthUser, @ZBody(engagementSchema) b: z.output<typeof engagementSchema>) { return this.s.create(u, b); }
  @Get(':id') @Require('engagements.read') get(@Me() u: AuthUser, @Id() id: string) { return this.s.get(u, id); }
  @Put(':id') @Require('engagements.write') update(@Me() u: AuthUser, @Id() id: string, @ZBody(engagementSchema) b: z.output<typeof engagementSchema>) { return this.s.update(u, id, b); }
  @Get(':id/profitability') @Require('engagements.read', 'engagements.financials') profit(@Me() u: AuthUser, @Id() id: string) { return this.s.profitability(u, id); }
  @Put(':id/members') @HttpCode(200) @Require('engagements.write') member(@Me() u: AuthUser, @Id() id: string, @ZBody(memberSchema) b: z.output<typeof memberSchema>) { return this.s.setMember(u, id, b); }
  @Delete(':id/members/:userId') @Require('engagements.write') removeMember(@Me() u: AuthUser, @Id() id: string, @Id('userId') m: string) { return this.s.removeMember(u, id, m); }
  @Post(':id/projects') @Require('engagements.write') addProject(@Me() u: AuthUser, @Id() id: string, @ZBody(projectSchema) b: z.output<typeof projectSchema>) { return this.s.saveProject(u, id, b); }
  @Put(':id/projects/:pid') @Require('engagements.write') editProject(@Me() u: AuthUser, @Id() id: string, @Id('pid') p: string, @ZBody(projectSchema) b: z.output<typeof projectSchema>) { return this.s.saveProject(u, id, b, p); }
  @Delete(':id/projects/:pid') @Require('engagements.write') delProject(@Me() u: AuthUser, @Id() id: string, @Id('pid') p: string) { return this.s.removeProject(u, id, p); }
  @Post(':id/milestones') @Require('engagements.write') addMilestone(@Me() u: AuthUser, @Id() id: string, @ZBody(milestoneSchema) b: z.output<typeof milestoneSchema>) { return this.s.addMilestone(u, id, b); }
  @Post(':id/milestones/:mid/toggle') @HttpCode(200) @Require('engagements.write') toggle(@Me() u: AuthUser, @Id() id: string, @Id('mid') m: string) { return this.s.toggleMilestone(u, id, m); }
  @Delete(':id/milestones/:mid') @Require('engagements.write') delMilestone(@Me() u: AuthUser, @Id() id: string, @Id('mid') m: string) { return this.s.removeMilestone(u, id, m); }
  @Get(':id/comments') @Require('engagements.read') comments(@Me() u: AuthUser, @Id() id: string) { return this.s.comments(u, id); }
  @Post(':id/comments') @Require('engagements.read') comment(@Me() u: AuthUser, @Id() id: string, @ZBody(commentSchema) b: z.output<typeof commentSchema>) { return this.s.comment(u, id, b); }
}
@Module({ controllers: [EngagementsController], providers: [EngagementsService], exports: [EngagementsService] })
export class EngagementsModule {}
