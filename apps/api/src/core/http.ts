import {
  BadRequestException, Body, Catch, HttpException, HttpStatus, Injectable, Logger, Query, UnprocessableEntityException,
  type ArgumentsHost, type CallHandler, type ExceptionFilter, type ExecutionContext, type NestInterceptor, type PipeTransform, StreamableFile,
} from '@nestjs/common';
import { ApiBody, ApiQuery } from '@nestjs/swagger';
import type { ApiErrorBody, PageMeta } from '@ap/types';
import type { ListQuery } from '@ap/shared';
import type { Request, Response } from 'express';
import { map } from 'rxjs';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';

// ── validation ──
class ZodPipe<T extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(value: unknown): z.output<T> {
    const r = this.schema.safeParse(value ?? {});
    if (r.success) return r.data;
    throw new UnprocessableEntityException({
      code: 'VALIDATION', message: r.error.issues[0]?.message ?? 'Invalid input',
      details: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
}

type Json = { [k: string]: unknown; properties?: Record<string, Json>; required?: string[] };
function toOpenApi(schema: z.ZodType): Json {
  const json = z.toJSONSchema(schema, { io: 'output', unrepresentable: 'any', target: 'openapi-3.0' }) as Json;
  const visit = (n: unknown): void => {
    if (!n || typeof n !== 'object') return;
    const o = n as Json;
    // A field with a default is optional in a request.
    if (o.required && o.properties) o.required = o.required.filter((k) => !(o.properties?.[k] && 'default' in o.properties[k]));
    if (o.required?.length === 0) delete o.required;
    Object.values(o).forEach(visit);
  };
  visit(json);
  delete json.$schema;
  return json;
}

/** Validates the body with a shared schema and documents it in Swagger. */
export const ZBody = (schema: z.ZodType): ParameterDecorator => (target, key, index) => {
  Body(new ZodPipe(schema))(target, key, index);
  const d = Object.getOwnPropertyDescriptor(target, key!);
  if (d) ApiBody({ schema: toOpenApi(schema) as never })(target, key!, d);
};
export const ZQuery = (schema: z.ZodObject): ParameterDecorator => (target, key, index) => {
  Query(new ZodPipe(schema))(target, key, index);
  const d = Object.getOwnPropertyDescriptor(target, key!);
  if (d) for (const [name, s] of Object.entries(toOpenApi(schema).properties ?? {})) ApiQuery({ name, required: false, schema: s as never })(target, key!, d);
};

// ── lists ──
export interface Page<T> { data: T[]; meta: PageMeta }
export const paging = (q: ListQuery) => ({ skip: (q.page - 1) * q.pageSize, take: q.pageSize });
export async function page<T>(q: ListQuery, rows: PromiseLike<T[]>, count: PromiseLike<number>): Promise<Page<T>> {
  const [data, total] = await Promise.all([rows, count]);
  return { data, meta: { page: q.page, pageSize: q.pageSize, total, pageCount: Math.max(1, Math.ceil(total / q.pageSize)) } };
}
/** Only whitelisted columns can be sorted on. `client.name` sorts on a relation. */
export function orderBy(q: ListQuery, allowed: string[], fallback: Record<string, 'asc' | 'desc'>): never {
  if (!q.sort || !allowed.includes(q.sort)) return fallback as never;
  return q.sort.split('.').reduceRight<unknown>((acc, k) => ({ [k]: acc }), q.order) as never;
}
export const like = (q: string) => ({ contains: q, mode: 'insensitive' as const });
export const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
export const dayOrNull = <T extends string | null | undefined>(s: T) => (s ? day(s) : s) as T extends string ? Date : T extends null ? null : Date | null | undefined;
export const iso = (d: Date) => d.toISOString().slice(0, 10);
/** 5 Jan 2026, for people to read. */
export const readableDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** The stretch to compare with: the same days one or more months earlier when the range starts on the 1st, otherwise the days just before it. */
export function periodBefore(from: Date, to: Date) {
  const DAY = 86_400_000;
  if (from.getUTCDate() !== 1) { const span = to.getTime() - from.getTime() + DAY; return { from: new Date(from.getTime() - span), to: new Date(from.getTime() - DAY) }; }
  const [y, m] = [to.getUTCFullYear(), to.getUTCMonth()], months = (y - from.getUTCFullYear()) * 12 + m - from.getUTCMonth() + 1;
  const last = (month: number) => new Date(Date.UTC(y, month + 1, 0)).getUTCDate();
  const end = to.getUTCDate() === last(m) ? last(m - months) : Math.min(to.getUTCDate(), last(m - months));
  return { from: new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() - months, 1)), to: new Date(Date.UTC(y, m - months, end)) };
}
export const today = () => day(iso(new Date()));

