import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Login from '@/app/(auth)/login/page';
import { TwoFactorSetup } from '@/components/app/two-factor';
import { AuthProvider, setupPath } from '@/lib/auth';
import { show, stubApi } from './helpers';

const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }), useSearchParams: () => new URLSearchParams('next=/clients') }));
const me = { id: 'u', email: 'a@b.co', firstName: 'A', lastName: 'B', roles: [], permissions: [], mustChangePassword: false, employeeId: null, twoFactor: { enabled: true, required: true, recoveryCodesLeft: 10 } };
const refuse = (status: number, code: string, message = code) => ({ status, body: { error: { code, message } } });

describe('signing in with two-factor', () => {
  it('asks for a code after the password, survives a wrong one, then continues', async () => {
    const calls = stubApi((c) => {
      const b = c.body as { code?: string } | undefined;
      if (c.path === '/auth/refresh') return refuse(401, 'UNAUTHENTICATED');
      if (c.path === '/auth/login') return !b?.code ? refuse(401, 'TWO_FACTOR_REQUIRED') : b.code === '123456' ? { body: { data: { accessToken: 't' } } } : refuse(401, 'BAD_CODE', 'That code is wrong');
      return { body: { data: me } };
    });
    show(<AuthProvider><Login /></AuthProvider>); const user = userEvent.setup();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled());
    await user.type(screen.getByLabelText('Email'), 'a@b.co'); await user.type(screen.getByLabelText('Password'), 'secret-phrase'); await user.click(screen.getByRole('button', { name: 'Sign in' }));
    const code = await screen.findByLabelText(/^Sign-in code/); expect(code).toHaveFocus(); expect(screen.queryByLabelText('Password')).toBeNull();
    const sent = () => calls.filter((c) => c.path === '/auth/login').length;
    await user.click(screen.getByRole('button', { name: 'Sign in' })); expect(await screen.findByText('Required')).toBeVisible(); expect(sent()).toBe(1);
    await user.type(code, '999999{Enter}'); expect(await screen.findByText('That code is wrong')).toBeVisible(); expect(code).toHaveValue('');
    await user.type(code, '123 456{Enter}'); await waitFor(() => expect(replace).toHaveBeenCalledWith('/clients'));
    expect(calls.filter((c) => c.path === '/auth/login').at(-1)?.body).toEqual({ email: 'a@b.co', password: 'secret-phrase', code: '123456' });
  });
});

describe('setting it up', () => {
  it('goes from password to app to recovery codes, and waits until they are saved', async () => {
    const codes = Array.from({ length: 10 }, (_, i) => `aaaa-bbbb-cccc-ddd${i}`); const done = vi.fn();
    const calls = stubApi((c) => (c.path.endsWith('/setup') ? { body: { data: { secret: 'ABCDEFGH', uri: 'otpauth://totp/x?secret=ABCDEFGH' } } } : { body: { data: { recoveryCodes: codes } } }));
    show(<TwoFactorSetup enabled={false} onDone={done} />); const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^Your password/), 'secret-phrase'); await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('ABCD EFGH')).toBeVisible();
    await user.type(screen.getByLabelText(/^Code shown in the app/), '12'); await user.click(screen.getByRole('button', { name: 'Turn on' })); expect(await screen.findByText('Enter the 6 digits from your app')).toBeVisible();
    await user.type(screen.getByLabelText(/^Code shown in the app/), '3456'); await user.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(within(await screen.findByRole('list', { name: 'Recovery codes' })).getAllByRole('listitem')).toHaveLength(10); expect(done).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'I have saved them' })); expect(done).toHaveBeenCalledOnce();
    expect(calls.map((c) => c.body)).toEqual([{ password: 'secret-phrase' }, { code: '123456' }]);
  });
  it('sends people to setup only when the firm requires it, after a new password', () => {
    const u = (mustChangePassword: boolean, enabled: boolean, required: boolean) => setupPath({ ...me, mustChangePassword, twoFactor: { enabled, required, recoveryCodesLeft: 0 } });
    expect([u(true, false, true), u(false, false, true), u(false, true, true), u(false, false, false)]).toEqual(['/change-password', '/two-factor', null, null]);
  });
});
