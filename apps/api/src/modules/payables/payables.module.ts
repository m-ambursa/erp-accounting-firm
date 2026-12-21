import { Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { billPaymentSchema, billSchema, decisionSchema, expenseSchema, listQuery, reverseSchema, vendorSchema } from '@ap/shared';
import type { z } from 'zod';
import { AuthUser, Me, Require } from '../../core/auth.js';
import { ZBody, ZQuery } from '../../core/http.js';
import { billQuery, expenseQuery, PayablesService } from './payables.service.js';

const Id = () => Param('id', ParseUUIDPipe);

@ApiTags('Payables') @ApiBearerAuth()
@Controller()
export class PayablesController {
  constructor(private readonly s: PayablesService) {}
  @Get('vendors') @Require('payables.read') vendors(@ZQuery(listQuery) q: z.output<typeof listQuery>) { return this.s.vendors(q); }
  @Post('vendors') @Require('payables.write') addVendor(@Me() u: AuthUser, @ZBody(vendorSchema) b: z.output<typeof vendorSchema>) { return this.s.saveVendor(u, b); }
  @Put('vendors/:id') @Require('payables.write') editVendor(@Me() u: AuthUser, @Id() id: string, @ZBody(vendorSchema) b: z.output<typeof vendorSchema>) { return this.s.saveVendor(u, b, id); }
  @Get('bills') @Require('payables.read') bills(@ZQuery(billQuery) q: z.output<typeof billQuery>) { return this.s.bills(q); }
  @Get('bills/:id') @Require('payables.read') bill(@Id() id: string) { return this.s.bill(id); }
  @Post('bills') @Require('payables.write') createBill(@Me() u: AuthUser, @ZBody(billSchema) b: z.output<typeof billSchema>) { return this.s.createBill(u, b); }
  @Post('bills/:id/approve') @HttpCode(200) @Require('payables.approve') approve(@Me() u: AuthUser, @Id() id: string) { return this.s.approveBill(u, id); }
  @Post('bills/:id/void') @HttpCode(200) @Require('payables.approve') voidBill(@Me() u: AuthUser, @Id() id: string, @ZBody(reverseSchema) b: z.output<typeof reverseSchema>) { return this.s.voidBill(u, id, b); }
  @Post('bills/:id/payments') @Require('payables.approve') pay(@Me() u: AuthUser, @Id() id: string, @ZBody(billPaymentSchema) b: z.output<typeof billPaymentSchema>) { return this.s.payBill(u, id, b); }
  @Get('expenses') @Require('expenses.submit') expenses(@Me() u: AuthUser, @ZQuery(expenseQuery) q: z.output<typeof expenseQuery>) { return this.s.expenses(u, q); }
  @Post('expenses') @Require('expenses.submit') submit(@Me() u: AuthUser, @ZBody(expenseSchema) b: z.output<typeof expenseSchema>) { return this.s.submitExpense(u, b); }
  @Post('expenses/:id/decide') @HttpCode(200) @Require('expenses.approve') decide(@Me() u: AuthUser, @Id() id: string, @ZBody(decisionSchema) b: z.output<typeof decisionSchema>) { return this.s.decideExpense(u, id, b); }
}
@Module({ controllers: [PayablesController], providers: [PayablesService] })
export class PayablesModule {}
