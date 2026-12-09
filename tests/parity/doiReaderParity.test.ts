/**
 * 0.6.0 (d-7023fe, d-8f6a9e): every DOI reader agrees, over inputs generated from a grammar of
 * how a DOI is written: a core DOI (registered shapes, including ones that end in a page word or
 * hold a "#"), a wrapper (bare, label, resolver link) and what a citation or link adds after it.
 * Each reader must give the same DOI as cleanDoiInput gives the core, for every input.
 */
import { describe, it, expect } from '@jest/globals';
import { cleanDoiInput, doiIdentityKey, parseDoi } from '../../src/util/normalize.js';
import { isMalformedDoi, isShortFormDoi, referenceDoi } from '../../src/doi/doiShape.js';
import { doiRelation } from '../../src/dedup/similarity.js';
import { preprintDois } from '../../src/preprint/preprintDetectionService.js';
import { normalizeAbstractDoi } from '../../src/abstract/index.js';

/** Registered DOIs (doi.org handle API, 2026-12-09, for the page-word and "#" ones). */
const CORES = [
  '10.1037/xge0001234',
  '10.1016/S0140-6736(20)30183-5',
  '10.1002/(SICI)1097-4679(199901)55:1<1::AID-JCLP1>3.0.CO;2-#',
  '10.58079/pdf',
  '10.82364/144/ssu/ref/meta/full',
  '10.15475/dhz/kfn/1918/12/28#page-1',
  '10.1101/2020.03.22.002386',
  '10/gt3vmw',
  // Added 0.6.0 (handle API 2026-12-10, both registered): a doubled slash, a non-ASCII suffix.
  '10.1037//0882-7974.17.4.677',
  '10.20364/2015_thes_pädiatrie',
];
const BARE_WRAPPERS = ['', ' ', 'doi:', 'DOI: ', 'doi: ', 'DOI ', 'doi ', 'DOI : '];
const BARE_TAILS = ['', '.', ',', ' ', '. Accessed 2020', ' [preprint]'];
const LINK_WRAPPERS = ['https://doi.org/', 'http://dx.doi.org/', 'https://www.doi.org/', 'doi.org/', 'doi: https://doi.org/'];
const LINK_TAILS = ['', '?utm_source=x', '#sec1', '/', '.'];
// In a link, a DOI's own "#", "?", "<" or ">" is percent-encoded.
const inLink = (core: string) => core.split('/').map((p) => p.replace(/[#?<>;]/gu, (c) => encodeURIComponent(c))).join('/');

const cases: Array<[string, string, boolean]> = [];
for (const core of CORES) {
  for (const w of BARE_WRAPPERS) for (const t of BARE_TAILS) {
    // A shortDOI written bare loses a "#..." (its token never holds one); every core here is clean.
    cases.push([`${w}${core}${t}`, core, false]);
  }
  for (const w of LINK_WRAPPERS) for (const t of LINK_TAILS) cases.push([`${w}${inLink(core)}${t}`, core, true]);
}

const ref = (doi: string) => ({ id: doi, raw_text: '', doi, parsed_data: { title: 'A study of things', authors: 'Smith, J.', year: 2020 } }) as any;

describe('every DOI reader reads every written form of a DOI as the same DOI', () => {
  it(`the grammar generates ${cases.length} inputs`, () => expect(cases.length).toBeGreaterThan(500));
  it.each(cases)('%p reads as %p', (input, core, link) => {
    const short = core.startsWith('10/');
    expect(cleanDoiInput(input)).toBe(core);
    const p = parseDoi(input);
    expect([p.doi, p.shape, p.link]).toEqual([core, short ? 'short' : 'full', link]);
    expect(p.base + p.fragment).toBe(core);
    expect(isMalformedDoi(input)).toBe(false);
    expect(isShortFormDoi(input)).toBe(short);
    expect(referenceDoi({ doi: input })).toBe(core);
    if (link && !input.startsWith('doi:')) expect(referenceDoi({ url: input })).toBe(core);
    expect(doiIdentityKey(input)).toBe(doiIdentityKey(core));
    expect(normalizeAbstractDoi(input)).toBe(normalizeAbstractDoi(core));
    expect(preprintDois({ id: 'r', raw_text: '', doi: input } as any).authorDoi).toBe(short ? '' : core);
    expect(doiRelation(ref(input), ref(core))).toBe('same');
  });
});

describe('registered DOIs that end in a page word or hold a "#" stay themselves (d-8f6a9e)', () => {
  it('no two different registered DOIs compare as one', () => {
    const extra = ['10.58079/full', '10.15475/dhz/kfn/1918/12/28#page-2', '10.15475/dhz/kfn/1918/12/28'];
    const all = [...CORES.filter((c) => !c.startsWith('10/')), ...extra];
    for (const a of all) for (const b of all) {
      if (a === b) continue;
      const rel = doiRelation(ref(a), ref(b));
      // One fragment beside the same DOI without it is one work (owner default, round 11).
      const fragmentBesidePlain = a.split('#')[0] === b.split('#')[0] && (!a.includes('#') || !b.includes('#'));
      expect([a, b, rel]).toEqual([a, b, fragmentBesidePlain ? 'same' : 'different']);
    }
  });
  it('the "#" in a registered DOI is its fragment; a final SICI "#" is not', () => {
    expect(parseDoi('10.15475/dhz/kfn/1918/12/28#page-1')).toMatchObject({ base: '10.15475/dhz/kfn/1918/12/28', fragment: '#page-1' });
    expect(parseDoi('10.1002/(SICI)1097-4679(199901)55:1<1::AID-JCLP1>3.0.CO;2-#').fragment).toBe('');
    expect(parseDoi('10.1/a#b#c')).toMatchObject({ base: '10.1/a', fragment: '#b#c' });
  });
});
