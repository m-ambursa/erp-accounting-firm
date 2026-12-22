# API

Base path `/api/v1`. The full reference is generated from the code: open `/api/docs` (JSON at `/api/docs-json`). It is on in development, and in production only when `SWAGGER_ENABLED=true`.

## Signing in

| Call | Does |
|---|---|
| `POST /auth/login` | Takes `email`, `password` and, when two-factor is on, `code`. Returns a 15-minute access token and sets the refresh cookie |
| `POST /auth/refresh` | Swaps the refresh cookie for a new one and returns a new access token |
| `POST /auth/logout` | Ends the session |
| `POST /auth/two-factor/setup`, `/enable`, `/recovery-codes`, `/disable` | Manage your own two-factor sign-in |
| `GET /auth/me` | The user, their roles and their permissions |

Send the access token as `Authorization: Bearer …`. Calls that use the cookie also need the header `x-requested-with: ap-web`, which another site cannot send. A refresh token works once: presenting an old one ends the whole session. When two tabs refresh together the loser gets `409 REFRESH_RACE` and should try again with the new cookie.

If an account uses two-factor sign-in, the password alone gets `401 TWO_FACTOR_REQUIRED` and nothing else. Send the same request again with `code`. `403 TWO_FACTOR_SETUP_REQUIRED` means the firm requires it and this person has not set it up; only the setup calls work until they do.

## Conventions

- **Success:** `{ "data": …, "meta"?: { page, pageSize, total, pageCount } }`.
- **Failure:** `{ "error": { code, message, details?: [{ path, message }], requestId } }`. Quote the request ID when reporting a problem; it is in the server log.
- **Lists** take `page`, `pageSize` (up to 100), `q` and `sort` (`name`, or `-name` for descending).
- **Money** is a string with two decimals, such as `"215000.00"`. Never parse it into a float to add it up.
- **Dates** are sent as `YYYY-MM-DD`.

| Status | Meaning |
|---|---|
| 401 | No valid session. Refresh, or sign in |
| 403 | Your role lacks the permission |
| 404 | No such record, or it is outside the clients and engagements you may see |
| 409 | The record is not in a state that allows this, for example issuing an issued invoice |
| 422 | A field is wrong; see `details` |
| 429 | Too many requests. Sign-in allows 10 a minute from one address |

## Areas

| Path | Area |
|---|---|
| `/auth`, `/users`, `/roles`, `/permissions` | Identity |
| `/dashboard`, `/reports`, `/search` | Overview |
| `/clients`, `/engagements`, `/tasks`, `/timesheets` | Client work |
| `/invoices`, `/recurring-invoices`, `/payments`, `/credit-notes` | Billing |
| `/accounting`, `/ledger` | Accounts, ledger, journals, periods, banks, statements |
| `/vendors`, `/bills`, `/expenses` | Payables |
| `/tax`, `/audits` | Tax, audit and assurance |
| `/employees`, `/attendance`, `/leave`, `/payroll` | People |
| `/documents`, `/folders` | Documents |
| `/notifications`, `/announcements` | Communication |
| `/settings`, `/automations`, `/backups`, `/audit-logs` | Administration |
