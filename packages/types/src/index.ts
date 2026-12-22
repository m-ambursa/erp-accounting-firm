/** Every permission the API checks. Seeded into the database; roles hold any subset. */
export const PERMISSIONS = {
  'dashboard.view': 'See the dashboard',
  'dashboard.financials': 'See revenue, expense and receivable figures on the dashboard',
  'clients.read': 'See assigned clients',
  'clients.read_all': 'See every client, not only assigned ones',
  'clients.write': 'Create and edit clients',
  'clients.archive': 'Archive and restore clients',
  'engagements.read': 'See assigned engagements and their tasks',
  'engagements.read_all': 'See every engagement',
  'engagements.write': 'Create engagements, assign teams and plan work',
  'engagements.financials': 'See engagement fees, costs and profitability',
  'time.own': 'Record own time',
  'time.approve': 'Review and approve time for engagements in scope',
  'invoices.read': 'See invoices, receipts and credit notes',
  'invoices.write': 'Prepare draft and recurring invoices',
  'invoices.issue': 'Issue and void invoices and raise credit notes',
  'payments.record': 'Record and reverse client payments',
  'accounting.read': 'See the ledger, journals and financial statements',
  'accounting.write': 'Prepare journals and maintain the chart of accounts',
  'accounting.post': 'Post and reverse journals',
  'accounting.reconcile': 'Import statements and reconcile bank accounts',
  'accounting.periods': 'Open and close accounting periods and years',
  'accounting.approve_statements': 'Approve financial statements',
  'payables.read': 'See vendors, bills and all expenses',
  'payables.write': 'Enter vendors and bills',
  'payables.approve': 'Approve and pay bills',
  'expenses.submit': 'Submit expenses',
  'expenses.approve': 'Approve expenses',
  'tax.read': 'See tax records for clients in scope',
  'tax.write': 'Prepare tax records and computations',
  'tax.review': 'Review computations and file returns',
  'tax.rules': 'Maintain and verify versioned tax rules',
  'audit.read': 'See audits in scope',
  'audit.write': 'Prepare audit plans, working papers and findings',
  'audit.review': 'Approve working papers and complete audits',
  'hr.read': 'See employee records',
  'hr.write': 'Maintain employee records, attendance and reviews',
  'hr.leave': 'Approve leave for all staff',
  'payroll.read': 'See pay and payroll',
  'payroll.run': 'Prepare payroll',
  'payroll.approve': 'Approve payroll and post it',
  'documents.read': 'See documents for records in scope',
  'documents.write': 'Upload documents and new versions',
  'documents.approve': 'Approve or reject documents',
  'documents.restricted': 'Open restricted documents without a personal grant',
  'communication.announce': 'Publish announcements',
  'reports.operational': 'Run operational reports',
  'reports.financial': 'Run financial reports',
  'admin.users': 'Manage user accounts',
  'admin.roles': 'Manage roles and assign any role',
  'admin.settings': 'Change firm settings and automation',
  'admin.logs': 'See the audit log and login activity',
  'admin.backups': 'Run and download backups',
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;
export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];

export interface RoleDefinition { key: string; name: string; description: string; permissions: PermissionKey[] }

const base: PermissionKey[] = ['dashboard.view', 'time.own', 'expenses.submit', 'documents.read'];
const all = (prefix: string) => PERMISSION_KEYS.filter((k) => k.startsWith(prefix));

