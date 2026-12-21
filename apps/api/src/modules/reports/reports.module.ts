import { Controller, Get, Module, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { rangeQuery } from '@ap/shared';
import type { z } from 'zod';
import { ActivityService } from '../../core/activity.service.js';
import { AuthUser, Me, RequireAny } from '../../core/auth.js';
import { day, invalid, today, ZQuery } from '../../core/http.js';
import { exportTable } from '../../core/output.js';
import { SettingsStore } from '../../core/settings.store.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { ReportsService } from './reports.service.js';

@ApiTags('Reports') @ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly s: ReportsService, private readonly settings: SettingsStore, private readonly activity: ActivityService) {}
  @Get() @RequireAny('reports.operational', 'reports.financial') list(@Me() u: AuthUser) { return this.s.catalogue(u); }
  @Get(':key') @RequireAny('reports.operational', 'reports.financial')
  async run(@Me() u: AuthUser, @Param('key') key: string, @ZQuery(rangeQuery) q: z.output<typeof rangeQuery>) {
    const to = q.to ? day(q.to) : today();
    const from = q.from ? day(q.from) : new Date(Date.UTC(to.getUTCFullYear(), 0, 1));
    if (from > to) throw invalid('The start date must be on or before the end date.');
    const t = await this.s.run(u, key, { from, to });
    if (q.format === 'json') return t;
    await this.activity.log(u, { module: 'reports', action: 'report.export', entityType: 'Report', entityId: key, summary: `Exported ${t.title} as ${q.format.toUpperCase()}` });
    return exportTable(t, q.format, await this.settings.all());
  }
}
@Module({ imports: [LedgerModule], controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}
