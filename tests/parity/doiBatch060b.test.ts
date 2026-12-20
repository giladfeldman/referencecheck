/**
 * 0.6.0 (debt batch 2, items added 2026-12-10). Class: "a DOI is read by a rule of its own, or a
 * source's DOI is used as the source wrote it". Members, one block each:
 * - the DOI shape: a dotted subprefix (10.5555.1 is a registered prefix at the handle server,
 *   checked 2026-12-10) is a DOI in every reader; before, DOI_SHAPE rejected it while the
 *   relation, search and replacement readers each accepted it by a pattern of their own;
 * - a DOI a source reports (search result, rejected candidate, confirmed replacement,
 *   OpenCitations citing/cited) comes back cleaned;
 * - OpenCitations reads comma-joined tagged identifiers;
 * - the same-record guard holds whatever the input's shape (EoC, replies, OpenAlex, retraction,
 *   validateDOI), and a DOI held in a list is no DOI;
 * - validateDOI says when doi.org registers a shortDOI whose full DOI is not found;
 * - non-ASCII case: doi.org keeps PÄDIATRIE and pädiatrie apart (measured 2026-12-10: the
 *   upper-case form answers responseCode 100), and so does the library's DOI key.
 */
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';

const axiosGetMock: any = jest.fn<any>();
const axiosHeadMock: any = jest.fn<any>();
const axiosPostMock: any = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: axiosGetMock, head: axiosHeadMock, post: axiosPostMock, isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const httpError = (status: number) =>
  Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status, data: status === 404 ? 'Resource not found.' : {}, headers: {} } }); // a 404: Crossref's own miss (d-7f4447)
const ok = (data: unknown) => ({ status: 200, data, headers: {} });
function route(table: Array<[string, (url: string) => any]>) {
  axiosGetMock.mockImplementation(async (url: string) => {
    for (const [part, fn] of table) if (decodeURIComponent(url).includes(part)) return fn(url);
    throw httpError(404);
  });
}
beforeEach(() => {
  axiosGetMock.mockReset();
  axiosHeadMock.mockReset();
  axiosPostMock.mockReset();
  axiosPostMock.mockRejectedValue(new Error('no simple text query'));
  axiosHeadMock.mockResolvedValue({ status: 404, headers: {} });
  lib.clearShortDoiCache?.();
  lib.setLogger(null);
});
afterEach(() => lib.setLogger(undefined));

describe('a dotted subprefix is a DOI in every reader', () => {
  it.each(['10.5555.1/abc', 'https://doi.org/10.5555.1/abc', 'doi:10.5555.1/abc'])('%p', (input) => {
    expect(lib.DOI_SHAPE.test(lib.cleanDoiInput(input))).toBe(true);
    expect(lib.isMalformedDoi(input)).toBe(false);
    expect(lib.parseDoi(input).shape).toBe('full');
    expect(lib.referenceDoi({ doi: input })).toBe('10.5555.1/abc');
  });
  it('deduplication reads it: the same dotted DOI twice is "same"', () => {
    expect(lib.doiRelation({ doi: '10.5555.1/abc' }, { doi: 'https://doi.org/10.5555.1/ABC' })).toBe('same');
  });
  it('a malformed one stays malformed (control)', () => {
    expect(lib.isMalformedDoi('10.5555./abc')).toBe(true);
    expect(lib.isMalformedDoi('10.12/abc')).toBe(true);
  });
});

const SEARCH_REF = 'Alder, J. (2019). Priming effects. Journal of Psychology, 1, 1-2.';
const item = (doi: any, extra: Record<string, unknown> = {}) => ({
  DOI: doi, score: 80, title: ['Priming effects'], author: [{ family: 'Alder', given: 'J.' }],
  published: { 'date-parts': [[2019, 3, 5]] }, 'container-title': ['Journal of Psychology'], ...extra,
});

