import type { INestApplicationContext } from '@nestjs/common';
import { D, sum } from '@ap/shared';
import { ActivityService, type Activity } from '../core/activity.service.js';
import { AuthUser, loadPermissions } from '../core/auth.js';
import { day, iso, today } from '../core/http.js';
import { NotifyService } from '../core/notify.service.js';
import { Pdf } from '../core/output.js';
import { PrismaService, type Tx } from '../core/prisma.service.js';
import { SettingsStore, SETTING_DEFAULTS } from '../core/settings.store.js';
import type { Prisma } from '../generated/prisma/client.js';
import { AccountingService } from '../modules/accounting/accounting.service.js';
import { BankingService } from '../modules/accounting/banking.service.js';
import { AuditService } from '../modules/audit/audit.service.js';
import { hashPassword } from '../modules/auth/auth.service.js';
import { AutomationService } from '../modules/automation/automation.service.js';
import { ClientsService } from '../modules/clients/clients.service.js';
import { DocumentsService } from '../modules/documents/documents.service.js';
import { EmployeesService } from '../modules/employees/employees.service.js';
import { EngagementsService } from '../modules/engagements/engagements.service.js';
import { InvoicesService } from '../modules/invoices/invoices.service.js';
import { StatementPackagesService } from '../modules/ledger/ledger.module.js';
import { NotificationsService } from '../modules/notifications/notifications.module.js';
import { PayablesService } from '../modules/payables/payables.service.js';
import { PaymentsService } from '../modules/payments/payments.module.js';
import { PayrollService } from '../modules/payroll/payroll.module.js';
import { TasksService } from '../modules/tasks/tasks.service.js';
import { TaxService } from '../modules/tax/tax.service.js';

export const DEMO_PASSWORD = 'Demo-Ledger-2026';
const DAY = 86_400_000;

/** [key, first, last, role, department, job title, monthly basic, manager] */
const STAFF = [
  ['mp', 'Amina', 'Bello', 'managing_partner', 'Accounting and advisory', 'Managing Partner', 1_450_000, null],
  ['pa', 'Chinedu', 'Okafor', 'partner', 'Audit and assurance', 'Audit Partner', 1_150_000, 'mp'],
  ['pt', 'Folake', 'Adeyemi', 'partner', 'Tax', 'Tax and Advisory Partner', 1_150_000, 'mp'],
  ['fm', 'Tunde', 'Balogun', 'finance_manager', 'Finance', 'Finance Manager', 780_000, 'mp'],
  ['sa', 'Ngozi', 'Eze', 'senior_accountant', 'Accounting and advisory', 'Senior Accountant', 560_000, 'fm'],
  ['ac', 'Musa', 'Danjuma', 'accountant', 'Accounting and advisory', 'Accountant', 340_000, 'sa'],
  ['ac2', 'Blessing', 'Udo', 'accountant', 'Accounting and advisory', 'Accountant', 320_000, 'sa'],
  ['am', 'Halima', 'Yusuf', 'audit_manager', 'Audit and assurance', 'Audit Manager', 690_000, 'pa'],
  ['au', 'Emeka', 'Nwosu', 'auditor', 'Audit and assurance', 'Audit Senior', 420_000, 'am'],
  ['au2', 'Zainab', 'Lawal', 'auditor', 'Audit and assurance', 'Audit Associate', 280_000, 'am'],
  ['tc', 'Kunle', 'Ogunleye', 'tax_consultant', 'Tax', 'Tax Consultant', 480_000, 'pt'],
  ['hr', 'Grace', 'Effiong', 'hr_manager', 'People', 'HR Manager', 520_000, 'mp'],
  ['ao', 'Yetunde', 'Alabi', 'admin_officer', 'Administration', 'Administrative Officer', 240_000, 'hr'],
  ['it', 'Samuel', 'Ekanem', 'super_admin', 'Administration', 'IT Administrator', 390_000, 'mp'],
] as const;
type Who = (typeof STAFF)[number][0];

/** [key, name, industry, city, state, tier, manager, year end, withholds tax] */
const COMPANIES = [
  ['zuma', 'Zuma Rock Foods Ltd', 'Food processing', 'Abuja', 'FCT', 'KEY', 'pa', 12, true],
  ['crest', 'Lagoon Crest Hotels Ltd', 'Hospitality', 'Lagos', 'Lagos', 'KEY', 'pt', 12, true],
  ['delta', 'Delta Breeze Logistics Ltd', 'Transport and logistics', 'Warri', 'Delta', 'PRIORITY', 'pa', 6, true],
  ['harm', 'Harmattan Energy Services Ltd', 'Oil and gas services', 'Port Harcourt', 'Rivers', 'KEY', 'pa', 12, true],
  ['palm', 'Palmgrove Microfinance Ltd', 'Financial services', 'Ibadan', 'Oyo', 'PRIORITY', 'pa', 12, true],
  ['sahel', 'Sahel Loom Textiles Ltd', 'Manufacturing', 'Kano', 'Kano', 'PRIORITY', 'pt', 3, false],
  ['blue', 'Bluewater Pharmacy Ltd', 'Healthcare retail', 'Lagos', 'Lagos', 'STANDARD', 'sa', 12, false],
  ['iroko', 'Iroko Byte Software Ltd', 'Technology', 'Lagos', 'Lagos', 'PRIORITY', 'pt', 12, true],
  ['obudu', 'Obudu Hill Farms Ltd', 'Agriculture', 'Calabar', 'Cross River', 'STANDARD', 'sa', 9, false],
  ['north', 'Northgate Learning Ltd', 'Education', 'Kaduna', 'Kaduna', 'STANDARD', 'sa', 8, false],
  ['coral', 'Coral Bay Properties Ltd', 'Real estate', 'Lagos', 'Lagos', 'PRIORITY', 'pt', 12, true],
] as const;

