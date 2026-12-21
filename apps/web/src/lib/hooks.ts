'use client';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api, ApiError, download, type Page, type Params } from './api';

/** Query keys are the request itself, so a write can refresh everything under a path. */
export const useGet = <T,>(path: string | null, params?: Params) => useQuery({ queryKey: [path, params ?? {}], queryFn: () => api.get<T>(path!, params), enabled: path !== null });
export const usePage = <T,>(path: string | null, params?: Params) => useQuery<Page<T>>({ queryKey: [path, params ?? {}, 'page'], queryFn: () => api.page<T>(path!, params), enabled: path !== null, placeholderData: keepPreviousData });

export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');

export type Method = 'POST' | 'PUT' | 'PATCH' | 'DELETE';
/** Sends a change, says how it went, and refreshes what is on screen. */
export function useSend<T = unknown>(success?: string | ((r: T) => string), opts: { quiet?: boolean } = {}) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ method = 'POST', path, body }: { method?: Method; path: string; body?: unknown }) => api.send<T>(method, path, body),
    onSuccess: async (r) => { if (success) toast.success(typeof success === 'function' ? success(r) : success); await cache.invalidateQueries(); },
    onError: (e) => { if (!opts.quiet) toast.error(errorText(e)); },
  });
}
export function useDownload() {
  const [busy, setBusy] = useState(false);
  return { busy, run: useCallback(async (path: string) => { setBusy(true); try { await download(path); } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); } }, []) };
}
export function useDebounced<T>(value: T, ms = 300) {
  const [v, set] = useState(value);
  useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
