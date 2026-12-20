/**
 * d-21251d (consult v0.9.0 round 11, Sol): a grouped reference may omit its first label. Ref. 16 of
 * 10.1039/C5OB00322A gives the Huo et al. review right after "For recent reviews, see:" and labels
 * the Hall review "(b)"; the publisher's own deposit lists them as cit16a (10.1039/C3QO00081H) and
 * cit16b (10.1351/pac200880050913). Text rebuilt in RSC style from that deposit and the two records
 * (the accepted manuscript refused automated access, 2026-12-21).
 */
import { describe, it, expect } from '@jest/globals';
const lib: any = await import('../../src/index.js');

const A = 'H.-X. Huo, J. R. Duvall, M.-Y. Huang and R. Hong, Org. Chem. Front., 2014, 1, 303';
const B = 'D. G. Hall, Pure Appl. Chem., 2008, 80, 913.';

describe('a grouped reference whose first label is omitted', () => {
  it('"16 For recent reviews, see: <A>; (b) <B>" splits into A and B', () => {
    expect(lib.subEntries(`16 For recent reviews, see: ${A}; (b) ${B}`)).toEqual([A, B]);
  });
  it('with (c) too', () => {
    const C = 'X. Y. Zhang, Chem. Rev., 2010, 110, 1.';
    expect(lib.subEntries(`For recent reviews, see: ${A}; (b) ${B} (c) ${C}`)).toEqual([A, B, C]);
  });
  it.each([
    // Controls: no "see" lead-in, or no (b) after it, is no group.
    [`16 ${A}; (b) ${B}`],
    [`For recent reviews, see: ${A}.`],
    ['Smith, J. (2019). Effects of (a) priming and (b) framing on choice. Journal of Things, 3, 1-10.'],
    ['See also: Smith, J. (2019). Effects of priming, (b) framing on choice. J Things, 3, 1-10.'],
  ])('%s is not split', (text) => {
    expect(lib.subEntries(text)).toBeNull();
  });
});
