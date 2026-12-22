import { z } from 'zod';
import { taxRuleSchemas, type TaxTypeKey } from './tax.js';

// ── building blocks ──
const id = z.uuid();
const optId = z.preprocess((v) => (v === '' ? null : v), id.nullish());
const text = (max = 200) => z.string().trim().min(1, 'Required').max(max);
const optText = (max = 500) => z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(max).nullish());
const longText = z.string().trim().max(20_000).default('');
const optEmail = z.preprocess((v) => (v === '' ? null : v), z.email('Enter a valid email').nullish());
export const dateOnly = z.iso.date('Enter a date');
const optDate = z.preprocess((v) => (v === '' ? null : v), dateOnly.nullish());
/** Accepts a number or numeric string; always at most 2 decimal places. */
export const amount = z.preprocess((v) => (typeof v === 'string' ? Number(v.replace(/,/g, '') || NaN) : v),
  z.number('Enter an amount').min(0, 'Cannot be negative').max(1e14)
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-4 * Math.max(1, v / 1e6), 'Use at most 2 decimal places'));
const positive = amount.refine((v) => (v as number) > 0, 'Must be more than zero');
const pct = z.coerce.number().min(0).max(100);
const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
const bool = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean());
const ordered = <T extends { startDate: string; endDate: string }>(v: T) => v.endDate >= v.startDate;
const orderMsg = { message: 'End date must be on or after the start date', path: ['endDate'] };

export const E = {
  clientType: ['INDIVIDUAL', 'CORPORATE'], clientStatus: ['PROSPECT', 'ACTIVE', 'DORMANT', 'ARCHIVED'], clientTier: ['STANDARD', 'PRIORITY', 'KEY'],
  communicationType: ['EMAIL', 'CALL', 'MEETING', 'LETTER', 'OTHER'], serviceType: ['AUDIT', 'TAX', 'BOOKKEEPING', 'ADVISORY', 'PAYROLL', 'SECRETARIAL', 'OTHER'],
  engagementStatus: ['PLANNED', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'], taskStatus: ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'], priority: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'],
  accountType: ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'], cashFlow: ['OPERATING', 'INVESTING', 'FINANCING'], paymentMethod: ['BANK_TRANSFER', 'CASH', 'CHEQUE', 'CARD', 'OTHER'],
  frequency: ['MONTHLY', 'QUARTERLY', 'ANNUALLY'], taxType: ['CIT', 'PIT', 'VAT', 'WHT', 'PAYE'], taxStatus: ['NOT_STARTED', 'IN_PROGRESS', 'IN_REVIEW', 'APPROVED', 'FILED'],
  assessmentStatus: ['RECEIVED', 'OBJECTED', 'AGREED', 'SETTLED'], riskLevel: ['LOW', 'MEDIUM', 'HIGH'], auditStage: ['PLANNING', 'FIELDWORK', 'REVIEW', 'COMPLETED'],
  checklistStatus: ['PENDING', 'DONE', 'NOT_APPLICABLE'], findingStatus: ['OPEN', 'RESPONDED', 'RESOLVED'], actionStatus: ['OPEN', 'IN_PROGRESS', 'DONE'],
  employmentType: ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN'], employeeStatus: ['ONBOARDING', 'ACTIVE', 'ON_LEAVE', 'EXITED'], attendanceStatus: ['PRESENT', 'REMOTE', 'LATE', 'ABSENT'],
} as const;
export const LEAVE_TYPES = ['Annual', 'Sick', 'Maternity', 'Paternity', 'Study', 'Compassionate', 'Unpaid'] as const;
export const DOCUMENT_CATEGORIES = ['Engagement letter', 'Financial statements', 'Tax return', 'Bank statement', 'Audit evidence', 'Correspondence', 'Contract', 'Identity and registration', 'Staff record', 'Other'] as const;

// ── common ──
export const listQuery = z.object({
  page: int(1, 100_000).default(1), pageSize: int(1, 100).default(20), q: z.string().trim().max(100).optional(),
  sort: z.string().regex(/^[a-zA-Z.]{1,40}$/).optional(), order: z.enum(['asc', 'desc']).default('desc'),
});
export type ListQuery = z.infer<typeof listQuery>;
export const rangeQuery = z.object({ from: dateOnly.optional(), to: dateOnly.optional(), format: z.enum(['json', 'csv', 'pdf']).default('json') });
export const decisionSchema = z.object({ approve: z.boolean(), note: optText(1000) });

