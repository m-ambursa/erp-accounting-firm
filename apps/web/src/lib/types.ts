/** Response shapes. Amounts arrive as strings and dates as ISO timestamps. */
export interface Ref { id: string; name: string }
export interface Person { id: string; firstName: string; lastName: string }
export interface DirectoryUser { id: string; name: string; title: string | null }

export interface Dashboard {
  range: { from: string; to: string }; totalClients: number | null; newClients: number | null; activeEngagements: number | null; activeEmployees: number | null;
  tasks: { count: number; items: { id: string; title: string; dueDate: string | null; priority: string; engagement: { name: string } | null }[] };
  deadlines: { id: string; kind: string; title: string; detail: string; date: string; link: string }[];
  performance: { id: string; name: string; client: string; endDate: string; budgetHours: number; hours: number; tasksDone: number; tasksTotal: number }[] | null;
  acquisition: { month: string; clients: number }[] | null;
  financial: null | {
    revenue: string; previousRevenue: string; expenses: string; previousExpenses: string; received: string; receivedCount: number; previousReceived: string;
    outstanding: { amount: string; count: number }; overdue: { amount: string; count: number }; series: { month: string; revenue: number; expenses: number }[]; breakdown: { name: string; amount: string }[];
  };
  approvals: { id: string; kind: string; title: string; date: string; link: string }[];
}
export interface Activity { id: string; module: string; action: string; entityType: string; entityId: string | null; summary: string; createdAt: string; user: Person | null; ip?: string | null; changes?: Record<string, { from: unknown; to: unknown }> | null }

export interface Client {
  id: string; code: string; type: string; name: string; status: string; tier: string; industry: string | null; email: string | null; phone: string | null; address: string | null; city: string | null; state: string | null;
  registrationNumber: string | null; incorporationDate: string | null; tin: string | null; vatNumber: string | null; taxOffice: string | null; yearEndMonth: number | null; billingEmail: string | null; billingAddress: string | null;
  paymentTermsDays: number; relationshipManagerId: string | null; createdAt: string; relationshipManager: Person | null; _count?: { engagements: number };
}
export interface Contact { id: string; name: string; position: string | null; email: string | null; phone: string | null; isPrimary: boolean }
export interface ClientDetail extends Client { contacts: Contact[]; billing: { invoiced: string; outstanding: string; paid: string } | null }
export interface ClientOption { id: string; code: string; name: string; paymentTermsDays: number }
export interface Communication { id: string; type: string; subject: string; body: string; occurredAt: string; user: Person | null }
export interface Note { id: string; body: string; createdAt: string; user: Person | null }

export interface Engagement {
  id: string; code: string; clientId: string; name: string; serviceType: string; status: string; description: string; partnerId: string; startDate: string; endDate: string; budgetHours: string;
  budgetCost?: string; feeAmount?: string; client: Ref; partner: Person; _count: { tasks: number; members: number }; tasksDone: number;
}
export interface EngagementDetail extends Omit<Engagement, '_count' | 'tasksDone'> {
  members: { userId: string; roleTitle: string; billRate?: string; user: Person }[]; projects: { id: string; name: string; status: string; startDate: string; endDate: string }[];
  milestones: { id: string; name: string; dueDate: string; completedAt: string | null }[]; audit: { id: string; stage: string } | null; hoursLogged: string;
}
export interface EngagementOption { id: string; code: string; name: string; clientId: string; serviceType: string; client: { name: string }; projects: Ref[] }
export interface Profitability { fee: string; budgetCost: string; budgetHours: string; hours: string; billableHours: string; unbilled: string; revenue: string; timeCost: string; expenses: string; cost: string; profit: string; margin: number | null }
export interface Comment { id: string; body: string; createdAt: string; user: Person }
export interface Task {
  id: string; engagementId: string | null; projectId: string | null; title: string; description: string; status: string; priority: string; assigneeId: string | null; createdById: string; dueDate: string | null; estimatedHours: string | null;
  completedAt: string | null; assignee: Person | null; engagement: Ref | null; project: Ref | null; _count: { comments: number };
}
export interface TimeEntry { id: string; userId: string; engagementId: string | null; taskId: string | null; date: string; hours: string; billable: boolean; billRate?: string; description: string; status: string; invoiceId: string | null; user: Person; engagement: Ref | null; task: { id: string; title: string } | null }

