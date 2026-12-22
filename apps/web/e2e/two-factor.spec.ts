import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { codeAt, stepAt } from '../../api/src/core/totp';
import { PASSWORD } from './helpers';

test('two-factor sign-in is set up, then asked for, and a recovery code works once', async ({ page, request }) => {
  // A new person, so that the demo accounts keep signing in with a password alone.
  const api = async (path: string, data: object, token?: string) => { const r = await request.post(`/api/v1${path}`, { data, headers: token ? { authorization: `Bearer ${token}` } : {} }); expect(r.ok(), path).toBe(true); return (await r.json().catch(() => null))?.data; };
  const { accessToken } = await api('/auth/login', { email: 'samuel.ekanem@example.com', password: PASSWORD });
  const roles = (await (await request.get('/api/v1/roles', { headers: { authorization: `Bearer ${accessToken}` } })).json()).data as { id: string; key: string }[];
  const email = `two.factor.${Date.now()}@example.com`; const password = 'A-long-new-phrase-77';
  const { setupUrl } = await api('/users', { email, firstName: 'Two', lastName: 'Factor', roleIds: [roles.find((r) => r.key === 'accountant')!.id] }, accessToken);
  await api('/auth/reset-password', { token: new URL(setupUrl).searchParams.get('token'), password });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const accessible = async () => expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  const enter = async () => { await page.goto('/login'); await page.waitForSelector('html[data-ready]'); await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password); await page.getByRole('button', { name: 'Sign in' }).click(); };
  const leave = async () => { await page.getByRole('button', { name: 'Your account' }).click(); await page.getByRole('menuitem', { name: 'Sign out' }).click(); await expect(page).toHaveURL(/\/login/); };
  const home = page.locator('main#content');
  await enter(); await expect(home).toBeVisible();

  await page.goto('/account?tab=security'); await page.getByRole('button', { name: 'Turn on', exact: true }).click(); const d = page.getByRole('dialog');
  await d.getByLabel(/^Your password/).fill(password); await d.getByRole('button', { name: 'Continue' }).click();
  await expect(d.getByRole('img', { name: /QR code/ })).toBeVisible(); const secret = (await d.getByText(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/).innerText()).replaceAll(' ', '');
  await d.getByLabel(/^Code shown in the app/).fill(codeAt(secret, stepAt())); await d.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByText('Two-factor sign-in is on')).toBeVisible(); await page.waitForTimeout(500); await accessible();
  const recovery = await d.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem').first().innerText(); await d.getByRole('button', { name: 'I have saved them' }).click();
  await expect(page.getByText('10 of 10 recovery codes left.')).toBeVisible();

  await leave(); await enter(); const code = page.getByLabel(/^Sign-in code/); await expect(code).toBeFocused(); await accessible(); await expect(home).toHaveCount(0);
  // The code used during setup is spent, so this is the next one, which the server accepts early.
  await code.fill(codeAt(secret, stepAt() + 1)); await page.getByRole('button', { name: 'Sign in' }).click(); await expect(home).toBeVisible();
  await leave(); await enter(); await code.fill(recovery); await page.getByRole('button', { name: 'Sign in' }).click(); await expect(home).toBeVisible();
  await leave(); await enter(); await code.fill(recovery); await page.getByRole('button', { name: 'Sign in' }).click(); await expect(page.getByRole('alert').filter({ hasText: /already used/ })).toBeVisible();
});