// ── auth and users ──
export const passwordSchema = z.string().min(12, 'Use at least 12 characters').max(128)
  .refine((p) => /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p), 'Include upper case, lower case and a number');
/** Six digits from an authenticator app, or a recovery code however it was typed. */
export const signInCode = z.string().max(40).transform((v) => v.replace(/[\s-]/g, '').toUpperCase()).pipe(z.string().regex(/^(\d{6}|[A-Z2-7]{16})$/, 'Enter the 6 digits from your app, or a recovery code'));
export const appCode = z.string().max(20).transform((v) => v.replace(/\s/g, '')).pipe(z.string().regex(/^\d{6}$/, 'Enter the 6 digits from your app'));
export const loginSchema = z.object({ email: z.email('Enter a valid email').trim().toLowerCase(), password: z.string().min(1, 'Enter your password').max(128), code: signInCode.optional() });
export const twoFactorSetupSchema = z.object({ password: z.string().min(1, 'Enter your password').max(128), code: signInCode.optional() });
export const twoFactorConfirmSchema = z.object({ password: z.string().min(1, 'Enter your password').max(128), code: signInCode });
export const twoFactorEnableSchema = z.object({ code: appCode });
export const forgotSchema = z.object({ email: z.email('Enter a valid email').trim().toLowerCase() });
export const resetSchema = z.object({ token: z.string().min(20).max(200), password: passwordSchema });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1, 'Required'), newPassword: passwordSchema });
export const createUserSchema = z.object({ email: z.email('Enter a valid email').trim().toLowerCase(), firstName: text(80), lastName: text(80), roleIds: z.array(id).min(1, 'Choose at least one role') });
export const updateUserSchema = createUserSchema.omit({ email: true }).partial().extend({ status: z.enum(['ACTIVE', 'SUSPENDED']).optional() });
export const roleSchema = z.object({ name: text(80), description: z.string().trim().max(300).default(''), permissions: z.array(z.string()) });

// ── clients ──
export const clientSchema = z.object({
  type: z.enum(E.clientType), name: text(), status: z.enum(E.clientStatus).exclude(['ARCHIVED']).default('ACTIVE'), tier: z.enum(E.clientTier).default('STANDARD'),
  industry: optText(100), email: optEmail, phone: optText(40), address: optText(), city: optText(80), state: optText(80),
  registrationNumber: optText(40), incorporationDate: optDate, tin: optText(40), vatNumber: optText(40), taxOffice: optText(100),
  yearEndMonth: z.preprocess((v) => (v === '' ? null : v), int(1, 12).nullish()), billingEmail: optEmail, billingAddress: optText(),
  paymentTermsDays: int(0, 365).default(30), relationshipManagerId: optId,
});
export const contactSchema = z.object({ name: text(), position: optText(100), email: optEmail, phone: optText(40), isPrimary: z.boolean().default(false) });
export const communicationSchema = z.object({ type: z.enum(E.communicationType), subject: text(), body: longText, occurredAt: dateOnly });
export const noteSchema = z.object({ body: text(10_000) });

// ── engagements ──
export const engagementSchema = z.object({
  clientId: id, name: text(), serviceType: z.enum(E.serviceType), status: z.enum(E.engagementStatus).default('PLANNED'), description: longText, partnerId: id,
  startDate: dateOnly, endDate: dateOnly, budgetHours: amount.default(0), budgetCost: amount.default(0), feeAmount: amount.default(0),
}).refine(ordered, orderMsg);
export const memberSchema = z.object({ userId: id, roleTitle: text(80).default('Team member'), billRate: amount.default(0) });
export const projectSchema = z.object({ name: text(), status: z.enum(E.engagementStatus).default('PLANNED'), startDate: dateOnly, endDate: dateOnly }).refine(ordered, orderMsg);
export const milestoneSchema = z.object({ name: text(), dueDate: dateOnly });
export const taskSchema = z.object({
  title: text(), description: longText, engagementId: optId, projectId: optId, assigneeId: optId, priority: z.enum(E.priority).default('MEDIUM'),
  status: z.enum(E.taskStatus).default('TODO'), dueDate: optDate, estimatedHours: z.preprocess((v) => (v === '' ? null : v), amount.nullish()),
});
export const taskUpdateSchema = z.object(Object.fromEntries(Object.entries(taskSchema.shape).map(([k, v]) => [k, v instanceof z.ZodDefault ? v.unwrap().optional() : v.optional()])) as unknown as {
  [K in keyof typeof taskSchema.shape]: z.ZodOptional<(typeof taskSchema.shape)[K]> });