export interface Account { id: string; code: string; name: string; type: string; category: string; description: string; cashFlow: string; parentId: string | null; isActive: boolean; isSystem: boolean; isHeading: boolean; balance: string }
export interface AccountOption { id: string; code: string; name: string; type: string }
export interface Journal { id: string; number: string; date: string; type: string; status: string; description: string; reference: string | null; sourceType: string | null; sourceId: string | null; createdById: string; createdBy: Person; amount: string; reversedBy: { id: string; number: string } | null }
export interface JournalDetail extends Omit<Journal, 'amount'> {
  period: { name: string; status: string }; postedBy: Person | null; postedAt: string | null; reversalOf: { id: string; number: string } | null; createdAt: string;
  lines: { id: string; lineNo: number; accountId: string; description: string; debit: string; credit: string; account: { id: string; code: string; name: string } }[];
}
export interface AccountLedger { account: Omit<Account, 'isHeading' | 'balance'>; opening: string; closing: string; totals: { debit: string; credit: string }; rows: { id: string; entryId: string; date: string; number: string; description: string; reference?: string | null; debit: string; credit: string; balance: string }[] }
export interface Period { id: string; name: string; startDate: string; endDate: string; status: string; closedAt: string | null }
export interface Year { id: string; name: string; startDate: string; endDate: string; closedAt: string | null; periods: (Period & { _count: { entries: number } })[] }
export interface Bank { id: string; accountId: string; bankName: string; accountName: string; accountNumber: string; isActive: boolean; account: { code: string; name: string }; balance: string; reconciliations: { statementDate: string; statementBalance: string }[]; _count: { statementLines: number } }
export interface BankOption { id: string; bankName: string; accountName: string }
export interface StatementLine { id: string; date: string; description: string; reference: string | null; amount: string; journalLine?: { debit: string; credit: string; entry: { number: string; date: string; description: string } } }
export interface Workspace { bank: Omit<Bank, 'reconciliations' | '_count' | 'balance'>; statement: StatementLine[]; matched: StatementLine[]; ledger: { id: string; date: string; number: string; entryId: string; reference: string | null; description: string; amount: string }[]; history: { id: string; statementDate: string; statementBalance: string; ledgerBalance: string; outstanding: string; completedAt: string }[] }
export interface Section { name: string; rows: { code: string; name: string; amount: string; id?: string }[]; total: string }
export interface TrialBalance { asOf: string; rows: { id: string; code: string; name: string; type: string; debit: string; credit: string }[]; totals: { debit: string; credit: string }; balanced: boolean }
export interface Statements {
  profitAndLoss: { from: string; to: string; income: Section[]; expenses: Section[]; totalIncome: string; totalExpenses: string; netProfit: string };
  balanceSheet: { asOf: string; assets: Section[]; liabilities: Section[]; equity: Section[]; currentEarnings: string; totalAssets: string; totalLiabilities: string; totalEquity: string; totalLiabilitiesAndEquity: string; balanced: boolean };
  cashFlow: { from: string; to: string; netProfit: string; operating: Flow; investing: Flow; financing: Flow; netChange: string; openingCash: string; closingCash: string; reconciles: boolean };
  trialBalance: TrialBalance;
}
interface Flow { rows: { code: string; name: string; amount: string }[]; total: string }
export interface Package { id: string; title: string; startDate: string; endDate: string; status: string; submittedById: string; submittedAt: string; decidedAt: string | null; decisionNote: string | null }
export interface PackageDetail extends Package { snapshot: Statements }

export interface Vendor { id: string; name: string; email: string | null; phone: string | null; address: string | null; tin: string | null; isActive: boolean }
export interface Bill { id: string; number: string; vendorId: string; vendorRef: string | null; issueDate: string; dueDate: string; status: string; subtotal: string; taxTotal: string; total: string; amountPaid: string; createdById: string; journalEntryId: string | null; vendor: Ref }
export interface BillDetail extends Bill { items: { id: string; description: string; amount: string; taxRate: string; taxAmount: string; account: { code: string; name: string } }[]; payments: { id: string; date: string; amount: string; whtAmount: string; reference: string | null; reversedAt: string | null }[] }
export interface Expense { id: string; number: string; date: string; description: string; amount: string; status: string; createdById: string; journalEntryId: string | null; account: { code: string; name: string }; engagement: Ref | null; createdBy: Person }

