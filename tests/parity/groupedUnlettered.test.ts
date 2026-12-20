/**
 * d-209987 (consult v0.9.0 round 9, Sol): physics lists put several works under one number with no
 * labels, each ending "(year);". Refs 2 and 3 of arXiv:0802.2266 (read from the arXiv PDF
 * 2026-12-21, line breaks and PDF letter gaps removed). Before, the whole group was one search query.
 */
import { describe, it, expect } from '@jest/globals';
const lib: any = await import('../../src/index.js');

const R2A = 'A. deRujula, J.M. Kaplan, and E. deRafael, Nucl. Phys. B35, 365 (1971)';
const R2B = 'M. Gorchtein, P.A.M. Guichon, and M. Vanderhaeghen, Nucl. Phys. A741, 234 (2004).';
const R3 = [
  'P.A.M. Guichon and M. Vanderhaeghen, Phys. Rev. Lett. 91, 142303 (2003)',
  'P.G. Blunden, W. Melnitchouk, and J.A. Tjon, Phys. Rev. Lett. 91, 142304 (2003)',
  'A.V. Afanasev, S.J. Brodsky, C.E. Carlson, Y.-C. Chen, and M. Vanderhaeghen, Phys. Rev. D72, 013008 (2005).',
];

describe('an unlettered group of works, each ending "(year);"', () => {
  it('real: ref. 2 of arXiv:0802.2266 splits into its two papers', () => {
    expect(lib.subEntries(`[2] ${R2A}; ${R2B}`)).toEqual([R2A, R2B]);
  });
  it('real: ref. 3 of arXiv:0802.2266 splits into its three papers', () => {
    expect(lib.subEntries(`[3] ${R3.join('; ')}`)).toEqual(R3);
  });
  it.each([
    // Controls: one paper; works joined by prose ("... (2003) and I.B. Khriplovich ...", ref. 4); a
    // Vancouver reference whose year is not bracketed; a ";" after a bracketed year with no author after it.
    ['[1] M.E. Christy et al., Phys. Rev. C70, 015206 (2004).'],
    ['[4] The corresponding gravitational calculation has been performed by N.E.J. Bjerrum-Bohr, J.F. Donoghue, and B.R. Holstein, Phys. Rev. D67, 084033 (2003) and I.B. Khriplovich and G.G. Kirilin, Sov. Phys. JETP 95, 981 (2002).'],
    ['Smith J, Jones K. Sleep and memory. JAMA. 2004;291(3):300-5.'],
    ['Smith, J. (2004); reprinted in Collected Papers, Vol. 2.'],
  ])('%s is not split', (text) => {
    expect(lib.subEntries(text)).toBeNull();
  });
});
