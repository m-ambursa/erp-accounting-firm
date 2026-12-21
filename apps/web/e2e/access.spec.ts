import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { signIn, toast } from './helpers';

test('sends visitors to sign in, then back to the page they wanted', async ({ page }) => {
  await signIn(page, 'amina.bello', '/clients?status=ACTIVE'); await expect(page).toHaveURL(/\/clients\?status=ACTIVE/); await expect(page.getByRole('heading', { name: 'Clients', level: 1 })).toBeVisible();
});
test('refuses a wrong password without saying which part was wrong', async ({ page }) => {
  await page.goto('/login'); await page.waitForSelector('html[data-ready]'); await page.getByLabel('Email').fill('nobody@example.com'); await page.getByLabel('Password').fill('wrong-password-1'); await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /email or password/i })).toBeVisible();
});
test('keeps the session across a reload and ends it on sign out', async ({ page }) => {
  await signIn(page, 'musa.danjuma'); await page.reload(); await expect(page.locator('main#content')).toBeVisible();
  await page.getByRole('button', { name: 'Your account' }).click(); await page.getByRole('menuitem', { name: 'Sign out' }).click(); await expect(page).toHaveURL(/\/login/);
  await page.goto('/clients'); await expect(page).toHaveURL(/\/login/);
});
test('shows each role only its own areas', async ({ page }) => {
  await signIn(page, 'grace.effiong'); const nav = page.getByRole('navigation', { name: 'Main' }); await expect(nav.getByText('People')).toBeVisible(); await expect(nav.getByText('Billing')).toHaveCount(0);
  await nav.getByText('Accounting').click(); await expect(nav.getByRole('link')).not.toHaveCount(0); await expect(nav.getByRole('link', { name: 'Journal entries' })).toHaveCount(0);
  await page.goto('/accounting/journals'); await expect(page.getByText(/do not have (access|permission)/i).first()).toBeVisible();
});
test('gives the system administrator no financial records', async ({ page }) => {
  await signIn(page, 'samuel.ekanem'); await expect(page.getByText('Outstanding invoices')).toHaveCount(0); await page.goto('/invoices'); await expect(page.getByText(/do not have (access|permission)/i).first()).toBeVisible();
});
test('saves firm settings', async ({ page }) => {
  await signIn(page, 'samuel.ekanem', '/admin/settings'); const phone = page.getByLabel('Phone'); const value = `+234 800 ${Date.now().toString().slice(-7)}`; await phone.fill(value); await page.getByRole('button', { name: 'Save' }).first().click();
  await toast(page, 'Firm profile saved'); await page.reload(); await expect(page.getByLabel('Phone')).toHaveValue(value);
});
test('creates a user, who chooses a password from the link', async ({ page, browser }) => {
  const email = `e2e.${Date.now()}@example.com`; await signIn(page, 'samuel.ekanem', '/admin/users'); await page.getByRole('button', { name: 'New user' }).click();
  await page.getByLabel('First name').fill('Test'); await page.getByLabel('Last name').fill('Person'); await page.getByLabel(/^Email/).fill(email); await page.getByRole('checkbox', { name: /^HR Manager/ }).click(); await page.getByRole('button', { name: 'Save' }).click();
  const url = new URL(await page.getByRole('textbox', { name: 'Password link' }).inputValue()); const other = await (await browser.newContext()).newPage(); await other.goto(url.pathname + url.search + url.hash); await other.waitForSelector('html[data-ready]');
  await other.getByLabel(/^New password/).fill('A-long-new-phrase-77'); await other.getByLabel(/^Repeat new password/).fill('A-long-new-phrase-77'); await other.getByRole('button', { name: /password/i }).click();
  await other.getByRole('link', { name: 'Sign in' }).click(); await expect(other).toHaveURL(/login/); await other.waitForSelector('html[data-ready]'); await other.getByLabel('Email').fill(email); await other.getByLabel('Password').fill('A-long-new-phrase-77'); await other.getByRole('button', { name: 'Sign in' }).click(); await expect(other.locator('main#content')).toBeVisible();
});
for (const theme of ['light', 'dark'] as const) test(`main pages meet WCAG AA in the ${theme} theme`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' }); await signIn(page, 'amina.bello');
  for (const path of ['/', '/clients', '/invoices', '/accounting/statements', '/tax', '/documents', '/reports', '/notifications']) {
    await page.goto(path); await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); await expect(page.getByRole('status', { name: 'Loading' })).toHaveCount(0);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect.soft(violations.map((v) => `${path} ${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? ''}`).join(' | ')}`)).toEqual([]);
  }
});
