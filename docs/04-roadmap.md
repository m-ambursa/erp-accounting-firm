# Development roadmap

| Phase | Scope | Exit check |
|---|---|---|
| 1 | Design analysis, architecture, ERD, assumptions | These documents |
| 2 | Schema, migrations, ledger triggers, API foundation | Migrations apply to an empty database |
| 3 | Login, refresh rotation, sessions, RBAC | Auth and authorisation tests |
| 4 | Design system, shell, dashboard | Light and dark render against the references |
| 5 | CRM, engagements, tasks, timesheets | Row-scope tests |
| 6 | Ledger, AR/AP, invoicing, reconciliation, statements | Double-entry and calculation tests |
| 7 | Tax, audit and assurance | Computation and review-separation tests |
| 8 | HR, payroll, documents | HR restriction and file access tests |
| 9 | Reports, automation, backups | Jobs run against Redis |
| 10 | End-to-end tests, security review, Docker, guides | Full suite passes |
