import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'Demo-Ledger-2026';
export const unique = () => `E2E ${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
export async function signIn(page: Page, who: string, to = '/') {
  await page.goto(to); await page.waitForSelector('html[data-ready]');
  await page.getByLabel('Email').fill(`${who}@example.com`); await page.getByLabel('Password').fill(PASSWORD); await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('main#content')).toBeVisible();
}
/** Picks from a searchable list. */
export async function choose(page: Page, label: string | RegExp, search: string) {
  await page.getByRole('combobox', { name: label }).click(); await page.getByPlaceholder(/search/i).last().fill(search); await page.getByRole('option', { name: new RegExp(search, 'i') }).first().click();
}
export const confirm = (page: Page, action: string) => page.getByRole('alertdialog').getByRole('button', { name: action, exact: true }).click();
export const toast = (page: Page, text: string | RegExp) => expect(page.getByText(text).first()).toBeVisible();