// ── responses and errors ──
@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler) {
    return next.handle().pipe(map((v: unknown) => {
      if (v instanceof StreamableFile) return v;
      if (v && typeof v === 'object' && 'data' in v && 'meta' in v) return v;
      return { data: v ?? null };
    }));
  }
}

export const conflict = (message: string, code = 'CONFLICT') => new HttpException({ code, message }, HttpStatus.CONFLICT);
export const invalid = (message: string) => new BadRequestException({ code: 'INVALID', message });

const databaseText = (e: unknown): string => {
  const seen = new Set<unknown>();
  const parts: string[] = [];
  const walk = (x: unknown): void => {
    if (!x || typeof x !== 'object' || seen.has(x)) return;
    seen.add(x);
    for (const k of ['message', 'originalMessage']) { const m = (x as Record<string, unknown>)[k]; if (typeof m === 'string') parts.push(m); }
    for (const k of ['cause', 'meta', 'driverAdapterError']) walk((x as Record<string, unknown>)[k]);
  };
  walk(e);
  return parts.join('\n');
};
const GUARD = /(Posted journal entry \S+ cannot be changed or deleted|Lines of a posted journal entry cannot be changed|Journal entry \S+ does not balance[^\n"`]*|Accounting period .+? is closed or does not contain the entry date|\w+ is append-only)/;

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Errors');
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const req = host.switchToHttp().getRequest<Request & { id?: string }>();
    let status = 500;
    let code = 'INTERNAL';
    let message = 'Something went wrong on our side. Try again, and quote the request ID if it continues.';
    let details: unknown;
    if (e instanceof HttpException) {
      status = e.getStatus();
      const r = e.getResponse();
      const o = typeof r === 'object' ? (r as { code?: string; message?: string | string[]; details?: unknown }) : { message: r };
      code = o.code ?? HttpStatus[status] ?? 'ERROR';
      message = Array.isArray(o.message) ? o.message.join(', ') : (o.message ?? e.message);
      details = o.details;
      if (status === 429) message = 'Too many requests. Wait a minute and try again.';
    } else {
      const guard = GUARD.exec(databaseText(e));
      if (guard) [status, code, message] = [409, 'LEDGER_RULE', guard[1]!];
      else if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2002') [status, code, message] = [409, 'DUPLICATE', 'A record with these details already exists.'];
        else if (e.code === 'P2025') [status, code, message] = [404, 'NOT_FOUND', 'Not found.'];
        else if (e.code === 'P2003') [status, code, message] = [409, 'IN_USE', 'This record is linked to others, or refers to one that does not exist.'];
        else if (e.code === 'P2034') [status, code, message] = [409, 'CONFLICT', 'Someone else changed this at the same time. Try again.'];
      }
    }
    if (status >= 500) this.log.error({ err: e, requestId: req.id });
    if (res.headersSent) return void res.end();
    const body: ApiErrorBody = { error: { code, message, details, requestId: req.id ? String(req.id) : undefined } };
    res.status(status).json(body);
  }
}
