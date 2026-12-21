import { Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { creditNoteSchema, invoiceSchema, listQuery, recurringSchema, reverseSchema } from '@ap/shared';
import type { z } from 'zod';
import { AuthUser, Me, Require } from '../../core/auth.js';
import { ZBody, ZQuery } from '../../core/http.js';
import { SettingsStore } from '../../core/settings.store.js';
import { invoiceQuery, InvoicesService } from './invoices.service.js';

const Id = () => Param('id', ParseUUIDPipe);

@ApiTags('Invoices') @ApiBearerAuth()
@Controller()
export class InvoicesController {
  constructor(private readonly s: InvoicesService, private readonly settings: SettingsStore) {}
  @Get('invoices') @Require('invoices.read') list(@Me() u: AuthUser, @ZQuery(invoiceQuery) q: z.output<typeof invoiceQuery>) { return this.s.list(u, q); }
  @Get('invoices/defaults') @Require('invoices.read') async defaults() { return { taxRate: (await this.settings.get('invoicing')).defaultTaxRate }; }
  @Post('invoices') @Require('invoices.write') create(@Me() u: AuthUser, @ZBody(invoiceSchema) b: z.output<typeof invoiceSchema>) { return this.s.create(u, b); }
  @Get('invoices/:id') @Require('invoices.read') get(@Me() u: AuthUser, @Id() id: string) { return this.s.get(u, id); }
  @Put('invoices/:id') @Require('invoices.write') update(@Me() u: AuthUser, @Id() id: string, @ZBody(invoiceSchema) b: z.output<typeof invoiceSchema>) { return this.s.update(u, id, b); }
  @Delete('invoices/:id') @Require('invoices.write') remove(@Me() u: AuthUser, @Id() id: string) { return this.s.remove(u, id); }
  @Get('invoices/:id/pdf') @Require('invoices.read') pdf(@Me() u: AuthUser, @Id() id: string) { return this.s.pdf(u, id); }
  @Post('invoices/:id/issue') @HttpCode(200) @Require('invoices.issue') issue(@Me() u: AuthUser, @Id() id: string) { return this.s.issue(u, id); }
  @Post('invoices/:id/void') @HttpCode(200) @Require('invoices.issue') void(@Me() u: AuthUser, @Id() id: string, @ZBody(reverseSchema) b: z.output<typeof reverseSchema>) { return this.s.void(u, id, b); }
  @Post('invoices/:id/credit-notes') @Require('invoices.issue') credit(@Me() u: AuthUser, @Id() id: string, @ZBody(creditNoteSchema) b: z.output<typeof creditNoteSchema>) { return this.s.credit(u, id, b); }
  @Get('credit-notes/:id/pdf') @Require('invoices.read') creditPdf(@Me() u: AuthUser, @Id() id: string) { return this.s.creditPdf(u, id); }
  @Get('recurring-invoices') @Require('invoices.read') recurring(@Me() u: AuthUser, @ZQuery(listQuery) q: z.output<typeof listQuery>) { return this.s.recurring(u, q); }
  @Post('recurring-invoices') @Require('invoices.write') addRecurring(@Me() u: AuthUser, @ZBody(recurringSchema) b: z.output<typeof recurringSchema>) { return this.s.saveRecurring(u, b); }
  @Put('recurring-invoices/:id') @Require('invoices.write') editRecurring(@Me() u: AuthUser, @Id() id: string, @ZBody(recurringSchema) b: z.output<typeof recurringSchema>) { return this.s.saveRecurring(u, b, id); }
  @Post('recurring-invoices/:id/toggle') @HttpCode(200) @Require('invoices.write') toggle(@Me() u: AuthUser, @Id() id: string) { return this.s.toggleRecurring(u, id); }
}
@Module({ controllers: [InvoicesController], providers: [InvoicesService], exports: [InvoicesService] })
export class InvoicesModule {}