export interface Invoice { id: string; number: string; clientId: string; engagementId: string | null; status: string; issueDate: string; dueDate: string; subtotal: string; discountTotal: string; taxTotal: string; total: string; amountPaid: string; amountCredited: string; balance: string; notes: string; journalEntryId: string | null; client: Ref }
export interface InvoiceItem { id: string; description: string; quantity: string; unitPrice: string; discountPct: string; taxRate: string; netAmount: string; taxAmount: string }
export interface InvoiceDetail extends Omit<Invoice, 'client'> {
  client: Client; engagement: { id: string; name: string; code: string } | null; items: InvoiceItem[]; payments: { id: string; number: string; date: string; amount: string; whtAmount: string; method: string; reference: string | null; reversedAt: string | null }[];
  creditNotes: { id: string; number: string; date: string; amount: string; reason: string }[]; timeEntries: { id: string; date: string; hours: string; description: string }[];
}
export interface Recurring { id: string; clientId: string; engagementId: string | null; name: string; frequency: string; nextRunDate: string; endDate: string | null; autoIssue: boolean; isActive: boolean; notes: string; items: { description: string; quantity: number; unitPrice: number; discountPct: number; taxRate: number }[]; client: Ref; _count: { invoices: number } }
export interface Payment { id: string; number: string; date: string; amount: string; whtAmount: string; method: string; reference: string | null; reversedAt: string | null; client: Ref; invoice: { id: string; number: string } | null; bankAccount: { bankName: string } }

export interface TaxRecord { id: string; clientId: string; taxType: string; period: string; periodStart: string; periodEnd: string; dueDate: string; status: string; taxDue: string; amountPaid: string; preparerId: string | null; filedAt: string | null; filingRef: string | null; notes: string; client: { id: string; name: string; type: string; tin?: string | null }; preparer: Person | null; compliance: string }
export interface Computation { id: string; inputs: Record<string, unknown>; result: { lines: { label: string; amount: string }[]; taxDue: string; notes: string[] }; taxDue: string; status: string; reviewNote: string | null; reviewedAt: string | null; createdAt: string; ruleSet: { id: string; name: string; version: number; verifiedAt: string | null }; preparedById: string; preparedBy: string | null; reviewedBy: string | null }
export interface Assessment { id: string; reference: string; receivedDate: string; objectionDeadline: string | null; amount: string; status: string; notes: string }
export interface TaxDetail extends TaxRecord { engagement: Ref | null; payments: { id: string; date: string; amount: string; reference: string }[]; assessments: Assessment[]; computations: Computation[]; history: { id: string; summary: string; createdAt: string; user: Person | null }[] }
export interface RuleSet { id: string; taxType: string; version: number; name: string; effectiveFrom: string; effectiveTo: string | null; status: string; config: unknown; source: string; verifiedAt: string | null; _count?: { computations: number } }
export interface Obligation { id: string; taxType: string; name: string; frequency: string; dueMonths: number; dueDay: number; isActive: boolean }

export interface AuditRow { id: string; framework: string; periodEnd: string; stage: string; engagement: { id: string; code: string; name: string; endDate: string; client: Ref }; openFindings: number; checklistDone: number; checklistTotal: number; papersApproved: number; papersTotal: number }
export interface Paper { id: string; reference: string; title: string; objective: string; workDone: string; conclusion: string; status: string; preparerId: string; reviewNote: string | null; reviewedAt: string | null; preparer: Person; reviewer: Person | null; evidence: Ref[] }
export interface Finding { id: string; title: string; severity: string; condition: string; effect: string; recommendation: string; managementResponse: string | null; status: string; actions: { id: string; action: string; owner: string; dueDate: string; status: string }[] }
export interface AuditDetail {
  id: string; framework: string; periodEnd: string; stage: string; scope: string; strategy: string; materiality: string; performanceMateriality: string; opinion: string | null; conclusion: string | null; completedAt: string | null;
  engagement: { id: string; code: string; name: string; clientId: string; partnerId: string; client: Ref }; checklist: { id: string; section: string; procedure: string; status: string; note: string }[];
  risks: { id: string; area: string; assertion: string; description: string; inherent: string; control: string; response: string }[]; workingPapers: Paper[]; findings: Finding[];
}

