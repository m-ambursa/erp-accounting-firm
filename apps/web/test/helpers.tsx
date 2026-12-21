import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vitest';

export interface Call { method: string; path: string; body: unknown }
/** Answers fetch at the network edge, so components, hooks and the API client all run for real. */
export function stubApi(answer: (c: Call) => { status?: number; body?: unknown }) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const c = { method: init?.method ?? 'GET', path: url.replace('/api/v1', ''), body: init?.body ? JSON.parse(init.body as string) as unknown : undefined };
    calls.push(c); const { status = 200, body = { data: null } } = answer(c);
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }));
  return calls;
}
export const show = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