/** [client, name, service, partner, monthly or one-off fee, start months ago, length, team, billed monthly] */
const WORK: [string, string, 'AUDIT' | 'TAX' | 'BOOKKEEPING' | 'ADVISORY' | 'PAYROLL', Who, number, number, number, Who[], boolean][] = [
  ['zuma', 'Statutory audit', 'AUDIT', 'pa', 14_500_000, 3, 5, ['am', 'au', 'au2'], false],
  ['harm', 'Statutory audit', 'AUDIT', 'pa', 18_000_000, 2, 5, ['am', 'au'], false],
  ['palm', 'Statutory audit', 'AUDIT', 'pa', 11_200_000, 10, 5, ['am', 'au', 'au2'], false],
  ['zuma', 'Tax compliance retainer', 'TAX', 'pt', 2_400_000, 11, 13, ['tc'], true],
  ['crest', 'Outsourced bookkeeping', 'BOOKKEEPING', 'pt', 4_100_000, 11, 14, ['sa', 'ac'], true],
  ['crest', 'Expansion feasibility study', 'ADVISORY', 'pt', 9_800_000, 6, 4, ['sa', 'ac2'], false],
  ['delta', 'Monthly management accounts', 'BOOKKEEPING', 'pa', 3_200_000, 10, 13, ['sa', 'ac2'], true],
  ['harm', 'Tax compliance retainer', 'TAX', 'pt', 4_600_000, 11, 14, ['tc'], true],
  ['sahel', 'Payroll administration', 'PAYROLL', 'pt', 1_800_000, 9, 12, ['ac'], true],
  ['blue', 'Bookkeeping and VAT', 'BOOKKEEPING', 'pt', 1_500_000, 8, 12, ['sa', 'ac'], true],
  ['iroko', 'Fundraising due diligence', 'ADVISORY', 'pt', 12_600_000, 4, 5, ['sa', 'ac2'], false],
  ['iroko', 'Tax compliance retainer', 'TAX', 'pt', 2_050_000, 7, 12, ['tc'], true],
  ['obudu', 'Grant reporting support', 'ADVISORY', 'pt', 4_400_000, 5, 3, ['ac'], false],
  ['north', 'Annual accounts preparation', 'BOOKKEEPING', 'pa', 5_200_000, 3, 4, ['sa', 'ac2'], false],
  ['coral', 'Property tax restructuring', 'TAX', 'pt', 7_500_000, 2, 4, ['tc'], false],
];

