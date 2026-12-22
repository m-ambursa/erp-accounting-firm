# Assumptions and unresolved requirements

## Assumptions made

1. **Firm name.** "AM Ambursa & Co" is taken from the repository name. Name, address and logo are editable in Administration, Firm settings.
2. **Brand.** The "Classix" board supplies colour, type and treatment, not a logo to reuse. See the design analysis.
3. **Books.** The ledger holds the firm's own books. Client books are not kept here.
4. **Currency.** One functional currency (Naira by default). No foreign-currency invoices or revaluation.
5. **VAT** is charged by the firm on fees at the rate configured in tax settings; clients may deduct withholding tax, which is recorded at receipt.
6. **Projects** are workstreams inside an engagement.
7. **Separation of duties.** By default the person who prepares a journal, tax computation, working paper, bill or expense cannot approve it. The journal rule can be relaxed in Settings for a very small team.
8. **Costs.** Engagement profitability uses each employee's hourly cost rate, snapshotted on the time entry.
9. **Email** goes through SMTP. With no SMTP host configured, notifications still appear in the app and emails wait in the queue.

## Needs a decision from the firm

| Question | Current behaviour |
|---|---|
| Are the seeded Nigerian tax rules correct for your clients? | Seeded from general knowledge of the pre-2026 rules and the Nigeria Tax Act 2025. Marked **unverified** until a tax lead confirms each version in Tax, Rules and calendar |
| Do you need books for each client? | Not included; it would add a "book" dimension to accounts, periods and journals |
| Should everyone use two-factor sign-in? | Yes by default, with an authenticator app. It can be made optional in Firm settings. Single sign-on is not included |
| Direct filing with tax authorities or bank feeds? | Not included. Filing references are recorded by hand; bank statements are imported by CSV |
| How long must records be kept? | Nothing is purged automatically |
| Opening balances | Entered as a journal on the go-live date; see the administrator guide |
| Data residency | Depends on where you host PostgreSQL and object storage |
