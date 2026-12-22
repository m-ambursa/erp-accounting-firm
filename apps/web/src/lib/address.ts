export type AddressPatch = Record<string, string | null | undefined>;

/**
 * Changes parts of the address without reloading. It starts from the address as it
 * is now, not as it was at the last render, so two changes close together both stay.
 */
export function patchAddress(patch: AddressPatch) {
  const next = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k);
  setAddress(next);
}
/** Replaces every parameter. Next.js passes this on to useSearchParams. */
export function setAddress(next: URLSearchParams) {
  window.history.replaceState(null, '', `${window.location.pathname}${next.size ? `?${next}` : ''}`);
}
