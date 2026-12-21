import { invoiceSchema, journalSchema, vendorSchema } from '@ap/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RecordForm } from '@/components/app/form';
import { JournalTotals, LineItems, netOf, SaleTotals } from '@/components/app/lines';
import { show, stubApi } from './helpers';

const name = [{ name: 'name', label: 'Name', required: true }, { name: 'email', label: 'Email', type: 'email' as const }];
describe('RecordForm', () => {
  it('checks the same rules as the API before sending anything', async () => {
    const calls = stubApi(() => ({})); show(<RecordForm schema={vendorSchema} fields={name} submit={{ path: '/vendors', success: 'Saved' }} />);
    await userEvent.type(screen.getByLabelText('Email'), 'nope'); await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByLabelText(/Name/)).toHaveAttribute('aria-invalid', 'true')); expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true'); expect(calls).toHaveLength(0);
  });
  it('sends valid values and reports back', async () => {
    const calls = stubApi(() => ({ body: { data: { id: '1' } } })); const done = vi.fn(); show(<RecordForm schema={vendorSchema} fields={name} submit={{ path: '/vendors', success: 'Saved' }} onDone={done} />);
    await userEvent.type(screen.getByLabelText(/Name/), 'Acme'); await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(done).toHaveBeenCalledWith({ id: '1' })); expect(calls[0]).toMatchObject({ method: 'POST', path: '/vendors', body: { name: 'Acme' } });
  });
  it('puts a refusal from the server next to its field and keeps what was typed', async () => {
    stubApi(() => ({ status: 422, body: { error: { code: 'VALIDATION', message: 'Check the form.', details: [{ path: 'name', message: 'Already used' }] } } })); show(<RecordForm schema={vendorSchema} fields={name} submit={{ path: '/vendors', success: 'Saved' }} />);
    await userEvent.type(screen.getByLabelText(/Name/), 'Acme'); await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Already used')).toBeVisible(); expect(screen.getByLabelText(/Name/)).toHaveValue('Acme');
  });
});
describe('line items', () => {
  it('totals an invoice the way the API does', async () => {
    stubApi(() => ({ body: { data: [] } }));
    show(<RecordForm schema={invoiceSchema} fields={[]} submit={{ path: '/invoices', success: 'Saved' }} values={{ items: [{ description: 'Audit', quantity: '3', unitPrice: '100000.55', discountPct: '10', taxRate: '7.5' }] }}><LineItems name="items" blank={{ description: '', quantity: '1', unitPrice: '', discountPct: '0', taxRate: '7.5' }} amountOf={netOf} columns={[{ name: 'description', label: 'Description', width: '1fr' }, { name: 'unitPrice', label: 'Unit price', type: 'money', width: '1fr' }]}><SaleTotals /></LineItems></RecordForm>);
    // 3 × 100,000.55 = 300,001.65; less 10% = 270,001.48 (or .49); VAT 7.5%
    expect(screen.getByTestId('total').textContent).toMatch(/290,251\.(59|60)/);
    await userEvent.click(screen.getByRole('button', { name: 'Add line' })); await userEvent.type(screen.getByLabelText('Unit price, line 2'), '1,000'); expect(screen.getByTestId('total').textContent).toMatch(/291,326\.(59|60)/);
    await userEvent.click(screen.getByRole('button', { name: 'Remove line 2' })); expect(screen.getByTestId('total').textContent).toMatch(/290,251\.(59|60)/);
  });
  it('shows how far a journal is out of balance and refuses to save it', async () => {
    const calls = stubApi(() => ({ body: { data: [] } })); const line = { accountId: '7b0a4a52-8c7f-4c36-9d5e-0b7a3f1d2c11', description: '', debit: '', credit: '' };
    show(<RecordForm schema={journalSchema} fields={[]} submit={{ path: '/accounting/journals', success: 'Saved' }} values={{ date: '2026-12-01', type: 'GENERAL', description: 'Test', lines: [{ ...line, debit: '500' }, { ...line, credit: '450.50' }] }}><LineItems name="lines" min={2} blank={line} columns={[{ name: 'debit', label: 'Debit', type: 'money', width: '1fr' }, { name: 'credit', label: 'Credit', type: 'money', width: '1fr' }]}><JournalTotals /></LineItems></RecordForm>);
    const lines = within(screen.getByRole('region', { name: 'Lines' })); expect(lines.getByText('49.50')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Save' })); await waitFor(() => expect(lines.getByRole('alert')).toBeVisible()); expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    await userEvent.clear(screen.getByLabelText('Credit, line 2')); await userEvent.type(screen.getByLabelText('Credit, line 2'), '500'); expect(lines.getByText('In balance')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Save' })); await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1));
  });
});
