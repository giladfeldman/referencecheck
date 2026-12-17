/**
 * v0.9.0 consult round 7 (Sol, 2026-12-17): the grouped-reference splitter stopped at "(h)".
 * Reference 4 of 10.1039/C5DT01801C has ten works, (a) to (j); (i) and (j) (Chen et al., Chem.
 * Commun. 2013, 49, 11095; Shan et al., 10.1039/C0DT01559H) were returned glued to (h).
 */
import { describe, it, expect } from '@jest/globals';
const lib: any = await import('../../src/index.js');

const part = (i: number) => `Author${String.fromCharCode(65 + i)}, B. Chem. Commun. 2013, 49, ${11000 + i}`;
const grouped = (n: number, close: string) => Array.from({ length: n }, (_, i) => `(${String.fromCharCode(97 + i)}) ${part(i)}`).join(close);

describe('grouped references past (h) (round 7)', () => {
  it.each([9, 10, 26])('%i sub-entries, "; " between them', (n) => {
    expect(lib.subEntries(grouped(n, '; '))).toEqual(Array.from({ length: n }, (_, i) => part(i)));
  });
  it('10 sub-entries, ". " between them (RSC style)', () => {
    expect(lib.subEntries(`4 ${grouped(10, '. ')}.`.replace(/^4 /u, ''))?.length).toBe(10);
  });
  it('control: 8 sub-entries (passed before the fix)', () => {
    expect(lib.subEntries(grouped(8, '; '))?.length).toBe(8);
  });
});
