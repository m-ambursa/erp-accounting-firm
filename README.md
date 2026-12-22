# AM Ambursa & Co practice management

One internal system for an accounting and advisory firm: clients, engagements, the firm's own books, billing, tax, audit, people, documents and reporting.

**Next.js · NestJS · PostgreSQL · Redis · TypeScript**

## Try it

You need Node 22, pnpm 10 and Docker.

```sh
docker compose -f infrastructure/compose.dev.yml up -d
cp .env.example .env                  # then fill in JWT_SECRET and ENCRYPTION_KEY, as described in it
pnpm install
pnpm build:packages && pnpm --filter @ap/api build
pnpm db:migrate
pnpm db:seed --demo                   # a fictional firm with a year of activity
pnpm dev                              # http://localhost:3000, API reference at :4000/api/docs
pnpm dev:worker                       # in a second terminal: reminders, email, backups
```

Every demo account uses the password `Demo-Ledger-2026`:

| Sign in as | Role |
|---|---|
| `amina.bello@example.com` | Managing Partner |
| `chinedu.okafor@example.com`, `folake.adeyemi@example.com` | Partner |
| `tunde.balogun@example.com` | Finance Manager |
| `ngozi.eze@example.com` | Senior Accountant |
| `musa.danjuma@example.com`, `blessing.udo@example.com` | Accountant |
| `halima.yusuf@example.com` | Audit Manager |
| `emeka.nwosu@example.com`, `zainab.lawal@example.com` | Auditor |
| `kunle.ogunleye@example.com` | Tax Consultant |
| `grace.effiong@example.com` | HR Manager |
| `yetunde.alabi@example.com` | Administrative Officer |
| `samuel.ekanem@example.com` | Super Administrator |
| `peter.obasi@example.com` | Read-only Auditor |

The demo refuses to load in production unless told to.

Real installations ask everyone to set up two-factor sign-in with an authenticator app. The demo leaves it optional: try it under My account, Security.

## Before real use

The seeded Nigerian tax rules are **unverified**. A tax professional has to check and verify them first. See the [administrator guide](docs/08-administrator-guide.md) and the [security notes](docs/09-security.md).

## Tests

```sh
pnpm test                             # unit, integration and component tests
pnpm test:e2e                         # browser tests, against a running system with demo data
```

Integration tests create and drop their own databases. They need PostgreSQL, Redis and `pg_dump` 16; set `TEST_DATABASE_URL` if yours is not `postgresql://ap:ap@localhost:5432/ap_test`. For the browser tests start the API with `NODE_ENV=test`, or its sign-in limit stops them, and run `pnpm --filter @ap/web exec playwright install chromium` once.

## Documents

1. [Design analysis](docs/01-design-analysis.md)
2. [Architecture](docs/02-architecture.md)
3. [Data model](docs/03-data-model.md)
4. [Roadmap](docs/04-roadmap.md)
5. [Assumptions and open questions](docs/05-assumptions.md)
6. [API](docs/06-api.md)
7. [Deployment, backup and recovery](docs/07-deployment.md)
8. [Administrator setup guide](docs/08-administrator-guide.md)
9. [Security](docs/09-security.md)
