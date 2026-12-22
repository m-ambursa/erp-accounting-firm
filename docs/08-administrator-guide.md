# Administrator setup guide

For the person who sets the system up for the firm. Allow half a day, and have a partner and the tax lead available.

## 1. Sign in and secure your account

Sign in with the email and temporary password printed at installation. You are asked to choose a new password, then to set up two-factor sign-in: scan the picture with an authenticator app on your phone, type the code it shows, and **save the ten recovery codes somewhere other than that phone**. The first account is a Super Administrator: it runs the system and **cannot see client money, payroll or HR records**. That is deliberate.

## 2. Firm settings

Under Administration, Firm settings:

| Tab | Set |
|---|---|
| Firm | Name, address, tax number and logo. These print on invoices and reports |
| Invoices and accounting | Invoice prefix, VAT on new lines, payment instructions, the expense amount that needs a partner, and pension rates |
| Security and backups | Two-factor sign-in for everyone (on by default; leave it on), session length, lockout, backup time and how long to keep backups |
| Connections | Check that email, storage and the queue are working, and send yourself a test |

Set the **currency** now. It cannot change once anything has been posted.

## 3. People

Under Administration, Users, add each person and give them a role. They get a link by email to choose a password; you can also copy it. Anyone holding that link can set the password, so send it only to them. Links work for 72 hours and creating one is logged. At first sign-in they set up two-factor sign-in, so ask them to install an authenticator app beforehand. The Users page shows who has it on.

| Role | For |
|---|---|
| Super Administrator | Running the system. No financial or HR records |
| Managing Partner | Everything except backups |
| Partner | Own engagements, approvals, financial statements |
| Finance Manager | The firm's books, billing, bills and payroll approval |
| Senior Accountant, Accountant | Assigned clients. Accountants prepare entries; seniors can post them |
| Audit Manager, Auditor | Assigned audits. Managers review |
| Tax Consultant | Tax work and tax rules |
| HR Manager | Staff, leave and preparing payroll |
| Administrative Officer | Client records and documents. No financial access |
| Read-only Auditor | Looks at records across the firm and changes nothing |

Change what a role may do under Administration, Roles, or copy one to start your own. You cannot change your own roles, and you cannot give away permissions you lack unless you may manage roles.

**Keep at least two people for every approval.** Nobody can approve what they prepared: journals, bills, expenses, payroll, tax computations, working papers and statements all need a second person. If one is on leave, give a colleague the role beforehand.

Then have HR add each person's staff record (People, Employees) and link it to their login. The line manager set there receives leave requests, and the hourly cost and bill rates drive engagement profitability.

## 4. The books

The Finance Manager does this under Accounting.

1. **Chart of accounts.** Check the seeded accounts. Add what you need and deactivate what you do not. The system accounts used for posting cannot be removed.
2. **Periods.** Create the financial year. Its twelve months open automatically.
3. **Bank accounts.** Add each account and link it to its ledger account.
4. **Unpaid invoices.** Issue each unpaid client invoice again here, so it can be chased and paid. This posts the receivable, but it also posts fee income and VAT that your old books already counted. Step 5 takes those back out.
5. **Opening balances.** Enter one journal, dated the day you start, with every balance from the old trial balance **except client receivables**. In their place, debit fee income with the net total of the invoices you issued again, and debit output VAT with their VAT. Debits then equal credits. Have a second person post it.
6. **Compare** Reports, Trial balance with the old one. Every account should agree, receivables included.

Close each month under Periods after reconciling the bank. Nothing can be posted into a closed month. Reopening one is logged.

## 5. Tax rules: do not skip this

The system comes with Nigerian VAT, withholding tax, company income tax, PAYE and personal income tax rules, before and after the 2025 reform. **They were written from general knowledge, not checked by a tax professional, and are marked unverified.** Until they are verified, every computation says it is an estimate.

Your tax lead should open Tax, Rules and calendar, compare each rule set with current law, and press "Mark as verified". If something is wrong, make a new version and activate it; an active version cannot be edited, and past computations keep the version they used. Check the filing deadlines on the same page.

Computed figures support a review. They are not tax advice, and a return cannot be marked as filed until someone other than its preparer has approved the computation.

## 6. Clients and engagements

Add clients, then an engagement for each piece of work with its team. **The team decides who sees the client.** Without "see all clients", a person sees only clients they manage and engagements they belong to. For audits, add an engagement with the service Audit, then start the audit file from the Audit page.

## 7. Automation

Administration, Automation lists each reminder with an on switch and its timing: tax and engagement deadlines, invoices due and overdue, documents about to expire, pending approvals and the monthly reporting reminder. Two of them can email clients. Check the timing, and that each client has the right billing email, before turning that on.

## 8. Before you go live

- [ ] A tax lead has verified the rules you will use
- [ ] The opening trial balance matches the old system
- [ ] Every approval has two people who can give it
- [ ] A test email arrived
- [ ] A backup was made, copied off the server and restored once ([how](07-deployment.md#recovery))
- [ ] `ENCRYPTION_KEY` is stored away from the server
- [ ] No demo data or demo accounts are present
- [ ] The people responsible have read [the security notes](09-security.md)

## Everyday tasks

| Task | Where |
|---|---|
| Someone leaves | Users, Suspend. They are signed out at once. HR ends their employment separately |
| Someone has a new phone | They use My account, Security, Move to a new phone, with a code from the old phone or a recovery code |
| Someone lost their phone and recovery codes | Make sure it is really them, by phone or in person. Then Users, Reset two-factor. They set it up again at the next sign-in |
| The only administrator lost both | On the server: `docker compose exec api node dist/reset-two-factor.js their@email` |
| Codes are always refused | The phone's clock is wrong: set its time to automatic. If it happens to everyone, check the server's clock |
| Someone is locked out | It clears by itself after the lock time, or send a new password link |
| Who changed this? | Audit log. Open an entry to see the values before and after |
| Strange sign-ins | Audit log, Sign-ins |
| Reminders stopped | Firm settings, Connections. If the queue is down, check the worker and Redis |
| A posted entry is wrong | Open it and press Reverse, then enter it correctly. Posted entries are never edited |
