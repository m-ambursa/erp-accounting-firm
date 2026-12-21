import { Injectable } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { env } from '../../core/env.js';
import { PrismaService } from '../../core/prisma.service.js';

@Injectable()
export class MailerService {
  readonly configured = !!env.SMTP_HOST;
  private readonly smtp = env.SMTP_HOST ? createTransport({ host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_PORT === 465, requireTLS: env.NODE_ENV === 'production' && env.SMTP_PORT !== 465, auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined }) : null;
  constructor(private readonly db: PrismaService) {}
  send(to: string, subject: string, text: string) { if (!this.smtp) throw new Error('Email is not configured.'); return this.smtp.sendMail({ from: env.SMTP_FROM, to, subject, text }); }
  /** Sends what is queued. A failed message is tried again for a day, then marked failed. */
  async flush() {
    if (!this.smtp) return 0;
    let sent = 0;
    for (const m of await this.db.emailMessage.findMany({ where: { status: 'QUEUED' }, orderBy: { createdAt: 'asc' }, take: 100 })) {
      try {
        await this.send(m.to, m.subject, m.body);
        // Reset links are secrets: the body is dropped once sent.
        await this.db.emailMessage.update({ where: { id: m.id }, data: { status: 'SENT', sentAt: new Date(), error: null, body: '' } });
        sent++;
      } catch (e) {
        const old = Date.now() - m.createdAt.getTime() > 86_400_000;
        await this.db.emailMessage.update({ where: { id: m.id }, data: { error: (e instanceof Error ? e.message : String(e)).slice(0, 500), ...(old ? { status: 'FAILED' as const, body: '' } : {}) } });
      }
    }
    return sent;
  }
}
