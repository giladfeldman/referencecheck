/**
 * v0.9.0 consult round 8 (Sol, 2026-12-18): grouped references the splitter did not open, from
 * published RSC reference lists. The texts below follow each reference's shape (list number,
 * lead-in prose, labels, first word) with shortened citations: 10.1039/C5DT01801C ref. 4 ("4 (a)"),
 * 10.1039/D5SC06910F ref. 3 ("For selected reviews, see: (a)"), 10.1039/D4DT01433B ref. 2
 * ("See also: (b)"), 10.1039/C8GC01797B ref. 1 ("(a) 1,3-Dipolar Cycloaddition Chemistry").
 */
import { describe, it, expect } from '@jest/globals';
const lib: any = await import('../../src/index.js');

const A = 'S. Mann, A. Smith, Chem. Soc. Rev., 2012, 41, 1100';
const B = 'X. Wang, J. Gong, Angew. Chem., Int. Ed., 2015, 54, 2010';
const C = 'R. Huisgen, Angew. Chem., Int. Ed. Engl., 1963, 2, 565';

describe('grouped-reference openings and lead-ins (round 8)', () => {
  it.each([['bare list number', `4 (a) ${A}; (b) ${B}; (c) ${C}`], ['list number with a period', `4. (a) ${A}; (b) ${B}; (c) ${C}`]])('%s', (_n, t) => {
    expect(lib.subEntries(t)).toEqual([A, B, C]);
  });
  it('lead-in prose before (a)', () => {
    expect(lib.subEntries(`3 For selected reviews, see: (a) ${A}; (b) ${B}`)).toEqual([A, B]);
  });
  it('"See also:" between labels', () => {
    expect(lib.subEntries(`2 (a) ${A}. See also: (b) ${B}; (c) ${C}`)).toEqual([`${A}.`, B, C]);
  });
  it('a first sub-entry that opens with a digit', () => {
    const T = '1,3-Dipolar Cycloaddition Chemistry, ed. A. Padwa, Wiley, New York, 1984';
    expect(lib.subEntries(`1 (a) ${T}; (b) ${C}`)).toEqual([T, C]);
  });
  it.each([
    'Smith J. Effects of drugs: (a) Study design. J Med. 2020;1:2.',
    'Smith J (2020) Results: a) First outcome. J Med 1:2',
    '4 Smith J. Title. J Med. 2020;1:2.',
  ])('control: "%s" is not grouped', (t) => { expect(lib.subEntries(t)).toBeNull(); });
});
