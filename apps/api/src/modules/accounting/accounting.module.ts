import { Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { accountSchema, accountUpdateSchema, bankAccountSchema, E, fiscalYearSchema, journalSchema, matchSchema, reconcileSchema, reverseSchema, statementImportSchema } from '@ap/shared';
import { z } from 'zod';
import { AuthUser, Me, Require, SignedIn } from '../../core/auth.js';
import { ZBody, ZQuery } from '../../core/http.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { AccountingService, journalQuery } from './accounting.service.js';
import { BankingService } from './banking.service.js';

const Id = () => Param('id', ParseUUIDPipe);
const optionQuery = z.object({ type: z.enum(E.accountType).optional() });

@ApiTags('Accounting') @ApiBearerAuth()
@Controller('accounting')
export class AccountingController {
  constructor(private readonly s: AccountingService, private readonly bank: BankingService) {}
  @Get('accounts') @Require('accounting.read') accounts() { return this.s.accounts(); }
  @Get('accounts/options') @SignedIn() options(@ZQuery(optionQuery) q: z.output<typeof optionQuery>) { return this.s.accountOptions(q.type); }
  @Post('accounts') @Require('accounting.write') createAccount(@Me() u: AuthUser, @ZBody(accountSchema) b: z.output<typeof accountSchema>) { return this.s.createAccount(u, b); }
  @Patch('accounts/:id') @Require('accounting.write') updateAccount(@Me() u: AuthUser, @Id() id: string, @ZBody(accountUpdateSchema) b: z.output<typeof accountUpdateSchema>) { return this.s.updateAccount(u, id, b); }

  @Get('journals') @Require('accounting.read') journals(@ZQuery(journalQuery) q: z.output<typeof journalQuery>) { return this.s.journals(q); }
  @Post('journals') @Require('accounting.write') create(@Me() u: AuthUser, @ZBody(journalSchema) b: z.output<typeof journalSchema>) { return this.s.createJournal(u, b); }
  @Get('journals/:id') @Require('accounting.read') journal(@Id() id: string) { return this.s.journal(id); }
  @Put('journals/:id') @Require('accounting.write') update(@Me() u: AuthUser, @Id() id: string, @ZBody(journalSchema) b: z.output<typeof journalSchema>) { return this.s.updateJournal(u, id, b); }
  @Delete('journals/:id') @Require('accounting.write') remove(@Me() u: AuthUser, @Id() id: string) { return this.s.deleteJournal(u, id); }
  @Post('journals/:id/submit') @HttpCode(200) @Require('accounting.write') submit(@Me() u: AuthUser, @Id() id: string) { return this.s.submitJournal(u, id, true); }
  @Post('journals/:id/return') @HttpCode(200) @Require('accounting.write') back(@Me() u: AuthUser, @Id() id: string) { return this.s.submitJournal(u, id, false); }
  @Post('journals/:id/post') @HttpCode(200) @Require('accounting.post') post(@Me() u: AuthUser, @Id() id: string) { return this.s.postJournal(u, id); }
  @Post('journals/:id/reverse') @HttpCode(200) @Require('accounting.post') reverse(@Me() u: AuthUser, @Id() id: string, @ZBody(reverseSchema) b: z.output<typeof reverseSchema>) { return this.s.reverseJournal(u, id, b); }

  @Get('years') @Require('accounting.read') years() { return this.s.years(); }
  @Post('years') @Require('accounting.periods') createYear(@Me() u: AuthUser, @ZBody(fiscalYearSchema) b: z.output<typeof fiscalYearSchema>) { return this.s.createYear(u, b); }
  @Post('years/:id/close') @HttpCode(200) @Require('accounting.periods') closeYear(@Me() u: AuthUser, @Id() id: string) { return this.s.closeYear(u, id); }
  @Post('periods/:id/close') @HttpCode(200) @Require('accounting.periods') close(@Me() u: AuthUser, @Id() id: string) { return this.s.setPeriod(u, id, true); }
  @Post('periods/:id/reopen') @HttpCode(200) @Require('accounting.periods') reopen(@Me() u: AuthUser, @Id() id: string) { return this.s.setPeriod(u, id, false); }

  @Get('banks') @Require('accounting.read') banks() { return this.bank.list(); }
  @Get('banks/options') @SignedIn() bankOptions() { return this.bank.options(); }
  @Post('banks') @Require('accounting.write') createBank(@Me() u: AuthUser, @ZBody(bankAccountSchema) b: z.output<typeof bankAccountSchema>) { return this.bank.create(u, b); }
  @Get('banks/:id/reconciliation') @Require('accounting.read') workspace(@Id() id: string) { return this.bank.workspace(id); }
  @Post('banks/:id/import') @HttpCode(200) @Require('accounting.reconcile') importLines(@Me() u: AuthUser, @Id() id: string, @ZBody(statementImportSchema) b: z.output<typeof statementImportSchema>) { return this.bank.importLines(u, id, b); }
  @Post('banks/:id/match') @HttpCode(200) @Require('accounting.reconcile') match(@Me() u: AuthUser, @Id() id: string, @ZBody(matchSchema) b: z.output<typeof matchSchema>) { return this.bank.match(u, id, b); }
  @Post('banks/:id/auto-match') @HttpCode(200) @Require('accounting.reconcile') auto(@Me() u: AuthUser, @Id() id: string) { return this.bank.autoMatch(u, id); }
  @Delete('banks/:id/match/:lineId') @Require('accounting.reconcile') unmatch(@Id() id: string, @Param('lineId', ParseUUIDPipe) l: string) { return this.bank.unmatch(id, l); }
  @Post('banks/:id/reconcile') @HttpCode(200) @Require('accounting.reconcile') reconcile(@Me() u: AuthUser, @Id() id: string, @ZBody(reconcileSchema) b: z.output<typeof reconcileSchema>) { return this.bank.reconcile(u, id, b); }
}
@Module({ imports: [LedgerModule], controllers: [AccountingController], providers: [AccountingService, BankingService] })
export class AccountingModule {}
