import { createHmac } from 'node:crypto';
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
/** What an authenticator app would show, now or a number of codes ahead. Written apart from the server's version, so each checks the other. */
export function authenticator(secret: string, ahead = 0) {
  const bits = [...secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.from((Math.floor(Date.now() / 30_000) + ahead).toString(16).padStart(16, '0'), 'hex');
  const mac = createHmac('sha1', key).update(counter).digest(); const start = mac.at(-1)! % 16;
  return ((mac.readUInt32BE(start) % 2 ** 31) % 1_000_000).toString().padStart(6, '0');
}
