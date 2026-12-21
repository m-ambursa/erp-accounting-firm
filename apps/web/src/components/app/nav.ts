import type { PermissionKey } from '@ap/types';
import { BriefcaseBusiness, ChartNoAxesColumn, ClipboardCheck, Clock3, FolderOpen, House, Landmark, ListTodo, Receipt, Scale, ShieldCheck, Users, UsersRound, type LucideIcon } from 'lucide-react';

export interface NavLink { href: string; label: string; needs?: PermissionKey[] }
export interface NavGroup extends NavLink { icon: LucideIcon; children?: NavLink[] }
/** `needs` lists alternatives: holding any one shows the link. */
export const NAV: NavGroup[] = [
  { href: '/', label: 'Dashboard', icon: House, needs: ['dashboard.view'] },
  { href: '/clients', label: 'Clients', icon: Users, needs: ['clients.read'] },
  { href: '/engagements', label: 'Engagements', icon: BriefcaseBusiness, needs: ['engagements.read'] },
  { href: '/tasks', label: 'Tasks', icon: ListTodo },
  { href: '/timesheets', label: 'Timesheets', icon: Clock3, needs: ['time.own'] },
  { href: '/tax', label: 'Tax', icon: Landmark, needs: ['tax.read'], children: [{ href: '/tax', label: 'Returns' }, { href: '/tax/rules', label: 'Rules and calendar' }] },
  { href: '/audit', label: 'Audit', icon: ClipboardCheck, needs: ['audit.read'] },
  { href: '/invoices', label: 'Billing', icon: Receipt, needs: ['invoices.read'], children: [{ href: '/invoices', label: 'Invoices' }, { href: '/payments', label: 'Payments' }, { href: '/invoices/recurring', label: 'Recurring' }] },
  { href: '/accounting', label: 'Accounting', icon: Scale, children: [
    { href: '/accounting', label: 'Chart of accounts', needs: ['accounting.read'] }, { href: '/accounting/ledger', label: 'General ledger', needs: ['accounting.read'] }, { href: '/accounting/journals', label: 'Journal entries', needs: ['accounting.read'] },
    { href: '/accounting/banks', label: 'Bank accounts', needs: ['accounting.read'] }, { href: '/accounting/payables', label: 'Bills and vendors', needs: ['payables.read'] }, { href: '/accounting/expenses', label: 'Expenses', needs: ['expenses.submit'] },
    { href: '/accounting/statements', label: 'Financial statements', needs: ['accounting.read'] }, { href: '/accounting/periods', label: 'Periods', needs: ['accounting.read'] }] },
  { href: '/employees', label: 'People', icon: UsersRound, children: [{ href: '/employees', label: 'Employees', needs: ['hr.read'] }, { href: '/employees/attendance', label: 'Attendance' }, { href: '/leave', label: 'Leave' }, { href: '/payroll', label: 'Payroll' }] },
  { href: '/documents', label: 'Documents', icon: FolderOpen, needs: ['documents.read'] },
  { href: '/reports', label: 'Reports', icon: ChartNoAxesColumn, needs: ['reports.operational', 'reports.financial'] },
  { href: '/admin/users', label: 'Administration', icon: ShieldCheck, children: [
    { href: '/admin/users', label: 'Users', needs: ['admin.users'] }, { href: '/admin/roles', label: 'Roles', needs: ['admin.roles'] }, { href: '/admin/settings', label: 'Firm settings', needs: ['admin.settings'] },
    { href: '/admin/automation', label: 'Automation', needs: ['admin.settings'] }, { href: '/admin/backups', label: 'Backups', needs: ['admin.backups'] }, { href: '/admin/audit-log', label: 'Audit log', needs: ['admin.logs'] }] },
];
export function visibleNav(can: (k: PermissionKey) => boolean): NavGroup[] {
  const ok = (l: NavLink) => !l.needs || l.needs.some(can);
  return NAV.filter(ok).flatMap((g) => { if (!g.children) return [g]; const children = g.children.filter(ok); return children.length ? [{ ...g, href: children[0]!.href, children }] : []; });
}
const under = (path: string, href: string) => path === href || (href !== '/' && path.startsWith(`${href}/`));
/** The most specific link wins, so /tax/rules does not also light up /tax. */
export const activeLink = (path: string, links: NavLink[]) => links.filter((l) => under(path, l.href)).sort((a, b) => b.href.length - a.href.length)[0];
