/**
 * v0.9.0 consult round 9 (Sol, 2026-12-18): more lead-ins in published grouped references. The
 * texts follow each reference's shape with shortened citations: 10.1021/jacs.7b05619 ref. 2 (a
 * lead-in longer than 60 characters), 10.1021/acs.organomet.6b00727 ref. 8 ("see (a)", no colon),
 * 10.1039/D1CC03890G ref. 3 ("See, for example: (a)"), 10.1039/C5RA09145D ref. 1 (a lead-in before
 * "b)" after a period), 10.1002/anie.201304239 ref. 3 (a "[PubMed: ...]" note between labels).
 */
import { describe, it, expect } from '@jest/globals';
const lib: any = await import('../../src/index.js');

const A = 'S. Mann, A. Smith, Chem. Soc. Rev., 2012, 41, 1100';
const B = 'X. Wang, J. Gong, Angew. Chem., Int. Ed., 2015, 54, 2010';
const C = 'R. Huisgen, Angew. Chem., Int. Ed. Engl., 1963, 2, 565';

describe('lead-ins and notes in grouped references (round 9)', () => {
  it('a lead-in longer than 60 characters', () => {
    expect(lib.subEntries(`2 For recent reviews on transition-metal-catalyzed carbon-hydrogen bond functionalization, see: (a) ${A}; (b) ${B}; (c) ${C}`)).toEqual([A, B, C]);
  });
  it('"see (a)" without a colon', () => {
    expect(lib.subEntries(`8 For selected examples, see (a) ${A}; (b) ${B}`)).toEqual([A, B]);
  });
  it('"See, for example: (a)"', () => {
    expect(lib.subEntries(`3 See, for example: (a) ${A}; (b) ${B}`)).toEqual([A, B]);
  });
  it('a lead-in before "b)" after a period is not part of a)', () => {
    expect(lib.subEntries(`1 a) ${A}. For representative examples, see: b) ${B}; c) ${C}`)).toEqual([`${A}.`, B, C]);
  });
  it('a bracketed note between labels', () => {
    expect(lib.subEntries(`3 a) ${A}. [PubMed: 21305626] b) ${B}`)).toEqual([`${A}.`, B]);
  });
  it('a lead-in before a single (a): the citation without it', () => {
    expect(lib.subEntries('For a review, see: (a) Smith J. Title. J Med. 2020;1:2.')).toEqual(['Smith J. Title. J Med. 2020;1:2.']);
  });
  it.each([
    'Smith J, Effects of drugs: (a) Study design, J Med 2020 1 2',
    'Smith J Effects of (a) Drug and (b) Placebo J Med 2020 1 2',
    'Smith J. Effects of drugs: (a) Study design. J Med. 2020;1:2.',
  ])('control: "%s" is not grouped', (t) => { expect(lib.subEntries(t)).toBeNull(); });
});
