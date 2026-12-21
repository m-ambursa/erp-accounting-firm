# Architecture

Modular monolith: one NestJS process for HTTP, one for background work (same image, different entry point), one Next.js app.

```mermaid
flowchart LR
  B[Browser] -->|HTTPS| P[Caddy: TLS, routing]
  P -->|/| W[Next.js web]
  P -->|/api| A[NestJS API]
  A --> PG[(PostgreSQL)]
  A --> R[(Redis)]
  A --> S[(S3 storage)]
  K[Worker: BullMQ] --> R
  K --> PG
  K --> S
  K --> M[SMTP]
```

## Repository

| Path | Contents |
|---|---|
| `apps/api` | NestJS API, worker, Prisma schema, migrations, seed |
| `apps/web` | Next.js App Router frontend |
| `packages/types` | Permission catalogue, role defaults, enums |
| `packages/shared` | Zod request schemas and money/tax arithmetic used by both apps |
| `packages/config` | Shared TypeScript configuration |
| `infrastructure` | Dockerfiles, Compose, Caddy, backup and restore scripts |

## Decisions

**One schema for validation.** Request DTOs are Zod schemas in `packages/shared`. The API validates with them and derives Swagger from them; the frontend's forms resolve against the same objects.

**One posting service.** Invoices, payments, bills, expenses and payroll never write journal lines. They call `PostingService.post()` inside their own transaction, so a document and its ledger entry commit together or not at all.

**The database is the last line of defence.** Balance, immutability and append-only rules are PostgreSQL triggers and check constraints as well as service checks. A bug or a manual query cannot alter a posted entry.

**Corrections are reversals.** A posted entry is corrected by a linked reversing entry; there is no edit path.

**Authorisation has two layers.** A route guard checks a permission (`invoices.issue`). `AccessService` then narrows rows: without `clients.read_all`, a user sees only clients they manage or whose engagements they are assigned to. Out-of-scope records return 404, not 403.

**Tax rules are data.** Rates and bands live in versioned `TaxRuleSet` rows chosen by effective date. An active version cannot be edited, only superseded. Each computation stores the version, inputs and result, and cannot be filed until someone other than the preparer has reviewed it.

**Money** is `numeric(18,2)` in PostgreSQL, `Decimal` in code and a string in JSON. Floating point is never used for amounts.

## Request path

helmet → rate limit → JWT guard (checks that the session is still live) → permission guard → Zod validation → service (row scope, transaction, activity log) → `{ data, meta }`. Errors are `{ error: { code, message, details, requestId } }`.

## Extracting a service later

Modules talk through injected services, not each other's tables, for the operations that matter (posting, access, storage, notifications, activity). Documents, Notifications and Reports have the fewest inbound dependencies and are the natural first candidates.
