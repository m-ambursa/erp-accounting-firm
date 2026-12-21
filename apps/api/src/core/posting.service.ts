import { Injectable, NotFoundException } from '@nestjs/common';
import { D, isBalanced, type Amount } from '@ap/shared';
import type { JournalType } from '../generated/prisma/enums.js';
import { conflict, invalid } from './http.js';
import type { Tx } from './prisma.service.js';

export interface PostLine { account: { code: string } | { id: string }; debit?: Amount; credit?: Amount; description?: string }
export interface PostInput {
  date: Date; description: string; reference?: string | null; type?: JournalType; sourceType?: string; sourceId?: string; reversalOfId?: string; lines: PostLine[];
}

/** The only way anything reaches the ledger. Always called inside the caller's transaction. */
@Injectable()
export class PostingService {
  /** Gap-free numbering: the row lock is held until the transaction ends. */
  async nextNumber(tx: Tx, key: string, prefix: string, date: Date) {
    const year = date.getUTCFullYear();
    const seq = `${key}-${year}`;
    const [row] = await tx.$queryRaw<{ n: number }[]>`
      INSERT INTO "Sequence" ("key","next") VALUES (${seq}, 2)
      ON CONFLICT ("key") DO UPDATE SET "next" = "Sequence"."next" + 1 RETURNING "next" - 1 AS n`;
    return `${prefix}-${year}-${String(row!.n).padStart(4, '0')}`;
  }

  async openPeriod(tx: Tx, date: Date) {
    const p = await tx.accountingPeriod.findFirst({ where: { startDate: { lte: date }, endDate: { gte: date } } });
    if (!p) throw invalid(`No accounting period covers ${date.toISOString().slice(0, 10)}. Create the financial year first.`);
    if (p.status !== 'OPEN') throw conflict(`${p.name} is closed. Use a date in an open period.`, 'PERIOD_CLOSED');
    return p;
  }

  async post(tx: Tx, userId: string, input: PostInput) {
    const lines = input.lines.map((l) => ({ ...l, debit: D(l.debit ?? 0), credit: D(l.credit ?? 0) })).filter((l) => !l.debit.isZero() || !l.credit.isZero());
    const b = isBalanced(lines);
    if (!b.balanced) throw invalid(`The entry does not balance: debits ${b.debit.toFixed(2)}, credits ${b.credit.toFixed(2)}.`);
    const codes = lines.flatMap((l) => ('code' in l.account ? [l.account.code] : []));
    const ids = lines.flatMap((l) => ('id' in l.account ? [l.account.id] : []));
    const accounts = await tx.account.findMany({ where: { OR: [{ code: { in: codes } }, { id: { in: ids } }] }, include: { _count: { select: { children: true } } } });
    const resolve = (ref: PostLine['account']) => {
      const a = accounts.find((x) => ('code' in ref ? x.code === ref.code : x.id === ref.id));
      if (!a) throw invalid('An account used by this entry does not exist.');
      // A reversal must always be possible, even if the account was retired since.
      if (!input.reversalOfId && !a.isActive) throw invalid(`Account ${a.code} ${a.name} is inactive.`);
      if (!input.reversalOfId && a._count.children > 0) throw invalid(`Account ${a.code} ${a.name} is a heading. Post to one of its sub-accounts.`);
      return a.id;
    };
    const period = await this.openPeriod(tx, input.date);
    const entry = await tx.journalEntry.create({ data: {
      number: await this.nextNumber(tx, 'journal', 'JE', input.date), date: input.date, periodId: period.id, type: input.type ?? 'SYSTEM', description: input.description,
      reference: input.reference ?? null, sourceType: input.sourceType ?? null, sourceId: input.sourceId ?? null, reversalOfId: input.reversalOfId ?? null, createdById: userId,
      lines: { create: lines.map((l, i) => ({ lineNo: i + 1, accountId: resolve(l.account), description: l.description ?? '', debit: l.debit.toFixed(2), credit: l.credit.toFixed(2) })) },
    } });
    return this.finalise(tx, userId, entry.id);
  }

  /** Draft → posted. The database checks balance and period again. */
  finalise(tx: Tx, userId: string, entryId: string) {
    return tx.journalEntry.update({ where: { id: entryId }, data: { status: 'POSTED', postedById: userId, postedAt: new Date() } });
  }

  /** Corrects a posted entry with an equal and opposite one. */
  async reverse(tx: Tx, userId: string, entryId: string, date: Date, reason: string) {
    const e = await tx.journalEntry.findUnique({ where: { id: entryId }, include: { lines: { orderBy: { lineNo: 'asc' } }, reversedBy: true } });
    if (!e) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Journal entry not found.' });
    if (e.status !== 'POSTED') throw conflict('Only posted entries can be reversed.');
    if (e.reversedBy) throw conflict(`${e.number} was already reversed by ${e.reversedBy.number}.`);
    if (e.type === 'REVERSAL') throw conflict('A reversal cannot itself be reversed. Post a new entry instead.');
    if (date < e.date) throw invalid('The reversal cannot be dated before the original entry.');
    return this.post(tx, userId, {
      date, type: 'REVERSAL', description: `Reversal of ${e.number}: ${reason}`, reference: e.number, reversalOfId: e.id, sourceType: e.sourceType ?? undefined, sourceId: e.sourceId ?? undefined,
      lines: e.lines.map((l) => ({ account: { id: l.accountId }, debit: l.credit, credit: l.debit, description: l.description })),
    });
  }
}