export const commentSchema = z.object({ body: text(5000), mentions: z.array(id).max(20).default([]) });
export const timeEntrySchema = z.object({
  engagementId: optId, taskId: optId, date: dateOnly, hours: z.coerce.number().min(0.25, 'At least 0.25').max(24).multipleOf(0.25, 'Use quarter hours'),
  billable: z.boolean().default(true), description: text(500),
});
export const timeDecisionSchema = z.object({ ids: z.array(id).min(1).max(200), approve: z.boolean() });

// ── ledger ──
export const accountSchema = z.object({ code: z.string().trim().regex(/^\d{3,8}$/, 'Use 3 to 8 digits'), name: text(120), type: z.enum(E.accountType), category: z.string().trim().max(80).default(''), description: z.string().trim().max(500).default(''), cashFlow: z.enum(E.cashFlow).default('OPERATING'), parentId: optId });
export const accountUpdateSchema = z.object({ name: text(120).optional(), category: z.string().trim().max(80).optional(), description: z.string().trim().max(500).optional(), cashFlow: z.enum(E.cashFlow).optional(), isActive: z.boolean().optional() });
export const journalLineSchema = z.object({ accountId: id, description: z.string().trim().max(300).default(''), debit: amount.default(0), credit: amount.default(0) })
  .refine((l) => ((l.debit as number) > 0) !== ((l.credit as number) > 0), { message: 'Enter a debit or a credit', path: ['debit'] });
export const journalSchema = z.object({ date: dateOnly, description: text(500), reference: optText(100), type: z.enum(['GENERAL', 'ADJUSTING']).default('GENERAL'), lines: z.array(journalLineSchema).min(2, 'Add at least two lines').max(200) })
  .refine((j) => Math.round(j.lines.reduce((s, l) => s + (l.debit as number) - (l.credit as number), 0) * 100) === 0, { message: 'Debits and credits must be equal', path: ['lines'] });
export const reverseSchema = z.object({ date: dateOnly, reason: text(300) });
export const fiscalYearSchema = z.object({ name: text(40), startDate: dateOnly });
export const bankAccountSchema = z.object({ accountId: id, bankName: text(100), accountName: text(150), accountNumber: z.string().trim().regex(/^\d{6,20}$/, 'Digits only') });
export const statementImportSchema = z.object({ lines: z.array(z.object({ date: dateOnly, description: text(300), reference: optText(100), amount: z.coerce.number().refine((v) => v !== 0, 'Cannot be zero') })).min(1).max(5000) });
export const matchSchema = z.object({ statementLineId: id, journalLineId: id });
export const reconcileSchema = z.object({ statementDate: dateOnly, statementBalance: z.coerce.number() });
export const statementPackageSchema = z.object({ title: text(150), startDate: dateOnly, endDate: dateOnly }).refine(ordered, orderMsg);

// ── payables ──
export const vendorSchema = z.object({ name: text(150), email: optEmail, phone: optText(40), address: optText(), tin: optText(40), isActive: z.boolean().default(true) });
export const billSchema = z.object({ vendorId: id, vendorRef: optText(60), issueDate: dateOnly, dueDate: dateOnly, items: z.array(z.object({ accountId: id, description: text(300), amount: positive, taxRate: pct.default(0) })).min(1, 'Add a line').max(50) });
export const billPaymentSchema = z.object({ bankAccountId: id, date: dateOnly, amount: amount, whtAmount: amount.default(0), reference: optText(100) });
export const expenseSchema = z.object({ date: dateOnly, accountId: id, bankAccountId: id, engagementId: optId, description: text(300), amount: positive });

// ── billing ──
export const invoiceItemSchema = z.object({ description: text(500), quantity: positive.default(1), unitPrice: amount, discountPct: pct.default(0), taxRate: pct.default(0) });
export const invoiceSchema = z.object({ clientId: id, engagementId: optId, issueDate: dateOnly, dueDate: dateOnly, notes: z.string().trim().max(2000).default(''), items: z.array(invoiceItemSchema).min(1, 'Add a line').max(100), timeEntryIds: z.array(id).max(500).default([]) })
  .refine((v) => v.dueDate >= v.issueDate, { message: 'Due date must be on or after the issue date', path: ['dueDate'] });
