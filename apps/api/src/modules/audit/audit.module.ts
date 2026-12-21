import { Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { actionSchema, actionStatusSchema, auditCompleteSchema, auditSchema, auditUpdateSchema, checklistSchema, checklistUpdateSchema, decisionSchema, findingResponseSchema, findingSchema, riskSchema, workingPaperSchema } from '@ap/shared';
import type { z } from 'zod';
import { AuthUser, Me, Require } from '../../core/auth.js';
import { ZBody, ZQuery } from '../../core/http.js';
import { auditQuery, AuditService } from './audit.service.js';

const Id = (n = 'id') => Param(n, ParseUUIDPipe);

@ApiTags('Audits') @ApiBearerAuth()
@Controller('audits')
export class AuditController {
  constructor(private readonly s: AuditService) {}
  @Get() @Require('audit.read') list(@Me() u: AuthUser, @ZQuery(auditQuery) q: z.output<typeof auditQuery>) { return this.s.list(u, q); }
  @Post() @Require('audit.write') create(@Me() u: AuthUser, @ZBody(auditSchema) b: z.output<typeof auditSchema>) { return this.s.create(u, b); }
  @Get(':id') @Require('audit.read') get(@Me() u: AuthUser, @Id() id: string) { return this.s.get(u, id); }
  @Patch(':id') @Require('audit.write') update(@Me() u: AuthUser, @Id() id: string, @ZBody(auditUpdateSchema) b: z.output<typeof auditUpdateSchema>) { return this.s.update(u, id, b); }
  @Post(':id/checklist') @Require('audit.write') addItem(@Me() u: AuthUser, @Id() id: string, @ZBody(checklistSchema) b: z.output<typeof checklistSchema>) { return this.s.addChecklist(u, id, b); }
  @Patch(':id/checklist/:cid') @Require('audit.write') setItem(@Me() u: AuthUser, @Id() id: string, @Id('cid') c: string, @ZBody(checklistUpdateSchema) b: z.output<typeof checklistUpdateSchema>) { return this.s.setChecklist(u, id, c, b); }
  @Post(':id/risks') @Require('audit.write') addRisk(@Me() u: AuthUser, @Id() id: string, @ZBody(riskSchema) b: z.output<typeof riskSchema>) { return this.s.saveRisk(u, id, b); }
  @Put(':id/risks/:rid') @Require('audit.write') editRisk(@Me() u: AuthUser, @Id() id: string, @Id('rid') r: string, @ZBody(riskSchema) b: z.output<typeof riskSchema>) { return this.s.saveRisk(u, id, b, r); }
  @Delete(':id/risks/:rid') @Require('audit.write') delRisk(@Me() u: AuthUser, @Id() id: string, @Id('rid') r: string) { return this.s.removeRisk(u, id, r); }
  @Post(':id/papers') @Require('audit.write') addPaper(@Me() u: AuthUser, @Id() id: string, @ZBody(workingPaperSchema) b: z.output<typeof workingPaperSchema>) { return this.s.savePaper(u, id, b); }
  @Put(':id/papers/:pid') @Require('audit.write') editPaper(@Me() u: AuthUser, @Id() id: string, @Id('pid') p: string, @ZBody(workingPaperSchema) b: z.output<typeof workingPaperSchema>) { return this.s.savePaper(u, id, b, p); }
  @Post(':id/papers/:pid/submit') @HttpCode(200) @Require('audit.write') submitPaper(@Me() u: AuthUser, @Id() id: string, @Id('pid') p: string) { return this.s.submitPaper(u, id, p); }
  @Post(':id/papers/:pid/review') @HttpCode(200) @Require('audit.review') reviewPaper(@Me() u: AuthUser, @Id() id: string, @Id('pid') p: string, @ZBody(decisionSchema) b: z.output<typeof decisionSchema>) { return this.s.reviewPaper(u, id, p, b); }
  @Post(':id/findings') @Require('audit.write') addFinding(@Me() u: AuthUser, @Id() id: string, @ZBody(findingSchema) b: z.output<typeof findingSchema>) { return this.s.addFinding(u, id, b); }
  @Patch(':id/findings/:fid') @Require('audit.write') respond(@Me() u: AuthUser, @Id() id: string, @Id('fid') f: string, @ZBody(findingResponseSchema) b: z.output<typeof findingResponseSchema>) { return this.s.respondFinding(u, id, f, b); }
  @Post(':id/findings/:fid/actions') @Require('audit.write') addAction(@Me() u: AuthUser, @Id() id: string, @Id('fid') f: string, @ZBody(actionSchema) b: z.output<typeof actionSchema>) { return this.s.addAction(u, id, f, b); }
  @Patch(':id/actions/:aid') @Require('audit.write') setAction(@Me() u: AuthUser, @Id() id: string, @Id('aid') a: string, @ZBody(actionStatusSchema) b: z.output<typeof actionStatusSchema>) { return this.s.setAction(u, id, a, b); }
  @Post(':id/complete') @HttpCode(200) @Require('audit.review') complete(@Me() u: AuthUser, @Id() id: string, @ZBody(auditCompleteSchema) b: z.output<typeof auditCompleteSchema>) { return this.s.complete(u, id, b); }
  @Get(':id/management-letter') @Require('audit.read') letter(@Me() u: AuthUser, @Id() id: string) { return this.s.letter(u, id); }
  @Get(':id/completion-report') @Require('audit.read') report(@Me() u: AuthUser, @Id() id: string) { return this.s.report(u, id); }
}
@Module({ controllers: [AuditController], providers: [AuditService] })
export class AuditModule {}