export async function seedDemo(app: INestApplicationContext) {
  const db = app.get(PrismaService);
  const [clients, engagements, tasks, accounting, banking, invoices, payments, payables, payroll, employees, tax, audits, documents, packages, settings, notify, notices, activity, automation] =
    [app.get(ClientsService), app.get(EngagementsService), app.get(TasksService), app.get(AccountingService), app.get(BankingService), app.get(InvoicesService), app.get(PaymentsService), app.get(PayablesService), app.get(PayrollService), app.get(EmployeesService), app.get(TaxService), app.get(AuditService), app.get(DocumentsService), app.get(StatementPackagesService), app.get(SettingsStore), app.get(NotifyService), app.get(NotificationsService), app.get(ActivityService), app.get(AutomationService)];

  // Everything below runs through the real services. Only the clock on the activity log is set back, and a year of approval notices is held.
  let clock = new Date();
  activity.log = async (user, a: Activity, tx: Tx = db) => { await tx.activityLog.create({ data: { userId: user?.id ?? null, module: a.module, action: a.action, entityType: a.entityType, entityId: a.entityId ?? null, clientId: a.clientId ?? null, summary: a.summary, changes: a.changes as Prisma.InputJsonValue | undefined, createdAt: clock > new Date() ? new Date() : clock } }); };
  const send = notify.send.bind(notify);
  notify.send = async () => 0;

  let seed = 20_260;
  const rnd = () => { seed = (seed * 16_807) % 2_147_483_647; return seed / 2_147_483_647; };
  const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)]!;
  const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));

  const T = today();
  const month = (ago: number, d = 1) => new Date(Date.UTC(T.getUTCFullYear(), T.getUTCMonth() - ago, d));
  const monthEnd = (ago: number) => new Date(Date.UTC(T.getUTCFullYear(), T.getUTCMonth() - ago + 1, 0));
  const plus = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
  const past = (d: Date) => (d > T ? T : d);
  const on = (d: Date) => { clock = new Date(d.getTime() + between(8, 17) * 3_600_000 + between(0, 59) * 60_000); return iso(d); };
  const workday = (d: Date) => { const w = d.getUTCDay(); return w === 6 ? plus(d, -1) : w === 0 ? plus(d, -2) : d; };

  // ── firm, people ──
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const roles = new Map((await db.role.findMany()).map((r) => [r.key, r.id]));
  const u = {} as Record<Who | 'ro', AuthUser>;
  for (const [key, first, last, role] of [...STAFF, ['ro', 'Peter', 'Obasi', 'readonly_auditor'] as const]) {
    const x = await db.user.create({ data: { email: `${first}.${last}@example.com`.toLowerCase(), firstName: first, lastName: last, passwordHash, roles: { create: { roleId: roles.get(role)! } } } });
    u[key] = new AuthUser(x.id, null, `${first} ${last}`, await loadPermissions(db, x.id));
  }
  await settings.set('firm', { ...SETTING_DEFAULTS.firm, address: '14 Example Crescent, Wuse 2, Abuja', email: 'accounts@example.com', phone: '+234 000 000 0000', website: 'www.example.com' }, u.it.id);
  // The demo passwords are public, so a second factor would protect nothing here.
  await settings.set('security', { ...SETTING_DEFAULTS.security, requireTwoFactor: false }, u.it.id);
  await settings.set('invoicing', { ...SETTING_DEFAULTS.invoicing, paymentInstructions: 'Pay by bank transfer to Demo Bank, account 0000000000, and quote the invoice number.', footer: 'Thank you for your business.' }, u.it.id);

  for (const y of [...new Set([month(11).getUTCFullYear(), T.getUTCFullYear()])]) if (!(await db.fiscalYear.count({ where: { startDate: day(`${y}-01-01`) } }))) { on(month(11)); await accounting.createYear(u.fm, { name: `FY ${y}`, startDate: `${y}-01-01` }); }

  const departments = new Map((await db.department.findMany()).map((d) => [d.name, d.id]));
  const staffId = {} as Record<Who, string>;
  for (const [key, first, last, , dept, title, basic, manager] of STAFF) {
    const job = await db.jobTitle.create({ data: { name: title, departmentId: departments.get(dept) } }).catch(() => db.jobTitle.findUniqueOrThrow({ where: { name: title } }));
    on(month(11, 2));
    const e = await employees.create(u.hr, { firstName: first, lastName: last, email: `${first}.${last}@example.com`.toLowerCase(), phone: `+234 80${between(10, 99)} 000 ${between(1000, 9999)}`, address: null, userId: u[key].id, departmentId: departments.get(dept)!, jobTitleId: job.id, managerId: manager ? staffId[manager] : null, employmentType: 'FULL_TIME', status: 'ACTIVE', hireDate: iso(month(between(14, 80), between(1, 28))), exitDate: null, annualLeaveDays: 22 });
    staffId[key] = e.id;
    await employees.setCompensation(u.hr, e.id, { basicSalary: basic, allowances: Math.round(basic * 0.25), annualRent: Math.round(basic * 1.6), hourlyCost: Math.round((basic * 1.4) / 160 / 50) * 50, bankDetails: `Demo Bank 00000000${String(between(10, 99))}`, taxId: null });
  }
  const intern = await employees.create(u.hr, { firstName: 'Ifeoma', lastName: 'Okoro', email: 'ifeoma.okoro@example.com', phone: null, address: null, userId: null, departmentId: departments.get('Audit and assurance')!, jobTitleId: null, managerId: staffId.am, employmentType: 'INTERN', status: 'ONBOARDING', hireDate: iso(plus(T, -6)), exitDate: null, annualLeaveDays: 10 });
  const steps = await db.onboardingItem.findMany({ where: { employeeId: intern.id }, take: 2 });
  for (const s of steps) await employees.toggleOnboarding(intern.id, s.id);

  // ── clients ──
  const clientId: Record<string, string> = {};
  const withholds = new Set<string>();
  const contact = ['Ada Nnamdi', 'Bashir Umar', 'Chioma Ike', 'David Etim', 'Efe Omoruyi', 'Fatima Garba', 'Gideon Bassey', 'Hadiza Sani', 'Ikenna Obi', 'Joy Akpan', 'Kemi Bankole'];
  for (const [i, [key, name, industry, city, state, tier, manager, yearEnd, wht]] of COMPANIES.entries()) {
    const slug = name.split(' ')[0]!.toLowerCase();
    on(month(11, 3 + i));
    const c = await clients.create(u.mp, { type: 'CORPORATE', name, status: 'ACTIVE', tier, industry, email: `info@${slug}.example.com`, phone: `+234 90${between(10, 99)} 000 ${between(1000, 9999)}`, address: `${between(2, 90)} Example Road`, city, state, registrationNumber: `RC ${between(100000, 999999)}`, incorporationDate: iso(month(between(40, 240))), tin: `${between(10000000, 99999999)}-0001`, vatNumber: null, taxOffice: `${state} Large Tax Office`, yearEndMonth: yearEnd, billingEmail: `accounts@${slug}.example.com`, billingAddress: null, paymentTermsDays: 30, relationshipManagerId: u[manager].id });
    clientId[key] = c.id;
    if (wht) withholds.add(key);
    await clients.saveContact(u.mp, c.id, { name: contact[i]!, position: 'Finance Director', email: `finance@${slug}.example.com`, phone: `+234 70${between(10, 99)} 000 ${between(1000, 9999)}`, isPrimary: true });
  }
  for (const [key, name, city] of [['umeh', 'Dr Adaeze Umeh', 'Enugu'], ['tanko', 'Garba Tanko', 'Abuja']] as const) {
    on(month(8, 5));
    clientId[key] = (await clients.create(u.mp, { type: 'INDIVIDUAL', name, status: 'ACTIVE', tier: 'STANDARD', industry: null, email: `${key}@example.com`, phone: null, address: `${between(2, 90)} Example Close`, city, state: null, registrationNumber: null, incorporationDate: null, tin: `${between(10000000, 99999999)}`, vatNumber: null, taxOffice: null, yearEndMonth: null, billingEmail: null, billingAddress: null, paymentTermsDays: 14, relationshipManagerId: u.tc.id })).id;
  }
  on(plus(T, -9));
  clientId.kestrel = (await clients.create(u.ao, { type: 'CORPORATE', name: 'Kestrel Media Ltd', status: 'PROSPECT', tier: 'STANDARD', industry: 'Media', email: 'hello@kestrel.example.com', phone: null, address: null, city: 'Lagos', state: 'Lagos', registrationNumber: null, incorporationDate: null, tin: null, vatNumber: null, taxOffice: null, yearEndMonth: 12, billingEmail: null, billingAddress: null, paymentTermsDays: 30, relationshipManagerId: u.pt.id })).id;
  const talk = [['MEETING', 'Year-end planning meeting', 'Agreed the timetable, the information request list and a single point of contact.'], ['CALL', 'Query on supplier statements', 'Client to send reconciled statements for the five largest suppliers.'], ['EMAIL', 'Information request sent', 'Requested bank confirmations, the fixed asset register and the payroll summary.']] as const;
  for (const key of ['zuma', 'crest', 'harm', 'iroko', 'coral']) for (const [i, [type, subject, body]] of talk.entries()) { const d = plus(T, -4 - i * 17 - between(0, 6)); on(d); await clients.addCommunication(u.mp, clientId[key]!, { type, subject, body, occurredAt: iso(d) }); }
  await clients.addNote(u.pt, clientId.crest!, 'Prefers calls before noon. The board meets on the last Thursday of each month.');
  await clients.addNote(u.pa, clientId.harm!, 'New finance director joined this quarter. Confirm signatories before sending bank letters.');

  // ── opening position ──
  const acct = new Map((await db.account.findMany()).map((a) => [a.code, a.id]));
  const journal = async (d: Date, description: string, lines: [string, number, number][], type: 'GENERAL' | 'ADJUSTING' = 'GENERAL', post = true) => {
    on(d);
    const j = await accounting.createJournal(u.sa, { date: iso(d), description, reference: null, type, lines: lines.map(([code, debit, credit]) => ({ accountId: acct.get(code)!, description: '', debit, credit })) });
    await accounting.submitJournal(u.sa, j.id, true);
    if (post) await accounting.postJournal(u.fm, j.id);
    return j;
  };
  const start = month(11);
  await journal(start, 'Opening balances', [['1010', 38_400_000, 0], ['1020', 9_600_000, 0], ['1030', 250_000, 0], ['1300', 4_500_000, 0], ['1510', 12_000_000, 0], ['1520', 9_800_000, 0], ['1530', 18_500_000, 0], ['1590', 0, 11_300_000], ['2510', 0, 15_000_000], ['3100', 0, 50_000_000], ['3200', 0, 16_750_000]]);
  on(start);
  const bank = await banking.create(u.fm, { accountId: acct.get('1010')!, bankName: 'Demo Bank', accountName: 'Main operating account', accountNumber: '0000000001' });
  const bankTax = await banking.create(u.fm, { accountId: acct.get('1020')!, bankName: 'Example Trust Bank', accountName: 'Tax and payroll account', accountNumber: '0000000002' });

  // ── engagements ──
  const bill: Partial<Record<Who, number>> = { mp: 45_000, pa: 36_000, pt: 36_000, am: 21_000, sa: 16_000, tc: 15_000, au: 12_000, ac: 9_000, ac2: 9_000, au2: 7_500 };
  const work: { id: string; client: string; name: string; service: string; partner: Who; fee: number; from: Date; to: Date; team: Who[]; monthly: boolean; done: boolean }[] = [];
  for (const [client, label, service, partner, fee, ago, length, team, monthly] of WORK) {
    const from = month(ago, 1), to = monthEnd(ago - length + 1);
    const done = to < T;
    const total = monthly ? fee * length : fee;
    const name = `${label} ${(service === 'AUDIT' ? month(ago + 6) : to).getUTCFullYear()}`;
    on(from);
    const e = await engagements.create(u[partner], { clientId: clientId[client]!, name, serviceType: service, status: done ? 'COMPLETED' : 'ACTIVE', description: `${label} for the client, delivered under the signed engagement letter.`, partnerId: u[partner].id, startDate: iso(from), endDate: iso(to), budgetHours: Math.round(total / 38_000), budgetCost: Math.round((total * 0.45) / 10_000) * 10_000, feeAmount: total });
    for (const m of team) await engagements.setMember(u[partner], e.id, { userId: u[m].id, roleTitle: STAFF.find((s) => s[0] === m)![5], billRate: bill[m] ?? 0 });
    const mid = new Date((from.getTime() + to.getTime()) / 2);
    for (const [n, d] of [['Planning complete', plus(from, 14)], [service === 'AUDIT' ? 'Fieldwork complete' : 'Mid-point review', day(iso(mid))], ['Final deliverable issued', plus(to, -5)]] as const) {
      const m = await engagements.addMilestone(u[partner], e.id, { name: n, dueDate: iso(d) });
      if (d < plus(T, -3)) await engagements.toggleMilestone(u[partner], e.id, m.id);
    }
    if (service === 'AUDIT' || service === 'ADVISORY') for (const [n, a, b] of [['Planning and information gathering', from, plus(from, 25)], ['Delivery', plus(from, 26), to]] as const) await engagements.saveProject(u[partner], e.id, { name: n, status: b < T ? 'COMPLETED' : a > T ? 'PLANNED' : 'ACTIVE', startDate: iso(a), endDate: iso(b) });
    work.push({ id: e.id, client, name, service, partner, fee, from, to, team, monthly, done });
  }

  // Clients joined shortly before their first engagement.
  for (const [i, key] of Object.keys(clientId).entries()) {
    const first = work.filter((w) => w.client === key).map((w) => w.from.getTime()).sort((a, b) => a - b)[0];
    await db.client.update({ where: { id: clientId[key]! }, data: { createdAt: key === 'kestrel' ? plus(T, -9) : first ? new Date(Math.max(first - (3 + i) * DAY, start.getTime() + i * DAY)) : month(8, 5) } });
  }

  // ── tasks ──
  const TASKS: Record<string, string[]> = {
    AUDIT: ['Send bank confirmation letters', 'Test revenue cut-off', 'Review fixed asset register', 'Inventory count attendance', 'Vouch payroll to contracts', 'Draft management letter'],
    TAX: ['Prepare monthly VAT schedule', 'Reconcile withholding tax credit notes', 'Review PAYE remittance', 'Update tax computation workings'],
    BOOKKEEPING: ['Post supplier invoices', 'Reconcile main bank account', 'Prepare monthly management pack', 'Chase missing receipts'],
    ADVISORY: ['Build financial model', 'Interview department heads', 'Draft findings report', 'Prepare board presentation'],
    PAYROLL: ['Update starters and leavers', 'Run payroll checks', 'Send payslips'],
  };
  for (const w of work) for (const [i, title] of TASKS[w.service]!.entries()) {
    const due = w.done ? plus(w.from, 20 + i * 14) : plus(T, [-3, 2, 6, 11, 18, 27][i]! + between(-2, 2));
    const status = w.done || (i === 0 && rnd() < 0.6) ? 'DONE' : (['IN_REVIEW', 'IN_PROGRESS', 'TODO', 'TODO', 'TODO', 'TODO'] as const)[i]!;
    const lead = w.partner;
    on(past(plus(due, -between(8, 20))));
    const t = await tasks.create(u[lead], { title, description: '', engagementId: w.id, projectId: null, assigneeId: u[w.team[i % w.team.length]!].id, priority: pick(['LOW', 'MEDIUM', 'MEDIUM', 'HIGH', 'HIGH', 'URGENT']), status: 'TODO', dueDate: iso(due), estimatedHours: between(2, 16) });
    if (status !== 'TODO') { on(past(plus(due, -between(1, 4)))); await tasks.update(u[lead], t.id, { status }); if (status === 'DONE') await db.task.update({ where: { id: t.id }, data: { completedAt: clock } }); }
    if (i === 1 && !w.done) await tasks.comment(u[lead], t.id, { body: `@${u[w.team[1 % w.team.length]!].name} please start with the largest items and note any exceptions here.`, mentions: [u[w.team[1 % w.team.length]!].id] });
  }
  for (const w of work.filter((x) => !x.done).slice(0, 6)) { await engagements.comment(u[w.partner], w.id, { body: 'The client has confirmed the timetable. Please flag anything outstanding before Friday.', mentions: [] }); await engagements.comment(u[w.team[0]!], w.id, { body: 'Noted. The information request list went out this morning.', mentions: [] }); }

  // ── time: about 11 months, approved except for the current weeks ──
  const NOTES: Record<string, string[]> = { AUDIT: ['Substantive testing', 'Planning and risk assessment', 'Working paper preparation'], TAX: ['VAT schedule', 'Tax computation', 'Correspondence with tax office'], BOOKKEEPING: ['Posting and reconciliation', 'Month-end close', 'Management accounts'], ADVISORY: ['Financial modelling', 'Client interviews', 'Report drafting'], PAYROLL: ['Payroll processing', 'Payslip queries'] };
  const time: Prisma.TimeEntryCreateManyInput[] = [];
  for (let d = start; d <= T; d = plus(d, 1)) {
    if ([0, 6].includes(d.getUTCDay())) continue;
    for (const [key, , , , , , basic] of STAFF) {
      const mine = work.filter((w) => (w.team.includes(key) || (w.partner === key && rnd() < 0.35)) && w.from <= d && w.to >= d);
      if (!mine.length || rnd() < 0.18) continue;
      const w = pick(mine);
      const age = (T.getTime() - d.getTime()) / DAY;
      time.push({ userId: u[key].id, engagementId: w.id, date: d, hours: pick([3, 4, 5, 6, 6.5, 7, 7.5]), billable: true, description: pick(NOTES[w.service]!), billRate: bill[key] ?? 0, costRate: Math.round((basic * 1.4) / 160 / 50) * 50, status: age > 12 ? 'APPROVED' : age > 4 ? 'SUBMITTED' : 'DRAFT', approvedById: age > 12 ? u[w.partner].id : null });
      if (rnd() < 0.25) time.push({ userId: u[key].id, date: d, hours: pick([1, 1.5, 2]), billable: false, description: pick(['Internal meeting', 'Training', 'Practice administration']), billRate: 0, costRate: Math.round((basic * 1.4) / 160 / 50) * 50, status: age > 12 ? 'APPROVED' : age > 4 ? 'SUBMITTED' : 'DRAFT', approvedById: age > 12 ? u.mp.id : null });
    }
  }
  await db.timeEntry.createMany({ data: time });
  // Budgets follow the work, so some engagements run over and some under.
  for (const w of work) {
    const mine = time.filter((t) => t.engagementId === w.id);
    const elapsed = w.done ? 1 : Math.max(0.1, (T.getTime() - w.from.getTime()) / (w.to.getTime() - w.from.getTime()));
    const f = (0.88 + rnd() * 0.34) / elapsed;
    await db.engagement.update({ where: { id: w.id }, data: { budgetHours: Math.round((sum(mine.map((t) => t.hours as number)).toNumber() * f) / 10) * 10, budgetCost: Math.round((mine.reduce((a, t) => a + (t.hours as number) * (t.costRate as number), 0) * f) / 50_000) * 50_000 } });
  }

  // ── money, in date order ──
  const jobs: { at: Date; run: () => Promise<unknown> }[] = [];
  const at = (d: Date, run: () => Promise<unknown>) => { if (d <= T) jobs.push({ at: d, run }); };
  const raise = (w: (typeof work)[number], d: Date, fee: number, text: string) => at(d, async () => {
    const inv = await invoices.create(u.sa.can('clients.read_all') ? u.sa : u.fm, { clientId: clientId[w.client]!, engagementId: w.id, issueDate: iso(d), dueDate: iso(plus(d, 30)), notes: '', items: [{ description: text, quantity: 1, unitPrice: fee, discountPct: w.client === 'zuma' && w.monthly ? 5 : 0, taxRate: 7.5 }], timeEntryIds: [] });
    if (d > plus(T, -5) && rnd() < 0.6) return; // some recent ones stay drafts
    await invoices.issue(u.fm, inv.id);
    const slow = ['sahel', 'obudu'].includes(w.client);
    const paidOn = workday(plus(d, slow ? between(38, 75) : between(12, 40)));
    const net = D(inv.subtotal).minus(D(inv.discountTotal));
    const wht = withholds.has(w.client) ? net.times(0.05).toDecimalPlaces(2) : D(0);
    const share = rnd() < 0.12 ? 0.5 : 1;
    at(paidOn, async () => {
      const b = await db.invoice.findUniqueOrThrow({ where: { id: inv.id } });
      const cash = D(b.balance).minus(wht).times(share).toDecimalPlaces(2);
      await payments.record(u.fm, { invoiceId: inv.id, bankAccountId: bank.id, date: iso(paidOn), amount: cash.toNumber(), whtAmount: wht.toNumber(), method: rnd() < 0.85 ? 'BANK_TRANSFER' : 'CHEQUE', reference: `TRF${between(100000, 999999)}` });
    });
    if (w.client === 'crest' && !w.monthly && text.startsWith('Final')) at(plus(d, 6), () => invoices.credit(u.fm, inv.id, { date: iso(plus(d, 6)), amount: 430_000, reason: 'Agreed reduction for a report section no longer needed' }));
  });
  const label = (d: Date) => d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  for (const w of work) {
    if (w.monthly) { for (let m = 11; m >= 0; m--) { const d = month(m, 5); if (d >= w.from && d <= w.to) raise(w, d, w.fee, `${w.name.replace(/ \d{4}$/, '')}, ${label(d)}`); } }
    else { raise(w, plus(w.from, 9), w.fee * 0.4, `First instalment, ${w.name}`); raise(w, day(iso(new Date((w.from.getTime() + w.to.getTime()) / 2))), w.fee * 0.3, `Second instalment, ${w.name}`); raise(w, plus(w.to, -4), w.fee * 0.3, `Final instalment, ${w.name}`); }
  }

  const vendors = {} as Record<string, string>;
  for (const [k, name] of [['rent', 'Garki Office Park Ltd'], ['net', 'Clearline Networks Ltd'], ['soft', 'Cloudledger Software'], ['print', 'Papermark Supplies'], ['ins', 'Shieldwell Insurance Brokers'], ['power', 'Capital Power Services']] as const) { on(month(11, 2)); vendors[k] = (await payables.saveVendor(u.sa, { name, email: `billing@${k}.example.com`, phone: null, address: null, tin: null, isActive: true })).id; }
  const billOf = (d: Date, v: string, code: string, text: string, amount: number, whtPct = 0, taxRate = 7.5) => at(d, async () => {
    const b = await payables.createBill(u.sa, { vendorId: vendors[v]!, vendorRef: `${v.toUpperCase()}-${between(1000, 9999)}-${iso(d).slice(2, 7)}`, issueDate: iso(d), dueDate: iso(plus(d, 21)), items: [{ accountId: acct.get(code)!, description: text, amount, taxRate }] });
    if (d > plus(T, -6)) return;
    await payables.approveBill(u.fm, b.id);
    const p = workday(plus(d, between(10, 24)));
    at(p, () => payables.payBill(u.fm, b.id, { bankAccountId: bank.id, date: iso(p), amount: D(b.total).minus(amount * whtPct).toNumber(), whtAmount: amount * whtPct, reference: `PMT${between(10000, 99999)}` }));
  });
  for (let m = 11; m >= 0; m--) {
    const d = month(m);
    billOf(month(m, 2), 'rent', '5200', `Office rent, ${label(d)}`, 1_450_000, 0.1, 0);
    billOf(month(m, 4), 'net', '5310', `Internet and telephone, ${label(d)}`, between(260, 310) * 1000);
    billOf(month(m, 6), 'soft', '5320', `Software subscriptions, ${label(d)}`, between(480, 560) * 1000);
    billOf(month(m, 9), 'power', '5210', `Electricity and generator fuel, ${label(d)}`, between(420, 690) * 1000);
    if (m % 3 === 0) billOf(month(m, 11), 'print', '5330', 'Printing and stationery', between(180, 320) * 1000);
    if (m === 9) billOf(month(m, 12), 'ins', '5340', 'Professional indemnity cover, 12 months', 2_800_000, 0, 0);
    for (const [n, code, text, by, lo, hi] of [[7, '5300', 'Travel to client site', 'au', 60, 240], [13, '5300', 'Local transport and logistics', 'ac', 25, 90], [18, '5120', 'Professional body dues and training', 'tc', 80, 260], [22, '5400', 'Client event and business development', 'pt', 150, 620]] as const) {
      at(workday(month(m, n)), async () => { const d2 = workday(month(m, n)); const x = await payables.submitExpense(u[by], { date: iso(d2), accountId: acct.get(code)!, bankAccountId: bank.id, engagementId: code === '5300' ? (work.find((w) => w.team.includes(by) && w.from <= d2 && w.to >= d2)?.id ?? null) : null, description: text, amount: between(lo, hi) * 1000 }); if (d2 < plus(T, -8)) await payables.decideExpense(u.mp, x.id, { approve: true, note: null }); });
    }
    at(monthEnd(m), () => journal(monthEnd(m), `Bank charges, ${label(d)}`, [['5500', between(18, 42) * 1000, 0], ['1010', 0, 0]].map(([c, a], i, all) => [c as string, i === 0 ? (a as number) : 0, i === 1 ? (all[0]![1] as number) : 0])));
    at(monthEnd(m), () => journal(monthEnd(m), `Depreciation, ${label(d)}`, [['5600', 640_000, 0], ['1590', 0, 640_000]], 'ADJUSTING'));
    at(plus(monthEnd(m), -4), async () => {
      const d2 = plus(monthEnd(m), -4);
      const run = await payroll.create(u.hr, { period: iso(d).slice(0, 7), payDate: iso(d2) });
      if (d2 > plus(T, -3)) return;
      await payroll.approve(u.fm, run.id);
      await payroll.pay(u.fm, run.id, { bankAccountId: bank.id, date: iso(monthEnd(m) <= T ? monthEnd(m) : d2) });
    });
    // Settle last month's taxes and pension from the ledger balance.
    if (m < 11) at(workday(month(m, 20)), async () => {
      const d2 = workday(month(m, 20));
      const owed = async (code: string) => { const g = await db.journalLine.aggregate({ where: { accountId: acct.get(code)!, entry: { status: 'POSTED', date: { lte: monthEnd(m + 1) } } }, _sum: { debit: true, credit: true } }); const g2 = await db.journalLine.aggregate({ where: { accountId: acct.get(code)!, entry: { status: 'POSTED', date: { gt: monthEnd(m + 1), lte: d2 }, description: { startsWith: 'Remittance' } } }, _sum: { debit: true, credit: true } }); return D(g._sum.credit ?? 0).minus(D(g._sum.debit ?? 0)).plus(D(g2._sum.credit ?? 0)).minus(D(g2._sum.debit ?? 0)); };
      const [vat, input, paye, pension, wht] = [await owed('2200'), await owed('1260'), await owed('2210'), await owed('2230'), await owed('2220')];
      const net = vat.plus(input);
      if (net.lte(0)) return;
      const lines: [string, number, number][] = [['2200', vat.toNumber(), 0], ['1260', 0, input.neg().toNumber()], ['2210', paye.toNumber(), 0], ['2230', pension.toNumber(), 0], ['2220', wht.toNumber(), 0]];
      const cash = sum(lines.map((l) => D(l[1]).minus(D(l[2]))));
      await journal(d2, `Remittance of taxes and pension, ${label(month(m + 1))}`, [...lines.filter((l) => l[1] || l[2]), ['1010', 0, cash.toNumber()]]);
    });
  }
  at(month(7, 15), () => journal(month(7, 15), 'Purchase of laptops', [['1520', 3_600_000, 0], ['1010', 0, 3_600_000]]));
  for (const m of [9, 6, 3, 0]) at(month(m, 16), () => journal(month(m, 16), 'Loan repayment', [['2510', 1_250_000, 0], ['1010', 0, 1_250_000]]));
  for (const m of [8, 4]) at(month(m, 27), () => journal(month(m, 27), 'Partners’ drawings', [['3300', 6_000_000, 0], ['1010', 0, 6_000_000]]));
  at(month(5, 10), () => journal(month(5, 10), 'Transfer to tax and payroll account', [['1020', 4_000_000, 0], ['1010', 0, 4_000_000]]));
  while (jobs.length) { jobs.sort((a, b) => a.at.getTime() - b.at.getTime()); const j = jobs.shift()!; on(j.at); await j.run(); }
  await journal(T, 'Accrue legal fees for lease renewal', [['5220', 380_000, 0], ['2400', 0, 380_000]], 'ADJUSTING', false);
  on(T);
  await accounting.createJournal(u.ac, { date: iso(T), description: 'Reclassify training costs', reference: null, type: 'GENERAL', lines: [{ accountId: acct.get('5120')!, description: '', debit: 45_000, credit: 0 }, { accountId: acct.get('5300')!, description: '', debit: 0, credit: 45_000 }] });

  const draftFor = work.find((w) => w.client === 'coral')!;
  await invoices.create(u.fm, { clientId: clientId.coral!, engagementId: draftFor.id, issueDate: iso(T), dueDate: iso(plus(T, 30)), notes: '', items: [{ description: 'Advisory on state property charges', quantity: 12, unitPrice: 75_000, discountPct: 0, taxRate: 7.5 }], timeEntryIds: [] });
  await invoices.saveRecurring(u.fm, { clientId: clientId.crest!, engagementId: work.find((w) => w.client === 'crest' && w.monthly)!.id, name: 'Monthly bookkeeping retainer', frequency: 'MONTHLY', nextRunDate: iso(month(-1, 5)), endDate: null, autoIssue: false, notes: '', items: [{ description: 'Outsourced bookkeeping', quantity: 1, unitPrice: 4_100_000, discountPct: 0, taxRate: 7.5 }] });
  await invoices.saveRecurring(u.fm, { clientId: clientId.harm!, engagementId: work.find((w) => w.client === 'harm' && w.monthly)!.id, name: 'Tax retainer', frequency: 'MONTHLY', nextRunDate: iso(month(-1, 5)), endDate: null, autoIssue: true, notes: '', items: [{ description: 'Tax compliance retainer', quantity: 1, unitPrice: 4_600_000, discountPct: 0, taxRate: 7.5 }] });

  // ── bank statement: reconciled to two months ago, imported since ──
  const bankLines = await db.journalLine.findMany({ where: { accountId: acct.get('1010')!, entry: { status: 'POSTED' } }, include: { entry: true }, orderBy: { entry: { date: 'asc' } } });
  const statement = (rows: typeof bankLines) => rows.map((l) => ({ date: iso(l.entry.date), description: l.entry.description.toUpperCase().slice(0, 80), reference: l.entry.reference, amount: D(l.debit).minus(D(l.credit)).toNumber() }));
  const cut = monthEnd(2);
  const old = bankLines.filter((l) => l.entry.date <= cut);
  await banking.importLines(u.sa, bank.id, { lines: statement(old) });
  const imported = await db.bankStatementLine.findMany({ where: { bankAccountId: bank.id } });
  const free = [...old];
  for (const s of imported) { const i = free.findIndex((l) => iso(l.entry.date) === iso(s.date) && l.entry.description.toUpperCase().slice(0, 80) === s.description && D(l.debit).minus(D(l.credit)).equals(D(s.amount))); await banking.match(u.sa, bank.id, { statementLineId: s.id, journalLineId: free.splice(i, 1)[0]!.id }); }
  await banking.reconcile(u.sa, bank.id, { statementDate: iso(cut), statementBalance: sum(imported.map((s) => s.amount)).toNumber() });
  const recent = bankLines.filter((l) => l.entry.date > cut && l.entry.date <= monthEnd(1));
  await banking.importLines(u.sa, bank.id, { lines: [...statement(recent), { date: iso(plus(monthEnd(1), -3)), description: 'SMS ALERT AND CARD MAINTENANCE FEE', reference: null, amount: -3_750 }] });
  await banking.autoMatch(u.sa, bank.id);

  // ── close old months, statements for approval ──
  for (const p of await db.accountingPeriod.findMany({ where: { endDate: { lte: cut }, startDate: { gte: start } }, orderBy: { startDate: 'asc' } })) { on(past(plus(p.endDate, 8))); await accounting.setPeriod(u.fm, p.id, true); }
  const half = await packages.submit(u.fm, { title: `Six months to ${label(cut)}`, startDate: iso(month(7)), endDate: iso(cut) });
  await packages.decide(u.mp, half.id, { approve: true, note: 'Agreed to supporting schedules.' });
  await packages.submit(u.fm, { title: `Management accounts, ${label(monthEnd(1))}`, startDate: iso(month(1)), endDate: iso(monthEnd(1)) });

  // ── tax: only the VAT rule is verified in the demo, so the others show their warning ──
  await tax.verifyRule(u.tc, (await db.taxRuleSet.findFirstOrThrow({ where: { taxType: 'VAT' } })).id);
  const obligations = await db.taxObligation.findMany();
  const ob = (t: string) => obligations.find((o) => o.taxType === t)!.id;
  for (const key of ['zuma', 'harm', 'iroko', 'coral']) for (const y of new Set([month(2).getUTCFullYear(), T.getUTCFullYear()])) await tax.generate(u.tc, { clientId: clientId[key]!, obligationIds: [ob('VAT'), ...(key === 'zuma' || key === 'harm' ? [ob('PAYE')] : [])], year: y });
  await db.taxRecord.deleteMany({ where: { OR: [{ periodEnd: { lt: month(2) } }, { periodStart: { gt: T } }] } });
  for (const key of ['zuma', 'harm', 'delta', 'sahel', 'iroko', 'coral']) { on(plus(T, -20)); await tax.generate(['delta', 'sahel'].includes(key) ? u.pt : u.tc, { clientId: clientId[key]!, obligationIds: [ob('CIT')], year: T.getUTCFullYear() }); }
  for (const key of ['umeh', 'tanko']) await tax.generate(u.tc, { clientId: clientId[key]!, obligationIds: [ob('PIT')], year: T.getUTCFullYear() });
  const vat = await db.taxRecord.findMany({ where: { taxType: 'VAT', periodEnd: { lte: T } }, orderBy: { dueDate: 'asc' } });
  for (const r of vat) {
    if (r.dueDate > plus(T, 5) && rnd() < 0.4) continue;
    on(past(plus(r.periodEnd, 6)));
    const c = await tax.compute(u.tc, r.id, { inputs: { taxableSupplies: between(18, 160) * 1_000_000, exemptSupplies: 0, inputVat: between(3, 40) * 100_000 } });
    if (r.dueDate > T && rnd() < 0.5) continue;
    await tax.review(u.pt, r.id, c.id, { approve: true, note: null });
    if (r.dueDate <= T || rnd() < 0.4) { const d = past(plus(r.dueDate, -between(1, 6))); on(d); if (rnd() < 0.85) { await tax.file(u.pt, r.id, { filedAt: iso(d), filingRef: `VAT-${between(100000, 999999)}` }); await tax.pay(u.tc, r.id, { date: iso(d), amount: D(c.taxDue).toNumber(), reference: `RRR ${between(100000000, 999999999)}` }); } }
  }
  await db.taxRecord.updateMany({ where: { taxType: 'PAYE', dueDate: { lt: T } }, data: { status: 'FILED', filingRef: 'Filed before this system was adopted' } });
  await db.$executeRaw`UPDATE "TaxRecord" SET "filedAt" = "dueDate" - 2 WHERE "status" = 'FILED' AND "filedAt" IS NULL`;
  const cit = await db.taxRecord.findFirst({ where: { taxType: 'CIT', clientId: clientId.zuma! } });
  if (cit) { on(plus(T, -3)); await tax.compute(u.tc, cit.id, { inputs: { turnover: 640_000_000, fixedAssets: 310_000_000, assessableProfit: 88_000_000, capitalAllowances: 21_500_000, lossesBroughtForward: 0, professionalServices: false, taxCredits: 4_200_000 } }); }
  const filed = await db.taxRecord.findFirst({ where: { taxType: 'VAT', status: 'FILED', clientId: clientId.harm! } });
  if (filed) await tax.assess(u.tc, filed.id, { reference: 'TAX/ASM/0417', receivedDate: iso(plus(T, -12)), objectionDeadline: iso(plus(T, 18)), amount: 2_350_000, status: 'RECEIVED', notes: 'Additional assessment on disallowed input VAT. Supporting invoices requested.' });

  // ── audits ──
  for (const w of work.filter((x) => x.service === 'AUDIT')) {
    on(plus(w.from, 2));
    const a = await audits.create(u.am, { engagementId: w.id, framework: 'IFRS', periodEnd: `${w.name.match(/\d{4}/)![0]}-12-31` });
    await audits.update(u.am, a.id, { scope: 'Full statutory audit of the financial statements, including the related notes.', strategy: 'Controls-reliant on payroll and purchases. Fully substantive on revenue, inventory and related parties.', materiality: w.fee * 2, performanceMateriality: w.fee * 1.4, stage: w.done ? 'REVIEW' : w.client === 'zuma' ? 'FIELDWORK' : 'PLANNING' });
    for (const r of [['Revenue', 'Occurrence and cut-off', 'Pressure to meet year-end targets could lead to early recognition.', 'HIGH', 'MEDIUM', 'Test deliveries for two weeks either side of year end. Confirm major customer balances.'], ['Inventory', 'Existence and valuation', 'Stock is held at several sites and some lines are slow-moving.', 'MEDIUM', 'MEDIUM', 'Attend counts and test net realisable value.'], ['Related parties', 'Completeness', 'Transactions with directors may not be disclosed.', 'MEDIUM', 'HIGH', 'Obtain declarations and search the ledger for connected names.']] as const) await audits.saveRisk(u.am, a.id, { area: r[0], assertion: r[1], description: r[2], inherent: r[3], control: r[4], response: r[5] });
    const items = await db.auditChecklistItem.findMany({ where: { auditId: a.id }, orderBy: { sortOrder: 'asc' } });
    for (const it of items.slice(0, w.done ? items.length : w.client === 'zuma' ? Math.ceil(items.length * 0.6) : 3)) await audits.setChecklist(u.au, a.id, it.id, { status: 'DONE', note: '' });
    const papers = [['A1', 'Bank and cash', 'Confirm bank balances at year end.'], ['B1', 'Revenue testing', 'Test occurrence and cut-off of revenue.'], ['C1', 'Payroll', 'Test payroll to contracts and approvals.'], ['D1', 'Fixed assets', 'Verify additions and depreciation.']] as const;
    for (const [i, [reference, title, objective]] of papers.entries()) {
      if (!w.done && w.client !== 'zuma' && i > 0) break;
      on(past(plus(w.from, 30 + i * 6)));
      const full = w.done || i < 3;
      const p = await audits.savePaper(u.au, a.id, { reference, title, objective, workDone: full ? 'Selected a sample of 25 items above performance materiality and agreed each to source documents.' : '', conclusion: full ? 'No material exceptions. Results support the assertion tested.' : '' });
      if (w.done || i < 2) { await audits.submitPaper(u.au, a.id, p.id); if (w.done || i === 0) await audits.reviewPaper(u.am, a.id, p.id, { approve: true, note: null }); }
    }
    if (w.done || w.client === 'zuma') {
      const f = await audits.addFinding(u.am, a.id, { title: 'Supplier master file changes are not reviewed', severity: 'MEDIUM', condition: 'Changes to supplier bank details are made without a second review.', effect: 'Payments could be diverted to an unauthorised account.', recommendation: 'Require independent approval of every change and review a monthly change report.' });
      const act = await audits.addAction(u.am, a.id, f.id, { action: 'Introduce dual approval for supplier changes', owner: 'Finance Director', dueDate: iso(plus(T, 30)) });
await audits.setAction(u.am, a.id, act.id, { status: w.done ? 'DONE' : 'IN_PROGRESS' });
      await audits.respondFinding(u.am, a.id, f.id, { managementResponse: 'Agreed. A second approver has been named.', status: w.done ? 'RESOLVED' : 'RESPONDED' });
    }
    if (w.done) { on(w.to); await audits.complete(u.pa, a.id, { opinion: 'Unmodified', conclusion: 'Sufficient appropriate evidence was obtained. The financial statements give a true and fair view.' }); await db.auditEngagement.update({ where: { id: a.id }, data: { completedAt: clock } }); }
  }

  // ── people: leave, attendance, reviews ──
  const leave = async (who: Who, type: 'Annual' | 'Sick' | 'Study', from: Date, days: number, by: Who | null, reason: string) => { while ([0, 6].includes(from.getUTCDay())) from = plus(from, 1); on(past(plus(from, -14))); const r = await employees.requestLeave(u[who], { type, startDate: iso(from), endDate: iso(plus(from, days)), reason }); if (by) await employees.decideLeave(u[by], r.id, { approve: true, note: null }); };
  await leave('ac', 'Annual', plus(T, -70), 6, 'sa', 'Family event'); await leave('au2', 'Study', plus(T, -45), 4, 'am', 'Professional examinations'); await leave('tc', 'Annual', plus(T, 12), 7, 'pt', 'Holiday');
  await leave('au', 'Annual', plus(T, 20), 9, null, 'Travel home'); await leave('ac2', 'Annual', plus(T, 28), 4, null, 'Wedding'); await leave('ao', 'Sick', plus(T, -9), 1, 'hr', 'Unwell');
  const attendance: Prisma.AttendanceCreateManyInput[] = [];
  for (let i = 30; i >= 0; i--) { const d = plus(T, -i); if ([0, 6].includes(d.getUTCDay())) continue; for (const [key] of STAFF) { const r = rnd(); const status = r < 0.72 ? 'PRESENT' : r < 0.88 ? 'REMOTE' : r < 0.96 ? 'LATE' : 'ABSENT'; attendance.push({ employeeId: staffId[key], date: d, status, ...(status === 'ABSENT' ? {} : { clockIn: new Date(d.getTime() + (status === 'LATE' ? 9.4 : 7.6) * 3_600_000 + between(0, 25) * 60_000), clockOut: i ? new Date(d.getTime() + 16.5 * 3_600_000 + between(0, 70) * 60_000) : null }) }); } }
  await db.attendance.createMany({ data: attendance });
  for (const [who, rating] of [['au', 4], ['ac', 3], ['tc', 5], ['sa', 4]] as const) { on(month(5, 20)); await employees.review(u.hr, staffId[who], { period: `H1 ${month(5).getUTCFullYear()}`, rating, strengths: 'Reliable, clear working papers and good client manner.', improvements: 'Raise queries earlier when information is late.', goals: 'Lead one assignment from planning to completion.' }); }

  // ── documents: real files ──
  const firm = await settings.all();
  const file = async (title: string, paragraphs: string[]) => { const p = new Pdf(firm, title.toUpperCase().slice(0, 30)); paragraphs.forEach((x) => p.text(x)); const buffer = await p.end('Fictional document for demonstration'); return { buffer, size: buffer.length, originalname: `${title}.pdf`, mimetype: 'application/pdf' } as Express.Multer.File; };
  const none = { folderId: null, clientId: null, engagementId: null, employeeId: null, workingPaperId: null, taxRecordId: null, expiresAt: null, restricted: false };
  const root = await documents.createFolder(u.mp, { name: 'Permanent file', parentId: null, clientId: clientId.zuma!, engagementId: null });
  await documents.createFolder(u.mp, { name: 'Templates', parentId: null, clientId: null, engagementId: null });
  for (const [i, w] of work.entries()) {
    if (w.done && i % 2) continue;
    on(plus(w.from, 1));
    const d = await documents.upload(u[w.partner], { ...none, name: `Engagement letter, ${w.name}`, category: 'Engagement letter', clientId: clientId[w.client]!, engagementId: w.id, expiresAt: iso(plus(w.to, 14)) }, await file('Engagement letter', ['This letter sets out the terms on which we will act.', `Engagement: ${w.name}.`]));
    await documents.submit(u[w.partner], d.id);
    if (i % 4) await documents.decide(u.mp, d.id, { approve: true, note: null });
  }
  on(plus(T, -40)); await documents.upload(u.pa, { ...none, name: 'Certificate of incorporation', category: 'Identity and registration', clientId: clientId.zuma!, folderId: root.id }, await file('Certificate', ['Copy of the certificate of incorporation held on the permanent file.']));
  const strat = await documents.upload(u.mp, { ...none, name: 'Partner remuneration proposal', category: 'Contract', restricted: true }, await file('Proposal', ['Confidential to partners.']));
  await documents.update(u.mp, strat.id, { grantUserIds: [u.fm.id] } as Parameters<DocumentsService['update']>[2]);
  const ind = await documents.upload(u.mp, { ...none, name: 'Professional indemnity certificate', category: 'Contract', expiresAt: iso(plus(T, 21)) }, await file('Certificate of insurance', ['Cover period and limits.']));
  await documents.addVersion(u.mp, ind.id, await file('Certificate of insurance', ['Cover period and limits, corrected.']));
  await documents.upload(u.hr, { ...none, name: 'Employment contract, Emeka Nwosu', category: 'Staff record', employeeId: staffId.au }, await file('Employment contract', ['Terms and conditions of employment.']));

  // ── notices: let the real automations produce them ──
  notify.send = send;
  on(plus(T, -2)); await notices.announce(u.mp, { title: 'Office closes early on Friday', body: 'The office closes at 2 pm on Friday for the quarterly staff meeting. Please submit your timesheets before you leave.', pinned: true, expiresAt: iso(plus(T, 10)) });
  await notices.announce(u.hr, { title: 'Professional exam study leave', body: 'Send study leave requests for the next sitting to your line manager by the end of the month.', pinned: false, expiresAt: null });
  await automation.run();
  const lots = await db.notification.findMany({ select: { id: true } });
  for (const n of lots) await db.notification.update({ where: { id: n.id }, data: { createdAt: new Date(Date.now() - between(1, 70) * 3_600_000), readAt: rnd() < 0.35 ? new Date() : null } });
}