export interface Employee { id: string; number: string; userId: string | null; firstName: string; lastName: string; email: string; phone: string | null; address: string | null; departmentId: string | null; jobTitleId: string | null; managerId: string | null; employmentType: string; status: string; hireDate: string; exitDate: string | null; annualLeaveDays: number; department: Ref | null; jobTitle: Ref | null }
export interface EmployeeDetail extends Employee { manager: Person | null; user: { id: string; email: string; status: string } | null; onboarding: { id: string; title: string; completedAt: string | null }[]; reviews: { id: string; period: string; rating: number; strengths: string; improvements: string; goals: string; createdAt: string }[]; leaveUsed: number }
export interface Compensation { basicSalary: string; allowances: string; annualRent: string; hourlyCost: string; bankDetails: string | null; taxId: string | null }
export interface Structure { departments: (Ref & { _count: { employees: number } })[]; jobTitles: (Ref & { department: { name: string } | null; _count: { employees: number } })[] }
export interface AttendanceRow extends Person { department: { name: string } | null; record: { status: string; clockIn: string | null; clockOut: string | null } | null; onLeave: string | null }
export interface Leave { id: string; type: string; startDate: string; endDate: string; days: number; reason: string; status: string; employee: Person }
export interface Payslip { id: string; runId: string; basic: string; allowances: string; gross: string; pensionEmployee: string; pensionEmployer: string; paye: string; otherDeductions: string; net: string; run: { period: string; payDate: string; status: string } }
export interface PayrollRun { id: string; period: string; payDate: string; status: string; createdById: string; staff: number; gross: string; paye: string; net: string }
export interface PayrollDetail extends Omit<PayrollRun, 'staff' | 'gross' | 'paye' | 'net'> { journalEntryId: string | null; records: (Omit<Payslip, 'run'> & { employee: Person & { number: string } })[] }

export interface DocVersion { id: string; version: number; fileName: string; size: number; mimeType: string; sha256: string; createdAt: string; uploadedBy: Person }
export interface Doc { id: string; name: string; category: string; status: string; restricted: boolean; expiresAt: string | null; folderId: string | null; clientId: string | null; createdById: string; updatedAt: string; client: Ref | null; engagement: Ref | null; versions: DocVersion[] }
export interface DocDetail extends Doc { grants: { userId: string; user?: Person }[]; accessLogs: { id: string; action: string; version: number; createdAt: string; user: Person }[]; canManage: boolean }
export interface Folders { path: Ref[]; folders: (Ref & { client: { name: string } | null; engagement: { name: string } | null; _count: { documents: number; children: number } })[] }

export interface Notice { id: string; type: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }
export interface Announcement { id: string; title: string; body: string; pinned: boolean; expiresAt: string | null; createdAt: string; author: { firstName: string; lastName: string } }
export interface ReportDef { key: string; title: string; description: string; group: string; dates: 'range' | 'asOf' | 'none' }
export interface Report { title: string; subtitle: string; columns: { key: string; label: string; money?: boolean; align?: string }[]; rows: Record<string, string | number | boolean | null>[]; totals?: Record<string, string | number | null> }

export interface User { id: string; email: string; firstName: string; lastName: string; status: string; lastLoginAt: string | null; lockedUntil: string | null; totpEnabledAt: string | null; roles: { role: { id: string; key: string; name: string } }[] }
export interface Role { id: string; key: string; name: string; description: string; isSystem: boolean; userCount: number; permissions: string[] }
export interface Permission { id: string; key: string; module: string; description: string }
export interface LoginEvent { id: string; email: string; success: boolean; reason: string | null; ip: string | null; userAgent: string | null; createdAt: string }
export interface Session { id: string; ip: string | null; userAgent: string | null; createdAt: string; lastUsedAt: string; current: boolean }
export interface Automation { id: string; key: string; name: string; description: string; enabled: boolean; config: { daysBefore?: number[]; daysAfter?: number[]; dayOfMonth?: number; emailClient?: boolean }; runs: { id: string; status: string; affected: number; error: string | null; startedAt: string }[] }
export interface Backup { id: string; status: string; trigger: string; size: number | null; sha256: string | null; error: string | null; startedAt: string; finishedAt: string | null }
export interface Integrations { email: { configured: boolean; host: string | null; from: string; waiting: number; failed: number }; storage: { driver: string; healthy: boolean; bucket: string | null; encryptedAtRest: boolean }; queue: { healthy: boolean } }
