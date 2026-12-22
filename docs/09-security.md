# Security

## What is in place

| Need | How |
|---|---|
| Passwords | Argon2id. At least 12 characters. An account locks after repeated wrong passwords, and the answer never says whether the email exists |
| Two-factor sign-in | Codes from an authenticator app (TOTP). Required for everyone by default. The password alone creates no session. Each code works once, wrong ones count towards the account lock, and changing the setup needs the password and a code. Secrets are encrypted; the ten recovery codes are stored hashed |
| Sessions | 15-minute access token held in memory. Refresh token in an `HttpOnly`, `SameSite=Strict`, `Secure` cookie, stored hashed, rotated on every use. Reusing an old one ends the session. Every request checks that the session is still live, so signing out or suspending works at once |
| Permissions | Checked in the API on every call from the current role data. Each query is then narrowed to the clients and engagements the person may see. A record out of reach looks the same as one that does not exist |
| Separation of duties | The preparer cannot approve. Enforced by the API, not by hiding buttons |
| Financial history | Database triggers refuse changes to posted entries, unbalanced posting and posting into closed periods |
| Logs | Activity, sign-ins and document access are append-only by trigger |
| Input | One schema validates each request. Prisma sends parameters separately from SQL. CSV exports neutralise formulas. Uploads are checked by content, not by name |
| Files | Never public. Served through the API after an access check, and each view is logged |
| Browser | Content Security Policy with a nonce per page, no framing, HSTS. The API accepts no other origin |
| Encryption in transit | HTTPS from Caddy. Database and Redis traffic stays on a private Docker network |
| Encryption at rest | AES-256-GCM for two-factor secrets, bank details, tax and pension numbers, local files and database backups. Use an encrypted server disk for everything else in the database |
| Limits | 600 requests a minute per address, 10 for sign-in, reset and similar |

## What remains yours

- **Codes can still be phished.** A convincing fake sign-in page can ask for the password and the code together. Teach staff to check the address. Passkeys, which resist this, and single sign-on are not included.
- **Resetting someone's two-factor sign-in is how a stranger would try to get in.** Confirm who is asking, by phone or in person. It is logged and the person is emailed.
- **The database owner can bypass the triggers**, as with any PostgreSQL database. Limit who can reach the server, and keep copies of backups where that person cannot change them.
- **A password link lets whoever creates it set that password.** It does not get past two-factor sign-in, but an administrator who also resets that can take over an account. Both are logged, so have a partner review those entries.
- **Losing `ENCRYPTION_KEY` loses the data under it.** There is no recovery and no key rotation tool.
- **Uploads are not scanned for viruses.** File types are restricted and files are never executed on the server, but staff open them on their own computers.
- **Nothing is deleted automatically.** Decide how long to keep records under the Nigeria Data Protection Act and your professional rules.
- An independent penetration test has not been done.
