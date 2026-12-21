import { expect, test } from '@playwright/test';
import { choose, confirm, signIn, toast, unique } from './helpers';

test('a journal is prepared by one person and posted by another', async ({ page, browser }) => {
  const text = unique(); await signIn(page, 'musa.danjuma', '/accounting/journals/new'); await page.getByLabel('Description', { exact: false }).first().fill(text);
  await choose(page, 'Account, line 1', 'Rent'); await page.getByLabel('Debit, line 1').fill('50,000'); await choose(page, 'Account, line 2', 'Main operating'); await page.getByLabel('Credit, line 2').fill('45,000');
  await page.getByRole('button', { name: 'Save draft' }).click(); await expect(page.getByRole('alert').getByText('Debits and credits must be equal')).toBeVisible();
  await page.getByLabel('Credit, line 2').fill('50,000'); await expect(page.getByText('In balance')).toBeVisible(); await page.getByRole('button', { name: 'Save draft' }).click(); await toast(page, 'Draft created');
  await page.getByRole('button', { name: 'Send for posting' }).click(); await expect(page.getByRole('button', { name: 'Return to draft' })).toBeVisible(); await expect(page.getByRole('button', { name: 'Post', exact: true })).toHaveCount(0);
  const other = await (await browser.newContext()).newPage(); await signIn(other, 'tunde.balogun', new URL(page.url()).pathname); await other.getByRole('button', { name: 'Post', exact: true }).click(); await confirm(other, 'Post');
  await toast(other, /Posted as JE-/); await expect(other.getByRole('button', { name: 'Edit' })).toHaveCount(0); await expect(other.getByRole('link', { name: 'Edit' })).toHaveCount(0);
  await other.getByRole('button', { name: 'Reverse' }).click(); await other.getByLabel(/^Reason/).fill('Entered twice'); await other.getByRole('button', { name: 'Reverse entry' }).click(); await toast(other, 'Entry reversed'); await expect(other.getByText('Reversed').first()).toBeVisible();
});
test('an invoice is drafted, issued, part paid, settled and downloaded', async ({ page }) => {
  await signIn(page, 'tunde.balogun', '/invoices/new'); await choose(page, /^Client/, 'Bluewater'); await page.getByLabel('Description, line 1').fill(unique()); await page.getByLabel('Quantity, line 1').fill('2'); await page.getByLabel('Unit price, line 1').fill('100,000');
  await expect(page.getByTestId('total')).toContainText('215,000.00'); await page.getByRole('button', { name: 'Save draft' }).click(); await toast(page, 'Draft created');
  await page.getByRole('button', { name: 'Issue' }).click(); await confirm(page, 'Issue'); await toast(page, /Issued as INV-/);
  const pay = async (amount: string, withheld: string) => { await page.getByRole('button', { name: 'Record payment' }).click(); const d = page.getByRole('dialog', { name: 'Record a payment' }); await choose(page, /^Into account/, 'Main operating'); await d.getByLabel(/^Amount received/).fill(amount); await d.getByLabel(/^Tax withheld/).fill(withheld); await d.getByRole('button', { name: 'Save' }).click(); await expect(d).toBeHidden(); };
  await pay('100000', '10000'); await expect(page.getByText('Partially paid').first()).toBeVisible(); await pay('105000', '0'); await expect(page.getByText('Paid', { exact: true }).first()).toBeVisible();
  const file = page.waitForEvent('download'); await page.getByRole('button', { name: 'PDF' }).click(); expect((await file).suggestedFilename()).toMatch(/INV-.*\.pdf$/);
});
test('a bank statement is imported once, however often the file is loaded', async ({ page }) => {
  const text = unique(); await signIn(page, 'tunde.balogun', '/accounting/banks'); await page.getByRole('link', { name: /Main operating/ }).first().click(); await expect(page.getByRole('button', { name: 'Import statement' })).toBeVisible();
  const load = async () => { await page.getByRole('button', { name: 'Import statement' }).click(); const d = page.getByRole('dialog'); const today = new Date().toISOString().slice(0, 10); await d.getByLabel('Statement file').setInputFiles({ name: 's.csv', mimeType: 'text/csv', buffer: Buffer.from(`Date,Narration,Debit,Credit\n${today},${text},1234.56,\n`) }); await expect(d.getByText(text)).toBeVisible(); await d.getByRole('button', { name: 'Import', exact: true }).click(); await expect(d).toBeHidden(); };
  await load(); await expect(page.getByRole('main').getByText(text)).toHaveCount(1); await load(); await expect(page.getByRole('main').getByText(text)).toHaveCount(1);
});
test('an expense above the limit waits for a partner', async ({ page, browser }) => {
  const text = unique(); await signIn(page, 'blessing.udo', '/accounting/expenses'); await page.getByRole('button', { name: /New expense/ }).click(); const d = page.getByRole('dialog', { name: 'New expense' });
  await choose(page, /^Kind of expense/, 'Travel'); await choose(page, /^Paid from/, 'Main operating'); await d.getByLabel(/^What it was for/).fill(text); await d.getByLabel(/^Amount/).fill('2000000'); await d.getByRole('button', { name: 'Save' }).click(); await expect(d).toBeHidden();
  const row = page.getByRole('row').filter({ hasText: text }); await expect(row).toBeVisible();
  const other = await (await browser.newContext()).newPage(); await signIn(other, 'chinedu.okafor', '/accounting/expenses'); const theirs = other.getByRole('row').filter({ hasText: text }); await theirs.getByRole('button', { name: 'Actions' }).click(); await other.getByRole('menuitem', { name: /Approve/ }).click(); await other.getByRole('dialog').or(other.getByRole('alertdialog')).getByRole('button', { name: /Approve/ }).click(); await expect(theirs).toContainText('Approved');
});
