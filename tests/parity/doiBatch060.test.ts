/**
 * 0.6.0, DOI handling: each case here was watched failing (or, for a decided rule, pins the
 * decision) before its fix.
 */
import { describe, it, expect } from '@jest/globals';
import { cleanDoiInput, doiIdentityKey } from '../../src/util/normalize.js';
import { isMalformedDoi, doiWithoutVersion } from '../../src/doi/doiShape.js';

describe('a DOI label written without its colon (d-e1071c probe, 2026-12-09)', () => {
  // Springer's reference style writes "DOI 10.1007/..."; before 0.6.0 the label stayed and
  // every lookup asked for "DOI 10.1007/...".
  it.each([
    ['DOI 10.1007/s11192-020-03348-6', '10.1007/s11192-020-03348-6'],
    ['doi 10.1000/abc', '10.1000/abc'],
    ['DOI : 10.1000/abc', '10.1000/abc'],
    ['DOI 10.1000/abc?utm_source=x', '10.1000/abc'],
    ['DOI 10/gt3vmw', '10/gt3vmw'],
  ])('%s reads as %s', (input, doi) => {
    expect(cleanDoiInput(input)).toBe(doi);
    expect(isMalformedDoi(input)).toBe(false);
    expect(doiIdentityKey(input)).toBe(doiIdentityKey(doi));
  });
  it('control: "doi" before something that is not a DOI is not a label', () => {
    expect(cleanDoiInput('doi abc')).toBe('doi abc');
    expect(cleanDoiInput('doing 10.1000/abc')).toBe('doing 10.1000/abc');
  });
});

describe('the bare-DOI query rule (d-2fccb8, decided 0.6.0)', () => {
  // A registered DOI may hold "?" (10.4125/pd00??th, DataCite), none holds a key=value query.
  // So, written bare: "?k=v" and a lone final "?" are cut; "?text" with no "=" is kept.
  it.each([
    ['10.1000/abc?utm_source=x', '10.1000/abc'],
    ['10.1000/abc?', '10.1000/abc'],
    ['10.1000/abc?download', '10.1000/abc?download'],
    ['10.4125/pd00??th', '10.4125/pd00??th'],
    // In a resolver link everything from a raw "?" is the URL's query.
    ['https://doi.org/10.1000/abc?download', '10.1000/abc'],
  ])('%s -> %s', (input, doi) => expect(cleanDoiInput(input)).toBe(doi));
});

import { detectKnownPreprintFromDoi } from '../../src/preprint/preprintDetectionService.js';

describe('10.64898 (openRxiv) has the dated bioRxiv suffix shape (d-a3daf9)', () => {
  it('two different suffixes are two works', () => {
    expect(doiWithoutVersion('10.64898/abc1.def')).not.toBe(doiWithoutVersion('10.64898/abc1.ghi'));
  });
  it('a dated DOI and its versions are one work, and name bioRxiv/medRxiv', () => {
    expect(doiWithoutVersion('10.64898/2026.10.07.757331v2')).toBe('10.64898/2026.10.07.757331');
    expect(doiWithoutVersion('10.64898/2026.10.07.757331.full.pdf')).toBe('10.64898/2026.10.07.757331');
    expect(detectKnownPreprintFromDoi('10.64898/2026.10.07.757331')).toBe('bioRxiv/medRxiv');
  });
});

import { doiRelation } from '../../src/dedup/similarity.js';

describe('a shortDOI in deduplication (d-b3c4eb)', () => {
  const ref = (doi: string, title = 'A study of things', authors = 'Smith, J.') =>
    ({ id: doi, raw_text: '', doi, parsed_data: { title, authors, year: 2020 } }) as any;
  it('two references with one shortDOI are the same', () => {
    expect(doiRelation(ref('10/abc12'), ref('https://doi.org/10/ABC12'))).toBe('same');
  });
  it('two different shortDOIs, or a shortDOI beside a full DOI, give no relation', () => {
    expect(doiRelation(ref('10/abc12'), ref('10/xyz99'))).toBeNull();
    expect(doiRelation(ref('10/abc12'), ref('10.1000/abc'))).toBeNull();
  });
  it('control: two different full DOIs are different', () => {
    expect(doiRelation(ref('10.1000/abc'), ref('10.1000/xyz'))).toBe('different');
  });
});

describe('DOI forms in deduplication (d-33873e, d-509954)', () => {
  const ref = (doi: string) => ({ id: doi, raw_text: '', doi, parsed_data: { title: 'A study of things', authors: 'Smith, J.', year: 2020 } }) as any;
  it.each([
    // d-33873e (review 11 F3): a page ending copied from a publisher link is the same work.
    ['10.3389/fpsyg.2017.01234/fulltext', '10.3389/fpsyg.2017.01234'],
    ['10.1371/journal.pone.0123456.pdf', '10.1371/journal.pone.0123456'],
    ['10.1037/xge0000001/', '10.1037/xge0000001'],
    // d-509954, decided 0.6.0: an encoded # in a doi.org link reads like a bare #, so one
    // fragment beside the plain DOI is one work (the owner's default for a bare #).
    ['https://doi.org/10.15475/x%23page-1', '10.15475/x'],
  ])('%s and %s are one work', (a, b) => expect(doiRelation(ref(a), ref(b))).toBe('same'));
  it.each([
    ['https://doi.org/10.15475/x%23page-1', '10.15475/x#page-2'],
    // Outside the registrants that version their DOIs, .v2 is another work (decided, round 11).
    ['10.1234/abc.v2', '10.1234/abc'],
    // A registered DOI that is only a page word stays itself.
    ['10.58079/pdf', '10.58079/full'],
  ])('control: %s and %s are two works', (a, b) => expect(doiRelation(ref(a), ref(b))).toBe('different'));
});