describe('a DOI a source reports comes back cleaned', () => {
  it('a search result DOI written as a link', async () => {
    route([['api.crossref.org', () => ok({ message: { items: [item(' https://doi.org/10.1037/xge0001234 ')] } })]]);
    const r = await lib.findDOIFromReferenceDetailed(SEARCH_REF);
    expect(r.result?.doi).toBe('10.1037/xge0001234');
  });
  it('a rejected candidate DOI', async () => {
    route([['api.crossref.org', () => ok({ message: { items: [item(' doi:10.1037/xge0009999 ', { author: [{ family: 'Zhang', given: 'Q.' }], title: ['Something else entirely'] })] } })]]);
    const r = await lib.findDOIFromReferenceDetailed(SEARCH_REF);
    expect(r.rejected?.[0]?.doi).toBe('10.1037/xge0009999');
  });
  it('a dotted-subprefix search result is a candidate, not unreadable', async () => {
    route([['api.crossref.org', () => ok({ message: { items: [item('10.5555.1/abc')] } })]]);
    expect((await lib.findDOIFromReferenceDetailed(SEARCH_REF)).result?.doi).toBe('10.5555.1/abc');
  });
  it('validateDOI: the record DOI padded', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI: ' 10.1037/XGE0001234 ', title: ['x'] } })]]);
    const r = await lib.validateDOI('10.1037/xge0001234');
    expect(r.valid).toBe(true);
    expect(r.data.doi).toBe('10.1037/XGE0001234');
  });
  it('OpenCitations: citing and cited with a source prefix or a doi: tag', async () => {
    route([['opencitations', () => ok([{ oci: '1', citing: 'coci => 10.1234/citing', cited: 'doi:10.1234/abc', creation: '2020' }])]]);
    const r = await lib.getCitingWorksDetailed('10.1234/abc');
    expect(r.works).toEqual([expect.objectContaining({ citing: '10.1234/citing', cited: '10.1234/abc' })]);
  });
  it('OpenCitations: a bare citing DOI is kept as it is (control)', async () => {
    route([['opencitations', () => ok([{ oci: '1', citing: '10.1002/(SICI)1097-4679(199901)55:1<1::AID-JCLP1>3.0.CO;2-#', cited: '10.1234/abc' }])]]);
    const r = await lib.getCitingWorksDetailed('10.1234/abc');
    expect(r.works[0].citing).toBe('10.1002/(SICI)1097-4679(199901)55:1<1::AID-JCLP1>3.0.CO;2-#');
  });
  it('retraction: a notes replacement confirmed by a padded Crossref record', async () => {
    const W = '10.1111/w';
    route([
      ['api.labs.crossref.org', () => ok({ message: { DOI: W, 'cr-labs-updates': [{ reasons: ['+Retract and Replace'], notes: 'replaced by 10.1111/v2' }] } })],
      ['api.crossref.org/works/10.1111/v2', () => ok({ message: { DOI: ' 10.1111/V2 ', title: ['v2'] } })],
      ['api.crossref.org/works/10.1111/w', () => ok({ message: { DOI: W, title: ['x'], 'updated-by': [{ DOI: '10.1111/n', type: 'retraction', label: 'Retraction', source: 'retraction-watch', updated: { 'date-parts': [[2021, 3, 1]] } }] } })],
    ]);
    const r = await lib.checkRetraction(W);
    expect(r.replacement.replacementDOI).toBe('10.1111/V2');
  });
});

describe('OpenCitations reads comma-joined tagged identifiers', () => {
  it.each([
    'doi:10.1/x,doi:10.1234/abc',
    'omid:br/0612345,doi:10.1234/abc',
    'doi:10.1234/abc,omid:br/0612345',
    'pmid:123;doi:10.1234/abc',
  ])('%p names 10.1234/abc', async (cited) => {
    route([['opencitations', () => ok([{ oci: '1', citing: '10.1234/citing', cited }])]]);
    expect(await lib.getCitingWorksDetailed('10.1234/abc')).toMatchObject({ complete: true, works: [{ citing: '10.1234/citing' }] });
  });
  it('a SICI DOI with ";" is still one DOI (control)', async () => {
    const sici = '10.1002/(SICI)1097-4679(199901)55:1<1::AID-JCLP1>3.0.CO;2-O';
    route([['opencitations', () => ok([{ oci: '1', citing: '10.1234/citing', cited: `doi:${sici}` }])]]);
    expect((await lib.getCitingWorksDetailed(sici)).complete).toBe(true);
  });
});

