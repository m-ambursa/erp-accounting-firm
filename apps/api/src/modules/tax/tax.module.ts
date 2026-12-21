import { Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { assessmentSchema, computationSchema, decisionSchema, filingSchema, generateCalendarSchema, obligationSchema, ruleSetSchema, taxPaymentSchema, taxRecordSchema, taxRecordUpdateSchema } from '@ap/shared';
import type { z } from 'zod';
import { AuthUser, Me, Require } from '../../core/auth.js';
import { ZBody, ZQuery } from '../../core/http.js';
import { taxQuery, TaxService } from './tax.service.js';

const Id = (n = 'id') => Param(n, ParseUUIDPipe);

@ApiTags('Tax') @ApiBearerAuth()
@Controller('tax')
export class TaxController {
  constructor(private readonly s: TaxService) {}
  @Get('records') @Require('tax.read') list(@Me() u: AuthUser, @ZQuery(taxQuery) q: z.output<typeof taxQuery>) { return this.s.list(u, q); }
  @Post('records') @Require('tax.write') create(@Me() u: AuthUser, @ZBody(taxRecordSchema) b: z.output<typeof taxRecordSchema>) { return this.s.create(u, b); }
  @Post('records/generate') @HttpCode(200) @Require('tax.write') generate(@Me() u: AuthUser, @ZBody(generateCalendarSchema) b: z.output<typeof generateCalendarSchema>) { return this.s.generate(u, b); }
  @Get('records/:id') @Require('tax.read') get(@Me() u: AuthUser, @Id() id: string) { return this.s.get(u, id); }
  @Patch('records/:id') @Require('tax.write') update(@Me() u: AuthUser, @Id() id: string, @ZBody(taxRecordUpdateSchema) b: z.output<typeof taxRecordUpdateSchema>) { return this.s.update(u, id, b); }
  @Get('records/:id/rules') @Require('tax.read') ruleFor(@Me() u: AuthUser, @Id() id: string) { return this.s.rulePreview(u, id); }
  @Post('records/:id/computations') @Require('tax.write') compute(@Me() u: AuthUser, @Id() id: string, @ZBody(computationSchema) b: z.output<typeof computationSchema>) { return this.s.compute(u, id, b); }
  @Post('records/:id/computations/:cid/review') @HttpCode(200) @Require('tax.review') review(@Me() u: AuthUser, @Id() id: string, @Id('cid') c: string, @ZBody(decisionSchema) b: z.output<typeof decisionSchema>) { return this.s.review(u, id, c, b); }
  @Get('records/:id/computations/:cid/pdf') @Require('tax.read') worksheet(@Me() u: AuthUser, @Id() id: string, @Id('cid') c: string) { return this.s.worksheet(u, id, c); }
  @Post('records/:id/file') @HttpCode(200) @Require('tax.review') file(@Me() u: AuthUser, @Id() id: string, @ZBody(filingSchema) b: z.output<typeof filingSchema>) { return this.s.file(u, id, b); }
  @Post('records/:id/payments') @Require('tax.write') pay(@Me() u: AuthUser, @Id() id: string, @ZBody(taxPaymentSchema) b: z.output<typeof taxPaymentSchema>) { return this.s.pay(u, id, b); }
  @Post('records/:id/assessments') @Require('tax.write') assess(@Me() u: AuthUser, @Id() id: string, @ZBody(assessmentSchema) b: z.output<typeof assessmentSchema>) { return this.s.assess(u, id, b); }
  @Put('records/:id/assessments/:aid') @Require('tax.write') editAssess(@Me() u: AuthUser, @Id() id: string, @Id('aid') a: string, @ZBody(assessmentSchema) b: z.output<typeof assessmentSchema>) { return this.s.assess(u, id, b, a); }
  @Get('rules') @Require('tax.read') rules() { return this.s.rules(); }
  @Post('rules') @Require('tax.rules') createRule(@Me() u: AuthUser, @ZBody(ruleSetSchema) b: z.output<typeof ruleSetSchema>) { return this.s.createRule(u, b); }
  @Post('rules/:id/activate') @HttpCode(200) @Require('tax.rules') activate(@Me() u: AuthUser, @Id() id: string) { return this.s.activateRule(u, id); }
  @Post('rules/:id/verify') @HttpCode(200) @Require('tax.rules') verify(@Me() u: AuthUser, @Id() id: string) { return this.s.verifyRule(u, id); }
  @Get('obligations') @Require('tax.read') obligations() { return this.s.obligations(); }
  @Post('obligations') @Require('tax.rules') addObligation(@Me() u: AuthUser, @ZBody(obligationSchema) b: z.output<typeof obligationSchema>) { return this.s.saveObligation(u, b); }
  @Put('obligations/:id') @Require('tax.rules') editObligation(@Me() u: AuthUser, @Id() id: string, @ZBody(obligationSchema) b: z.output<typeof obligationSchema>) { return this.s.saveObligation(u, b, id); }
}
@Module({ controllers: [TaxController], providers: [TaxService] })
export class TaxModule {}
