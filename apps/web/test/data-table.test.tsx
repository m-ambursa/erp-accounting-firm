import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DataTable } from '@/components/app/data-table';
import { show, stubApi } from './helpers';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/x', useSearchParams: () => new URLSearchParams() }));
const page = (data: unknown[], total = data.length) => ({ body: { data, meta: { page: 1, pageSize: 20, total, pageCount: Math.ceil(total / 20) } } });
const table = <DataTable<{ id: string; name: string }> local path="/clients" caption="Clients" columns={[{ key: 'name', label: 'Name', sort: 'name', cell: (c) => c.name }]} empty={{ title: 'No clients yet' }} />;
describe('DataTable', () => {
  it('asks the API to sort, page and search', async () => {
    const calls = stubApi(() => page([{ id: '1', name: 'Zuma' }], 45)); show(table); await screen.findByText('Zuma');
    await userEvent.click(screen.getByRole('button', { name: /Name/ })); await waitFor(() => expect(calls.at(-1)?.path).toMatch(/sort=-?name/));
    await userEvent.click(screen.getByRole('button', { name: 'Next page' })); await waitFor(() => expect(calls.at(-1)?.path).toContain('page=2'));
    await userEvent.type(screen.getByRole('searchbox'), 'zu'); await waitFor(() => { expect(calls.at(-1)?.path).toContain('q=zu'); expect(calls.at(-1)?.path).not.toContain('page=2'); });
  });
  it('says when there is nothing', async () => { stubApi(() => page([])); show(table); expect(await screen.findByText('No clients yet')).toBeVisible(); });
  it('explains a failure and can try again', async () => {
    let ok = false; stubApi(() => (ok ? page([{ id: '1', name: 'Zuma' }]) : { status: 500 })); show(table); await screen.findByText(/could not complete/); ok = true;
    await userEvent.click(screen.getByRole('button', { name: /try again/i })); expect(await screen.findByText('Zuma')).toBeVisible();
  });
});
