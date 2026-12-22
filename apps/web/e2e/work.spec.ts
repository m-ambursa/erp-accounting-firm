import { expect, test } from '@playwright/test';
import { choose, signIn, toast, unique } from './helpers';

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
test('a client is added, found and edited', async ({ page }) => {
  const name = unique(); await signIn(page, 'amina.bello', '/clients'); await page.getByRole('button', { name: 'New client' }).click(); const d = page.getByRole('dialog'); await d.getByLabel(/^(Name|Client name|Company name)/).fill(name); await d.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible(); await page.getByRole('button', { name: 'Edit' }).click(); await page.getByRole('dialog').getByLabel(/^Industry/).fill('Shipping'); await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await expect(page.getByText('Shipping')).toBeVisible();
  await page.goto('/clients'); await page.getByRole('searchbox').fill(name); await expect(page.getByRole('link', { name })).toBeVisible(); await expect(page.getByRole('row')).toHaveCount(2);
});
test('a task is assigned, noticed and finished', async ({ page, browser }) => {
  const title = unique(); await signIn(page, 'halima.yusuf', '/tasks'); await page.getByRole('button', { name: 'New task' }).click(); const d = page.getByRole('dialog', { name: 'New task' }); await d.getByLabel(/^(Title|Task)/).fill(title); await choose(page, /^Assigned to/, 'Emeka'); await d.getByLabel(/^Due/).fill(day(3)); await d.getByRole('button', { name: 'Save' }).click(); await expect(d).toBeHidden();
  const other = await (await browser.newContext()).newPage(); await signIn(other, 'emeka.nwosu', '/notifications'); await expect(other.getByText(title).first()).toBeVisible();
  await other.goto('/tasks'); await other.getByRole('searchbox').fill(title); await other.getByRole('button', { name: title }).click(); await other.getByRole('dialog').getByRole('combobox', { name: 'Status' }).click(); await other.getByRole('option', { name: 'Done' }).click(); await toast(other, 'Task updated'); await other.getByRole('button', { name: 'Close', exact: true }).click(); await expect(other.getByRole('row').filter({ hasText: title })).toContainText('Done');
});
test('a VAT computation is prepared by one person and approved by another', async ({ page, browser }) => {
  await signIn(page, 'kunle.ogunleye', '/tax?taxType=VAT&status=NOT_STARTED'); await page.getByRole('main').getByRole('table').getByRole('link').first().click(); await page.getByRole('button', { name: /^(New computation|Compute)/ }).first().click(); const d = page.getByRole('dialog');
  await d.getByLabel(/^Taxable supplies/).fill('10,000,000'); await d.getByLabel(/^Input VAT/).fill('150,000'); await d.getByRole('button', { name: 'Compute' }).click(); await toast(page, 'Computation saved for review'); await expect(page.getByText('600,000.00').first()).toBeVisible(); await expect(page.getByText('They are not tax advice', { exact: false })).toBeVisible(); await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  const other = await (await browser.newContext()).newPage(); await signIn(other, 'folake.adeyemi', new URL(page.url()).pathname); await other.getByRole('button', { name: 'Approve' }).click(); await other.getByRole('dialog').getByRole('button', { name: 'Approve' }).click(); await toast(other, 'Computation approved'); await expect(other.getByRole('button', { name: 'Mark as filed' })).toBeVisible();
});
test('a document is uploaded, versioned and downloaded', async ({ page }) => {
  const name = unique(); await signIn(page, 'folake.adeyemi', '/documents'); await page.getByRole('button', { name: /^Upload/ }).first().click(); const d = page.getByRole('dialog'); await d.locator('input[type=file]').setInputFiles({ name: `${name}.csv`, mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2\n') }); await d.getByRole('button', { name: /^Upload|^Save/ }).last().click(); await expect(d).toBeHidden();
  await page.getByRole('searchbox').fill(name); await page.getByRole('button', { name: new RegExp(name) }).first().click(); const file = page.waitForEvent('download'); await page.getByRole('dialog').getByRole('button', { name: /^Download/ }).first().click(); expect((await file).suggestedFilename()).toContain('.csv');
});
test('leave is requested and decided', async ({ page, browser }) => {
  const reason = unique(); await signIn(page, 'zainab.lawal', '/leave'); await page.getByRole('button', { name: 'Request leave' }).click(); const d = page.getByRole('dialog'); const start = 40 + Math.floor(Math.random() * 300); await d.getByLabel(/^First day/).fill(day(start)); await d.getByLabel(/^Last day/).fill(day(start + 3)); await d.getByLabel(/^Reason/).fill(reason); await d.getByRole('button', { name: 'Send request' }).click(); await toast(page, 'Request sent');
  const other = await (await browser.newContext()).newPage(); await signIn(other, 'grace.effiong', '/leave?scope=team'); const row = other.getByRole('row').filter({ hasText: reason }); await row.getByRole('button', { name: 'Actions' }).click(); await other.getByRole('menuitem', { name: 'Approve' }).click(); await other.getByRole('dialog').getByRole('button', { name: 'Approve' }).click(); await expect(row).toContainText('Approved');
});
test('time is logged and sent for approval', async ({ page }) => {
  const text = unique(); await signIn(page, 'emeka.nwosu', '/timesheets'); await page.getByRole('button', { name: 'Record time' }).first().click(); const d = page.getByRole('dialog', { name: 'Record time' }); await page.getByRole('combobox', { name: /^Engagement/ }).click(); await page.getByRole('option').first().click(); await d.getByLabel(/^Hours/).fill('1.5'); await d.getByLabel(/^What you did/).fill(text); await d.getByRole('button', { name: 'Save' }).click(); await expect(d).toBeHidden(); await expect(page.getByText(text).first()).toBeVisible();
});
test('works on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await signIn(page, 'amina.bello'); await page.getByRole('button', { name: 'Open menu' }).click(); await page.getByRole('dialog').getByRole('link', { name: 'Clients' }).click(); await expect(page.getByRole('heading', { name: 'Clients', level: 1 })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('opening a record straight after typing in the search box keeps both', async ({ page }) => {
  // Clicks in the page itself, well inside the pause before the search is applied.
  const typeThenClick = (selector: string) => page.evaluate((s) => {
    const box = document.querySelector<HTMLInputElement>('main input[type=search]')!; const target = document.querySelector<HTMLElement>(s)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'a'); box.dispatchEvent(new Event('input', { bubbles: true }));
    return new Promise<void>((ok) => setTimeout(() => { target.click(); ok(); }, 280));
  }, selector);
  await signIn(page, 'amina.bello', '/tasks'); await expect(page.locator('main tbody td button').first()).toBeVisible();
  await typeThenClick('main tbody td button'); await page.waitForTimeout(1_000); await expect(page.getByRole('dialog')).toBeVisible(); await expect(page).toHaveURL(/q=a/); await expect(page).toHaveURL(/task=/);
  await page.goto('/clients'); await expect(page.locator('main tbody td a').first()).toBeVisible();
  await typeThenClick('main tbody td a'); await page.waitForTimeout(1_000); await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}/); await page.goBack(); await expect(page).toHaveURL(/\/clients\?q=a/);
});
