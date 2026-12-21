import { Controller, Delete, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { announcementSchema, listQuery, preferencesSchema } from '@ap/shared';
import { NOTIFICATION_TYPES, type NotificationType } from '@ap/types';
import { z } from 'zod';
import { ActivityService } from '../../core/activity.service.js';
import { AuthUser, Me, Require, SignedIn } from '../../core/auth.js';
import { dayOrNull, page, paging, today, ZBody, ZQuery } from '../../core/http.js';
import { NotifyService } from '../../core/notify.service.js';
import { PrismaService } from '../../core/prisma.service.js';

const noticeQuery = listQuery.extend({ unread: z.enum(['true', 'false']).optional() });

@Injectable()
export class NotificationsService {
  constructor(private readonly db: PrismaService, private readonly notify: NotifyService, private readonly activity: ActivityService) {}
  async list(u: AuthUser, q: z.output<typeof noticeQuery>) {
    const where = { userId: u.id, ...(q.unread === 'true' ? { readAt: null } : {}) };
    return page(q, this.db.notification.findMany({ where, ...paging(q), orderBy: { createdAt: 'desc' } }), this.db.notification.count({ where }));
  }
  async unread(u: AuthUser) { return { count: await this.db.notification.count({ where: { userId: u.id, readAt: null } }) }; }
  async read(u: AuthUser, id?: string) { await this.db.notification.updateMany({ where: { userId: u.id, id, readAt: null }, data: { readAt: new Date() } }); }

  async preferences(u: AuthUser) {
    const rows = await this.db.notificationPreference.findMany({ where: { userId: u.id } });
    return Object.entries(NOTIFICATION_TYPES).map(([type, label]) => { const r = rows.find((x) => x.type === type); return { type, label, inApp: r?.inApp ?? true, email: r?.email ?? false }; });
  }
  async savePreferences(u: AuthUser, b: z.output<typeof preferencesSchema>) {
    const known = b.preferences.filter((p): p is typeof p & { type: NotificationType } => p.type in NOTIFICATION_TYPES);
    await this.db.$transaction(known.map((p) => this.db.notificationPreference.upsert({ where: { userId_type: { userId: u.id, type: p.type } }, create: { ...p, userId: u.id }, update: { inApp: p.inApp, email: p.email } })));
    return this.preferences(u);
  }

  announcements() {
    return this.db.announcement.findMany({ where: { OR: [{ expiresAt: null }, { expiresAt: { gte: today() } }] }, include: { author: { select: { firstName: true, lastName: true } } }, orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }], take: 50 });
  }
  async announce(u: AuthUser, b: z.output<typeof announcementSchema>) {
    const a = await this.db.announcement.create({ data: { ...b, expiresAt: dayOrNull(b.expiresAt), authorId: u.id } });
    const users = await this.db.user.findMany({ where: { status: 'ACTIVE', id: { not: u.id } }, select: { id: true } });
    await this.notify.send(users.map((x) => x.id), { type: 'announcement', title: b.title, body: b.body.slice(0, 300), link: '/notifications?tab=announcements' });
    return a;
  }
  async removeAnnouncement(u: AuthUser, id: string) {
    const a = await this.db.announcement.delete({ where: { id } });
    await this.activity.log(u, { module: 'admin', action: 'announcement.delete', entityType: 'Announcement', entityId: id, summary: `Removed announcement “${a.title}”` });
  }
}
@ApiTags('Notifications') @ApiBearerAuth()
@Controller()
export class NotificationsController {
  constructor(private readonly s: NotificationsService) {}
  @Get('notifications') @SignedIn() list(@Me() u: AuthUser, @ZQuery(noticeQuery) q: z.output<typeof noticeQuery>) { return this.s.list(u, q); }
  @Get('notifications/unread') @SignedIn() unread(@Me() u: AuthUser) { return this.s.unread(u); }
  @Post('notifications/read-all') @HttpCode(200) @SignedIn() readAll(@Me() u: AuthUser) { return this.s.read(u); }
  @Post('notifications/:id/read') @HttpCode(200) @SignedIn() read(@Me() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.read(u, id); }
  @Get('notifications/preferences') @SignedIn() prefs(@Me() u: AuthUser) { return this.s.preferences(u); }
  @Put('notifications/preferences') @SignedIn() savePrefs(@Me() u: AuthUser, @ZBody(preferencesSchema) b: z.output<typeof preferencesSchema>) { return this.s.savePreferences(u, b); }
  @Get('announcements') @SignedIn() announcements() { return this.s.announcements(); }
  @Post('announcements') @Require('communication.announce') announce(@Me() u: AuthUser, @ZBody(announcementSchema) b: z.output<typeof announcementSchema>) { return this.s.announce(u, b); }
  @Delete('announcements/:id') @Require('communication.announce') remove(@Me() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.removeAnnouncement(u, id); }
}
@Module({ controllers: [NotificationsController], providers: [NotificationsService] })
export class NotificationsModule {}
