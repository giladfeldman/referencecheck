/**
 * d-514a9a: deduplication reads four undotted capitals after a written-out surname as initials
 * as a further reading ("Gioia SMCL", "Kerr AAFS"; 10.1016/j.atmosres.2010.08.016, whose record
 * names Simone M.C.L. Gioia and Americo A.F.S. Kerr), without losing the surname reading of
 * "Walter van BEEK" (a real UQAM-style citation; v0.10.0 consult round 7). The same person scored
 * 0.5, the level of a conflicting initial. The other-initial persons (Paolo, Norbert L.) are
 * CONSTRUCTED.
 */
import { describe, it, expect } from '@jest/globals';
import { compareAuthors } from '../../src/index.js';

describe('four undotted initials in deduplication', () => {
  it.each([
    [['Gioia SMCL'], ['Gioia, Simone M. C. L.']],
    [['Kerr AAFS'], ['Kerr, Américo A. F. S.']],
  ])('real: %j is the same person as %j (0.75, the order is not shown)', (a, b) => {
    expect(compareAuthors(a, b)).toBe(0.75);
  });
  it('real: the full four-author lists score above their single-name floor', () => {
    expect(compareAuthors(['Gioia SMCL', 'Babinski M', 'Weiss DJ', 'Kerr AAFS'], ['Gioia, Simone M.C.L.', 'Babinski, Marly', 'Weiss, Dominik J.', 'Kerr, Américo A.F.S.'])).toBeCloseTo(0.875, 3);
  });
  it.each([
    [['Gioia SMCL'], ['Gioia, Paolo']],
    [['Kerr AAFS'], ['Kerr, Norbert L.']],
  ])('%j and %j still conflict (0.5)', (a, b) => {
    expect(compareAuthors(a, b)).toBe(0.5);
  });
  it('control: with a comma the order is shown ("Kerr, AAFS" against A. A. F. S.: 1)', () => {
    expect(compareAuthors(['Kerr, AAFS'], ['Kerr, A. A. F. S.'])).toBe(1);
  });
  it('control: "Walter van BEEK" keeps its surname reading', () => {
    expect(compareAuthors(['Walter van BEEK'], ['van Beek, Walter'])).toBe(0.75);
  });
});
