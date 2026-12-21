import { Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { attendanceSchema, compensationSchema, decisionSchema, employeeSchema, jobTitleSchema, leaveSchema, nameSchema, reviewSchema } from '@ap/shared';
import type { z } from 'zod';
import { AuthUser, Me, Require, SignedIn } from '../../core/auth.js';
import { ZBody, ZQuery } from '../../core/http.js';
import { attendanceQuery, employeeQuery, EmployeesService, leaveQuery } from './employees.service.js';

const Id = (n = 'id') => Param(n, ParseUUIDPipe);

@ApiTags('Employees') @ApiBearerAuth()
@Controller('employees')
export class EmployeesController {
  constructor(private readonly s: EmployeesService) {}
  @Get() @Require('hr.read') list(@ZQuery(employeeQuery) q: z.output<typeof employeeQuery>) { return this.s.list(q); }
  @Post() @Require('hr.write') create(@Me() u: AuthUser, @ZBody(employeeSchema) b: z.output<typeof employeeSchema>) { return this.s.create(u, b); }
  @Get('structure') @Require('hr.read') structure() { return this.s.structure(); }
  @Post('departments') @Require('hr.write') addDept(@ZBody(nameSchema) b: z.output<typeof nameSchema>) { return this.s.addDepartment(b.name); }
  @Delete('departments/:id') @Require('hr.write') delDept(@Id() id: string) { return this.s.removeDepartment(id); }
  @Post('job-titles') @Require('hr.write') addTitle(@ZBody(jobTitleSchema) b: z.output<typeof jobTitleSchema>) { return this.s.addJobTitle(b); }
  @Delete('job-titles/:id') @Require('hr.write') delTitle(@Id() id: string) { return this.s.removeJobTitle(id); }
  @Get('attendance') @Require('hr.read') attendance(@ZQuery(attendanceQuery) q: z.output<typeof attendanceQuery>) { return this.s.attendance(q.date); }
  @Put('attendance') @Require('hr.write') setAttendance(@Me() u: AuthUser, @ZBody(attendanceSchema) b: z.output<typeof attendanceSchema>) { return this.s.setAttendance(u, b); }
  @Get('attendance/me') @SignedIn() myDay(@Me() u: AuthUser) { return this.s.myDay(u); }
  @Post('attendance/clock') @HttpCode(200) @SignedIn() clock(@Me() u: AuthUser) { return this.s.clock(u); }
  @Get(':id') @SignedIn() get(@Me() u: AuthUser, @Id() id: string) { return this.s.get(u, id); }
  @Put(':id') @Require('hr.write') update(@Me() u: AuthUser, @Id() id: string, @ZBody(employeeSchema) b: z.output<typeof employeeSchema>) { return this.s.update(u, id, b); }
  @Get(':id/compensation') @Require('payroll.read') comp(@Me() u: AuthUser, @Id() id: string) { return this.s.compensation(u, id); }
  @Put(':id/compensation') @Require('payroll.run') setComp(@Me() u: AuthUser, @Id() id: string, @ZBody(compensationSchema) b: z.output<typeof compensationSchema>) { return this.s.setCompensation(u, id, b); }
  @Post(':id/onboarding/:itemId/toggle') @HttpCode(200) @Require('hr.write') onboarding(@Id() id: string, @Id('itemId') i: string) { return this.s.toggleOnboarding(id, i); }
  @Post(':id/reviews') @Require('hr.write') review(@Me() u: AuthUser, @Id() id: string, @ZBody(reviewSchema) b: z.output<typeof reviewSchema>) { return this.s.review(u, id, b); }
}
@ApiTags('Leave') @ApiBearerAuth()
@Controller('leave')
export class LeaveController {
  constructor(private readonly s: EmployeesService) {}
  @Get() @SignedIn() list(@Me() u: AuthUser, @ZQuery(leaveQuery) q: z.output<typeof leaveQuery>) { return this.s.leave(u, q); }
  @Post() @SignedIn() request(@Me() u: AuthUser, @ZBody(leaveSchema) b: z.output<typeof leaveSchema>) { return this.s.requestLeave(u, b); }
  @Post(':id/decide') @HttpCode(200) @SignedIn() decide(@Me() u: AuthUser, @Id() id: string, @ZBody(decisionSchema) b: z.output<typeof decisionSchema>) { return this.s.decideLeave(u, id, b); }
  @Post(':id/cancel') @HttpCode(200) @SignedIn() cancel(@Me() u: AuthUser, @Id() id: string) { return this.s.cancelLeave(u, id); }
}
@Module({ controllers: [EmployeesController, LeaveController], providers: [EmployeesService] })
export class EmployeesModule {}