describe('the same-record guard holds whatever the input', () => {
  // A DOI with an inner space is not DOI-shaped; a record of 10.9999/other is not its record.
  const BAD = '10.1234/ab cd';
  const other = () => ok({ message: { DOI: '10.9999/other', title: ['Other'], relation: {}, 'updated-by': [] } });
  it('expression of concern', async () => {
    route([['api.crossref.org', other], ['europepmc', () => ok({ resultList: { result: [] } })]]);
    const r = await lib.checkReferenceForEOCDetailed({ id: 'r', raw_text: '', doi: BAD });
    expect(r.complete).toBe(false);
  });
  it('replies', async () => {
    route([['api.crossref.org', other]]);
    const r = await lib.checkReferenceForRepliesDetailed?.({ id: 'r', raw_text: '', doi: BAD })
      ?? await lib.findCitationRepliesDetailed?.({ id: 'r', raw_text: '', doi: BAD });
    expect(r.complete).toBe(false);
  });
  it('OpenAlex', async () => {
    route([['api.openalex.org', () => ok({ id: 'W1', doi: 'https://doi.org/10.9999/other', primary_location: {} })]]);
    const r = await lib.resolveOpenAlexByDOI(BAD);
    expect(r.unavailable).toBe(true);
  });
  it('retraction', async () => {
    route([['api.crossref.org', other]]);
    const r = await lib.checkRetraction(BAD);
    expect(r.checked).toBe(false);
  });
  it('validateDOI: a record of another DOI', async () => {
    route([['api.crossref.org', other]]);
    expect((await lib.validateDOI(BAD)).valid).toBe(false);
  });
  it('validateDOI: a DOI held in a list is no DOI', async () => {
    // validateDOI caches per DOI, so each test here asks about a DOI of its own.
    route([['api.crossref.org', () => ok({ message: { DOI: ['10.1037/xge0005555'], title: ['x'] } })]]);
    const r = await lib.validateDOI('10.1037/xge0005555');
    expect(r.valid).toBe(false);
    expect(r.data).toBeUndefined();
  });
  it('retraction: a DOI held in a list is no record', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI: ['10.1037/xge0001234'], title: ['x'], 'updated-by': [] } })]]);
    const r = await lib.checkRetractionDetailed('10.1037/xge0001234');
    expect(r.sourcesUnavailable).toEqual(expect.arrayContaining([expect.objectContaining({ source: 'crossref' })]));
  });
  it('retraction: the record of the DOI asked about is read (control)', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI: '10.1037/xge0001234', title: ['x'], 'updated-by': [] } })]]);
    const r = await lib.checkRetractionDetailed('10.1037/xge0001234');
    expect(r.sourcesUnavailable.map((u: any) => u.source)).not.toContain('crossref');
  });
  it('the record of the DOI asked about is read (control)', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI: '10.1037/xge0006666', title: ['x'], 'updated-by': [] } })]]);
    expect((await lib.validateDOI('10.1037/xge0006666')).valid).toBe(true);
  });
});

describe('validateDOI: a registered shortDOI whose full DOI is not found', () => {
  it('names both answers', async () => {
    // doi.org: the shortDOI redirects to its full DOI; the full DOI itself answers 404.
    axiosHeadMock.mockImplementation(async (url: string) => (decodeURIComponent(url).includes('10/gt3vmw')
      ? { status: 302, headers: { location: 'https://doi.org/10.1037/xge0007777' } }
      : { status: 404, headers: {} }));
    route([['/api/handles/', () => ({ status: 404, data: { responseCode: 100 } })]]); // Crossref and the resolver fallback: 404, the handle API confirming (d-d882de)
    const r = await lib.validateDOI('10/gt3vmw');
    expect(r.valid).toBe(false);
    expect(r.error).toMatch(/shortDOI 10\/gt3vmw is registered at doi\.org as 10\.1037\/xge0007777, but that DOI/);
  });
});

describe('non-ASCII case is kept, as doi.org keeps it', () => {
  it('PÄDIATRIE and pädiatrie are two DOIs', () => {
    expect(lib.doiIdentityKey('10.20364/2015_THES_PÄDIATRIE')).not.toBe(lib.doiIdentityKey('10.20364/2015_thes_pädiatrie'));
    expect(lib.doiRelation({ doi: '10.20364/2015_THES_PÄDIATRIE' }, { doi: '10.20364/2015_thes_pädiatrie' })).toBe('different');
  });
  it('ASCII case is folded (control)', () => {
    expect(lib.doiIdentityKey('10.20364/2015_THES_PäDIATRIE')).toBe(lib.doiIdentityKey('10.20364/2015_thes_pädiatrie'));
  });
});
