/**
 * v0.9.0 consult round 10 (Sol, 2026-12-18): grouped references in published RSC lists, shapes
 * kept, citations shortened: 10.1039/C6OB00319B ref. 3 (a bracket in the lead-in,
 * "cyclopenta[b]indoles, see:"), 10.1039/C5RA21932A ref. 14 ("(a) www.mt.com/ReactIR"),
 * 10.1039/C6OB00319B ref. 4 (a label extracted as "( j)").
 */
import { describe, it, expect } from '@jest/globals';
const lib: any = await import('../../src/index.js');

const A = 'S. Mann, A. Smith, Chem. Soc. Rev., 2012, 41, 1100';
const B = 'X. Wang, J. Gong, Angew. Chem., Int. Ed., 2015, 54, 2010';
const part = (i: number) => `Author${String.fromCharCode(65 + i)}, B. Org. Biomol. Chem. 2016, 14, ${5000 + i}`;

describe('grouped references (round 10)', () => {
  it('a bracket inside the lead-in', () => {
    expect(lib.subEntries(`3 For some recent references about cyclopenta[b]indoles, see: (a) ${A}; (b) ${B}`)).toEqual([A, B]);
  });
  it('a web address after (a)', () => {
    expect(lib.subEntries(`14 (a) www.mt.com/ReactIR; (b) ${B}`)).toEqual(['www.mt.com/ReactIR', B]);
  });
  it('spaces inside labels, "( j)"', () => {
    const t = Array.from({ length: 10 }, (_, i) => `(${i === 9 ? ' j' : String.fromCharCode(97 + i)}) ${part(i)}`).join('; ');
    expect(lib.subEntries(`4 ${t}`)).toEqual(Array.from({ length: 10 }, (_, i) => part(i)));
  });
  it('control: a lowercase word after (a) does not open a group', () => {
    expect(lib.subEntries('(a) see Smith J. Title. J Med. 2020;1:2.')).toBeNull();
  });
});