export const ROLES: RoleDefinition[] = [
  {
    key: 'super_admin', name: 'Super Administrator',
    description: 'Runs the system: users, roles, settings, logs and backups. No access to financial or HR records by default.',
    permissions: [...base, 'clients.read', 'engagements.read', 'communication.announce', ...all('admin.')],
  },
  { key: 'managing_partner', name: 'Managing Partner', description: 'Full access to the firm’s work and records.', permissions: PERMISSION_KEYS.filter((k) => k !== 'admin.backups') },
  {
    key: 'partner', name: 'Partner', description: 'Leads engagements and approves work and financial statements.',
    permissions: [...base, 'dashboard.financials', ...all('clients.'), ...all('engagements.'), 'time.approve', 'invoices.read', 'invoices.write', 'invoices.issue',
      'accounting.read', 'accounting.approve_statements', 'payables.read', 'payables.approve', 'expenses.approve', 'tax.read', 'tax.write', 'tax.review', 'audit.read', 'audit.write', 'audit.review',
      'documents.write', 'documents.approve', 'documents.restricted', 'communication.announce', 'reports.operational', 'reports.financial'],
  },
  {
    key: 'finance_manager', name: 'Finance Manager', description: 'Runs the firm’s own books, billing, payables and payroll approval.',
    permissions: [...base, 'dashboard.financials', 'clients.read', 'clients.read_all', 'engagements.read', 'engagements.read_all', 'engagements.financials',
      'invoices.read', 'invoices.write', 'invoices.issue', 'payments.record', 'accounting.read', 'accounting.write', 'accounting.post', 'accounting.reconcile', 'accounting.periods',
      ...all('payables.'), 'expenses.approve', 'payroll.read', 'payroll.approve', 'documents.write', 'documents.approve', 'reports.operational', 'reports.financial'],
  },
  {
    key: 'senior_accountant', name: 'Senior Accountant', description: 'Prepares and posts journals and supervises assigned engagements.',
    permissions: [...base, 'clients.read', 'clients.write', 'engagements.read', 'engagements.write', 'time.approve', 'invoices.read', 'invoices.write', 'payments.record',
      'accounting.read', 'accounting.write', 'accounting.post', 'accounting.reconcile', 'payables.read', 'payables.write', 'tax.read', 'tax.write', 'documents.write', 'reports.operational', 'reports.financial'],
  },
  {
    key: 'accountant', name: 'Accountant', description: 'Works on assigned clients and prepares draft journals.',
    permissions: [...base, 'clients.read', 'engagements.read', 'invoices.read', 'accounting.read', 'accounting.write', 'payables.read', 'payables.write', 'tax.read', 'tax.write', 'documents.write'],
  },
  {
    key: 'audit_manager', name: 'Audit Manager', description: 'Plans, reviews and completes audits.',
    permissions: [...base, 'clients.read', 'engagements.read', 'engagements.write', 'time.approve', 'audit.read', 'audit.write', 'audit.review', 'documents.write', 'documents.approve', 'reports.operational'],
  },
  { key: 'auditor', name: 'Auditor', description: 'Carries out audit work on assigned engagements.', permissions: [...base, 'clients.read', 'engagements.read', 'audit.read', 'audit.write', 'documents.write'] },
  { key: 'tax_consultant', name: 'Tax Consultant', description: 'Prepares and reviews tax work and maintains tax rules.', permissions: [...base, 'clients.read', 'engagements.read', ...all('tax.'), 'documents.write', 'reports.operational'] },
  { key: 'hr_manager', name: 'HR Manager', description: 'Maintains staff records, leave and payroll preparation.', permissions: [...base, ...all('hr.'), 'payroll.read', 'payroll.run', 'documents.write', 'communication.announce'] },
  { key: 'admin_officer', name: 'Administrative Officer', description: 'Client administration and documents. No financial access.', permissions: [...base, 'clients.read', 'clients.read_all', 'clients.write', 'documents.write', 'communication.announce'] },
  {
    key: 'readonly_auditor', name: 'Read-only Auditor', description: 'Sees records across the firm without changing any.',
    permissions: ['dashboard.view', 'dashboard.financials', 'clients.read', 'clients.read_all', 'engagements.read', 'engagements.read_all', 'engagements.financials', 'invoices.read',
      'accounting.read', 'payables.read', 'tax.read', 'audit.read', 'documents.read', 'reports.operational', 'reports.financial', 'admin.logs'],
  },
];

export const NOTIFICATION_TYPES = {
  task_assigned: 'A task is assigned to me',
  mention: 'Someone mentions me',
  approval: 'Something needs my approval, or mine was decided',
  tax_deadline: 'Tax deadlines',
  invoice: 'Overdue invoices',
  engagement: 'Engagement deadlines',
  document: 'Documents about to expire',
  announcement: 'Announcements',
  reminder: 'Monthly reporting reminders',
} as const;
export type NotificationType = keyof typeof NOTIFICATION_TYPES;

export interface CurrentUser {
  id: string; email: string; firstName: string; lastName: string;
  roles: { key: string; name: string }[]; permissions: PermissionKey[]; mustChangePassword: boolean; employeeId: string | null;
  twoFactor: { enabled: boolean; /** The firm requires it. */ required: boolean; recoveryCodesLeft: number };
}
export interface PageMeta { page: number; pageSize: number; total: number; pageCount: number }
export interface ApiErrorBody { error: { code: string; message: string; details?: unknown; requestId?: string } }