export const recurringSchema = z.object({ clientId: id, engagementId: optId, name: text(150), frequency: z.enum(E.frequency), nextRunDate: dateOnly.refine((d) => Number(d.slice(8)) <= 28, 'Use a day from 1 to 28, so it exists in every month'), endDate: optDate, autoIssue: z.boolean().default(false), notes: z.string().trim().max(2000).default(''), items: z.array(invoiceItemSchema).min(1, 'Add a line').max(100) });
export const paymentSchema = z.object({ invoiceId: id, bankAccountId: id, date: dateOnly, amount: amount, whtAmount: amount.default(0), method: z.enum(E.paymentMethod).default('BANK_TRANSFER'), reference: optText(100) });
export const creditNoteSchema = z.object({ date: dateOnly, amount: positive, reason: text(300) });

// ── tax ──
export const taxRecordSchema = z.object({ clientId: id, engagementId: optId, taxType: z.enum(E.taxType), period: text(40), periodStart: dateOnly, periodEnd: dateOnly, dueDate: optDate, preparerId: optId, notes: z.string().trim().max(5000).default('') })
  .refine((v) => v.periodEnd >= v.periodStart, { message: 'Period end must be on or after its start', path: ['periodEnd'] });
export const taxRecordUpdateSchema = z.object({ dueDate: dateOnly.optional(), preparerId: optId, notes: z.string().trim().max(5000).optional() });
export const computationSchema = z.object({ inputs: z.record(z.string(), z.unknown()) });
export const filingSchema = z.object({ filedAt: dateOnly, filingRef: text(100) });
export const taxPaymentSchema = z.object({ date: dateOnly, amount: positive, reference: text(100) });
export const assessmentSchema = z.object({ reference: text(100), receivedDate: dateOnly, objectionDeadline: optDate, amount: positive, status: z.enum(E.assessmentStatus).default('RECEIVED'), notes: z.string().trim().max(3000).default('') });
export const ruleSetSchema = z.object({ taxType: z.enum(E.taxType), name: text(150), effectiveFrom: dateOnly, source: text(1000), config: z.unknown() })
  .superRefine((v, ctx) => {
    const r = taxRuleSchemas[v.taxType as TaxTypeKey].safeParse(v.config);
    if (!r.success) r.error.issues.forEach((i) => ctx.addIssue({ code: 'custom', message: i.message, path: ['config', ...i.path] }));
  });
export const obligationSchema = z.object({ taxType: z.enum(E.taxType), name: text(120), frequency: z.enum(E.frequency), dueMonths: int(0, 24), dueDay: int(1, 31), isActive: z.boolean().default(true) });
export const generateCalendarSchema = z.object({ clientId: id, obligationIds: z.array(id).min(1, 'Choose at least one return'), year: int(2000, 2100) });

// ── audit ──
export const auditSchema = z.object({ engagementId: id, framework: text(60).default('IFRS'), periodEnd: dateOnly });
export const auditUpdateSchema = z.object({ framework: text(60).optional(), scope: z.string().max(20_000).optional(), strategy: z.string().max(20_000).optional(), materiality: amount.optional(), performanceMateriality: amount.optional(), stage: z.enum(['PLANNING', 'FIELDWORK', 'REVIEW']).optional() });
export const checklistSchema = z.object({ section: text(100), procedure: text(500) });
export const checklistUpdateSchema = z.object({ status: z.enum(E.checklistStatus), note: z.string().trim().max(2000).default('') });
export const riskSchema = z.object({ area: text(100), assertion: text(100), description: text(2000), inherent: z.enum(E.riskLevel), control: z.enum(E.riskLevel), response: text(2000) });
export const workingPaperSchema = z.object({ reference: text(20), title: text(200), objective: longText, workDone: longText, conclusion: longText });
export const findingSchema = z.object({ title: text(200), severity: z.enum(E.riskLevel), condition: text(5000), effect: longText, recommendation: text(5000) });
export const findingResponseSchema = z.object({ managementResponse: z.string().trim().max(5000).optional(), status: z.enum(E.findingStatus).optional() });
export const actionSchema = z.object({ action: text(1000), owner: text(100), dueDate: dateOnly });
export const actionStatusSchema = z.object({ status: z.enum(E.actionStatus) });
export const auditCompleteSchema = z.object({ opinion: z.enum(['Unmodified', 'Qualified', 'Adverse', 'Disclaimer']), conclusion: text(10_000) });

