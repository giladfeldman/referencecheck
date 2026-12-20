/**
 * Compile-time assertions, checked by tests/types/typeAssertions.test.ts (tsc on this folder).
 * d-9fb101: `doiForLookup`'s DOI is not a string until "could not resolve" is handled.
 */
import type { DoiForLookup } from '../../src/doi/shortDoi.js';

export function usedUnchecked(l: DoiForLookup): string {
  // @ts-expect-error -- `doi` is not a string until `unexpanded` is handled (d-9fb101)
  return l.doi;
}
export function usedChecked(l: DoiForLookup): string {
  if (l.unexpanded) return `not looked up: ${l.written}`;
  return l.doi;
}
