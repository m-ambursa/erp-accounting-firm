import { beforeEach, describe, expect, it } from 'vitest';
import { api, ApiError, onSessionEnded, query, setToken } from '@/lib/api';
import { stubApi } from './helpers';

describe('API client', () => {
  beforeEach(() => setToken('old'));
  it('refreshes once for several calls that expire together, then repeats them', async () => {
    let fresh = false;
    const calls = stubApi((c) => { if (c.path === '/auth/refresh') { fresh = true; return { body: { data: { accessToken: 'new' } } }; } return fresh ? { body: { data: c.path } } : { status: 401 }; });
    expect(await Promise.all([api.get('/a'), api.get('/b')])).toEqual(['/a', '/b']);
    expect(calls.filter((c) => c.path === '/auth/refresh')).toHaveLength(1);
  });
  it('ends the session when it cannot be refreshed', async () => {
    let ended = 0; onSessionEnded(() => { ended++; }); stubApi(() => ({ status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'Sign in again.' } } }));
    await expect(api.get('/a')).rejects.toThrow('Sign in again.'); expect(ended).toBe(1);
  });
  it('waits when another tab is refreshing', async () => {
    let n = 0; stubApi((c) => (c.path === '/auth/refresh' ? (++n === 1 ? { status: 409 } : { body: { data: { accessToken: 'new' } } }) : n < 2 ? { status: 401 } : { body: { data: 'ok' } }));
    expect(await api.get('/a')).toBe('ok');
  });
  it('carries field errors and hides server faults', async () => {
    stubApi(() => ({ status: 422, body: { error: { code: 'VALIDATION', message: 'Check the form.', details: [{ path: 'name', message: 'Required' }] } } }));
    await expect(api.send('POST', '/x', {})).rejects.toMatchObject({ status: 422, details: [{ path: 'name', message: 'Required' }] });
    stubApi(() => ({ status: 500 })); const e = await api.get('/x').catch((x: unknown) => x); expect(e).toBeInstanceOf(ApiError); expect((e as ApiError).message).toMatch(/could not complete/);
  });
  it('leaves empty filters out of the address', () => expect(query({ q: '', page: 2, status: undefined, paid: false })).toBe('?page=2&paid=false'));
});