// ── people ──
export const nameSchema = z.object({ name: text(80) });
export const jobTitleSchema = z.object({ name: text(80), departmentId: optId });
export const employeeSchema = z.object({
  firstName: text(80), lastName: text(80), email: z.email('Enter a valid email').trim().toLowerCase(), phone: optText(40), address: optText(), userId: optId, departmentId: optId, jobTitleId: optId, managerId: optId,
  employmentType: z.enum(E.employmentType).default('FULL_TIME'), status: z.enum(E.employeeStatus).default('ACTIVE'), hireDate: dateOnly, exitDate: optDate, annualLeaveDays: int(0, 90).default(20),
});
export const compensationSchema = z.object({ basicSalary: amount, allowances: amount.default(0), annualRent: amount.default(0), hourlyCost: amount.default(0), bankDetails: optText(200), taxId: optText(60) });
export const attendanceSchema = z.object({ employeeId: id, date: dateOnly, status: z.enum(E.attendanceStatus) });
export const leaveSchema = z.object({ type: z.enum(LEAVE_TYPES), startDate: dateOnly, endDate: dateOnly, reason: z.string().trim().max(1000).default('') }).refine(ordered, orderMsg);
export const reviewSchema = z.object({ period: text(40), rating: int(1, 5), strengths: longText, improvements: longText, goals: longText });
export const payrollRunSchema = z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM'), payDate: dateOnly });
export const payrollPaySchema = z.object({ bankAccountId: id, date: dateOnly });

// ── documents ──
export const folderSchema = z.object({ name: text(100), parentId: optId, clientId: optId, engagementId: optId });
export const documentSchema = z.object({ name: text(200), category: z.enum(DOCUMENT_CATEGORIES), folderId: optId, clientId: optId, engagementId: optId, employeeId: optId, workingPaperId: optId, taxRecordId: optId, expiresAt: optDate, restricted: bool.default(false) });
export const documentUpdateSchema = z.object({ name: text(200).optional(), category: z.enum(DOCUMENT_CATEGORIES).optional(), folderId: optId, expiresAt: optDate, restricted: z.boolean().optional(), grantUserIds: z.array(id).max(100).optional() });

// ── communication and settings ──
export const announcementSchema = z.object({ title: text(150), body: text(5000), pinned: z.boolean().default(false), expiresAt: optDate });
export const preferencesSchema = z.object({ preferences: z.array(z.object({ type: z.string(), inApp: z.boolean(), email: z.boolean() })) });
export const automationSchema = z.object({ enabled: z.boolean().optional(), config: z.object({ daysBefore: z.array(int(0, 365)).max(10).optional(), daysAfter: z.array(int(0, 365)).max(10).optional(), dayOfMonth: int(1, 28).optional(), emailClient: z.boolean().optional() }).optional() });

export const settingSchemas = {
  firm: z.object({ name: text(150), legalName: text(200), address: z.string().max(500), email: z.string().max(200), phone: z.string().max(60), website: z.string().max(200), registrationNumber: z.string().max(60), tin: z.string().max(60) }),
  brand: z.object({ logoDataUrl: z.string().max(400_000).regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/, 'Use a PNG or JPEG under 300 KB').nullable() }),
  currency: z.object({ code: z.string().regex(/^[A-Z]{3}$/, 'Three-letter code'), symbol: text(5) }),
  invoicing: z.object({ prefix: z.string().regex(/^[A-Z0-9-]{1,10}$/, 'Capitals, digits and dashes'), defaultTaxRate: pct, paymentInstructions: z.string().max(1000), footer: z.string().max(500) }),
  accounting: z.object({ requireSeparatePoster: z.boolean(), expensePartnerThreshold: amount }),
  payroll: z.object({ pensionEmployeePct: pct, pensionEmployerPct: pct }),
  security: z.object({ sessionDays: int(1, 60), maxFailedLogins: int(3, 20), lockoutMinutes: int(1, 1440), requireTwoFactor: z.boolean() }),
  backup: z.object({ enabled: z.boolean(), hourUtc: int(0, 23), keepDays: int(1, 3650) }),
} as const;
export type SettingKey = keyof typeof settingSchemas;
export type Settings = { [K in SettingKey]: z.infer<(typeof settingSchemas)[K]> };
