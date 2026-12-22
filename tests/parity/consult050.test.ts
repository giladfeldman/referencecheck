/**
 * 0.5.0 review round 1 (consult 2026-12-09, Sol seat). Same classes as couldNotCheck050:
 * (A) a lookup that got no answer reads as the source's clean answer, (B) a record of ANOTHER
 * work read as the answer about this DOI, (C) text folding, (D) date readers, plus one new
 * member class: (E) a verdict that drops conflicting evidence. Each block is one finding; each
 * was run against 4155481 and watched failing before the fix (controls excepted).
 *
 * Live facts the expectations rest on (measured 2026-12-09):
 *  - OpenCitations answers an unknown DOI with 200 (`[{"count":"0"}]`, `[]`); its 404 is
 *    "the operation requested does not exist", never an answer about a work.
 *  - OpenAlex answers an unknown DOI with a JSON 404 ({"error":"Not Found",...}).
 *  - doi.crossref.org/simpleTextQuery answers a POST with 302 to an HTML form: no DOI ever.
 */
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';

const axiosGetMock: any = jest.fn<any>();
const axiosPostMock: any = jest.fn<any>();
const axiosHeadMock: any = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: axiosGetMock, head: axiosHeadMock, post: axiosPostMock, isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');
const { sameSurname }: any = await import('../../src/util/surnames.js');

const httpError = (status: number, data?: unknown) =>
  Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status, data, headers: {} } });
const HTML = '<!DOCTYPE html><html><body>Not Found</body></html>';
const ok = (data: unknown) => ({ status: 200, data, headers: {} });
function route(table: Array<[string, (url: string) => any]>) {
  axiosGetMock.mockImplementation(async (url: string) => {
    for (const [part, fn] of table) if (url.includes(part)) return fn(url);
    throw httpError(404);
  });
}
const DOI = '10.1234/request';
const ref = (extra: Record<string, unknown> = { doi: DOI }) => ({ id: 'r1', raw_text: 'Smith, J. (2020). A work.', ...extra });

beforeEach(() => {
  axiosGetMock.mockReset();
  axiosPostMock.mockReset();
  axiosHeadMock.mockReset();
  axiosPostMock.mockRejectedValue(new Error('no simple text query'));
  axiosHeadMock.mockResolvedValue({ status: 404, headers: {} });
  lib.clearShortDoiCache?.();
  lib.setLogger(null);
});
afterEach(() => lib.setLogger(undefined));

describe('A: a 404 that is not the source answering about the work', () => {
  it.each([['an HTML 404', HTML], ['a JSON 404', { message: 'Not Found' }]])('OpenCitations count, %s, is could not check', async (_n, body) => {
    route([['opencitations', () => { throw httpError(404, body); }]]);
    expect(await lib.getCitationCountDetailed(DOI)).toMatchObject({ count: null, complete: false, unavailable: { reason: 'http_error' } });
  });
  it('OpenCitations citing works, an HTML 404, is could not check', async () => {
    route([['opencitations', () => { throw httpError(404, HTML); }]]);
    expect(await lib.getCitingWorksDetailed(DOI)).toMatchObject({ works: [], complete: false, unavailable: { reason: 'http_error' } });
  });
  // 0.12.0 (d-1c3e17; owner decision 2026-12-22): a zero is returned, marked unconfirmed.
  it('OpenCitations: the real "no record" answers stay complete, marked unconfirmed', async () => {
    route([['citation-count', () => ok([{ count: '0' }])], ['citations/', () => ok([])]]);
    expect(await lib.getCitationCountDetailed(DOI)).toEqual({ count: 0, unconfirmed: true, complete: true });
    expect(await lib.getCitingWorksDetailed(DOI)).toEqual({ works: [], unconfirmed: true, complete: true });
    route([['citation-count', () => ok([{ count: '3' }])]]);
    expect(await lib.getCitationCountDetailed(DOI)).toEqual({ count: 3, complete: true }); // control
  });
  it('OpenAlex DOI lookup: an HTML 404 is unavailable; its JSON "not found" is a plain miss (control)', async () => {
    route([['api.openalex.org', () => { throw httpError(404, HTML); }]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: false, unavailable: true });
    route([['api.openalex.org', () => { throw httpError(404, { error: 'Not Found', message: `Work doi:${DOI} not found` }); }]]);
    const miss = await lib.resolveOpenAlexByDOI(DOI);
    expect(miss.found).toBe(false);
    expect(miss.unavailable).toBeFalsy();
  });
  it('Europe PMC (EoC): a 404 from the search route is unavailable, not clean', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI } })], ['europepmc', () => { throw httpError(404, HTML); }]]);
    const r = await lib.checkReferenceForEOCDetailed(ref());
    expect(r.complete).toBe(false);
    expect(r.sourcesChecked).not.toContain('PubMed');
  });
  it('OpenRetractions: a generic gateway JSON 404 is could_not_check; one naming the work is an answer (control)', async () => {
    route([['openretractions', () => { throw httpError(404, { statusCode: 404, message: 'Not Found' }); }]]);
    expect((await lib.checkRetractionDetailed(DOI, { sources: ['openretractions'] })).retraction.verdict).toBe('could_not_check');
    route([['openretractions', () => { throw httpError(404, { retracted: false }); }]]);
    expect((await lib.checkRetractionDetailed(DOI, { sources: ['openretractions'] })).retraction.verdict).toBe('clean');
  });
});

describe('A/B: hits that are not about this DOI', () => {
  it('Europe PMC (EoC): a result list naming only another DOI is unavailable; an empty list is clean (control)', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI } })], ['europepmc', () => ok({ resultList: { result: [{ doi: '10.1234/other' }] } })]]);
    expect((await lib.checkReferenceForEOCDetailed(ref())).complete).toBe(false);
    route([['api.crossref.org', () => ok({ message: { DOI } })], ['europepmc', () => ok({ resultList: { result: [] } })]]);
    expect((await lib.checkReferenceForEOCDetailed(ref())).complete).toBe(true);
  });
  it('abstract (Europe PMC): hits naming only another DOI are an error, not not_found', async () => {
    const httpGet = async (url: string) => (url.includes('ebi.ac.uk') ? { resultList: { result: [{ doi: '10.1234/other', abstractText: 'x' }] } } : null);
    const r = await lib.fetchAbstract(DOI, { sources: ['europepmc'], httpGet });
    expect(r.status).toBe('error');
  });
  it.each([
    ['a row citing another work', [{ oci: '1', citing: '10.1234/citing', cited: '10.1234/other', creation: '2020' }]],
    ['a blank row', [{}]],
  ])('OpenCitations citing works: %s is malformed_response', async (_n, rows) => {
    route([['opencitations', () => ok(rows)]]);
    expect(await lib.getCitingWorksDetailed(DOI)).toMatchObject({ works: [], complete: false, unavailable: { reason: 'malformed_response' } });
  });
  it('OpenCitations citing works: rows citing this DOI are read (control)', async () => {
    route([['opencitations', () => ok([{ oci: '1', citing: '10.1234/citing', cited: DOI.toUpperCase(), creation: '2020' }])]]);
    const r = await lib.getCitingWorksDetailed(DOI);
    expect(r.complete).toBe(true);
    expect(r.works).toHaveLength(1);
  });
  it.each([['no DOI', { is_oa: false }], ['a DOI that is not a string', { doi: ['10.1234/other'], is_oa: false }]])(
    'Unpaywall: a record with %s is malformed_response', async (_n, body) => {
      route([['api.unpaywall.org', () => ok(body)]]);
      expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'malformed_response' } });
    });
});

describe('A: list fields whose entries cannot be read', () => {
  const crossref = (message: any) => route([['api.crossref.org/works/', () => ok({ message: { DOI, ...message } })], ['europepmc', () => ok({ resultList: { result: [] } })]]);
  it('preprint: a has-preprint that is not a list is malformed', async () => {
    crossref({ type: 'journal-article', relation: { 'has-preprint': { id: '10.1234/other' } } });
    expect(await lib.checkReferenceForPreprintDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'malformed_response' } });
  });
  it('replies: a has-reply entry that is not a record is malformed, not one reply', async () => {
    crossref({ relation: { 'has-reply': [null] } });
    expect(await lib.checkReferenceForRepliesDetailed(ref())).toMatchObject({ issues: [], complete: false });
  });
  it('replies: an updated-by entry that is not a record is malformed', async () => {
    crossref({ 'updated-by': [null] });
    expect(await lib.checkReferenceForRepliesDetailed(ref())).toMatchObject({ complete: false });
  });
  it('EoC: an updated-by entry that is not a record makes Crossref unavailable', async () => {
    crossref({ 'updated-by': [null] });
    const r = await lib.checkReferenceForEOCDetailed(ref());
    expect(r.complete).toBe(false);
    expect(r.sourcesUnavailable[0]).toMatchObject({ source: 'CrossRef', reason: 'malformed_response' });
  });
  it('retraction: an unreadable updated-by entry with no readable notice is could_not_check', async () => {
    crossref({ title: ['x'], 'updated-by': [null] });
    expect((await lib.checkRetractionDetailed(DOI, { sources: ['crossref'] })).retraction.verdict).toBe('could_not_check');
  });
  it('retraction: a readable retraction beside an unreadable entry is still flagged (control)', async () => {
    crossref({ title: ['x'], 'updated-by': [null, { DOI: '10.1234/notice', type: 'retraction', source: 'publisher', updated: { 'date-parts': [[2021, 6, 15]] } }] });
    expect((await lib.checkRetraction(DOI, { sources: ['crossref'] })).isRetracted).toBe(true);
  });
});

describe('A/B: journal sources', () => {
  it('DOAJ: a result that is not a journal record is unavailable, not found', async () => {
    route([['doaj.org', () => ok({ results: [{}] })]]);
    expect(await lib.checkDOAJ('1932-6203')).toMatchObject({ found: false, unavailable: true });
  });
  it('DOAJ: a record of another ISSN is unavailable; the record of this ISSN is found (control)', async () => {
    route([['doaj.org', () => ok({ results: [{ bibjson: { title: 'Other', pissn: '1234-5679' } }] })]]);
    expect(await lib.checkDOAJ('1932-6203')).toMatchObject({ found: false, unavailable: true });
    route([['doaj.org', () => ok({ results: [{ bibjson: { title: 'PLOS ONE', eissn: '1932-6203' } }] })]]);
    expect(await lib.checkDOAJ('1932-6203')).toMatchObject({ found: true, journalTitle: 'PLOS ONE' });
  });
  it('OpenAlex journal search: a result entry without a name is unavailable', async () => {
    route([['api.openalex.org', () => ok({ results: [{}] })]]);
    expect(await lib.searchOpenAlexByJournalName('Nature')).toMatchObject({ found: false, unavailable: true });
  });
});

describe('DOI discovery: the Simple Text Query stage', () => {
  it('is not asked: the endpoint answers every POST with an HTML form', async () => {
    route([['api.crossref.org', () => ok({ message: { items: [] } })]]);
    await lib.findDOIFromReferenceDetailed('Smith, J. (2020). Effects of framing on decisions. Behavioral Science.');
    expect(axiosPostMock).not.toHaveBeenCalled();
  });
});

describe('B: DOI identity', () => {
  it('a doubled slash inside the suffix is another DOI; after the prefix it is the same DOI (control)', () => {
    expect(lib.sameDoi('10.1234/a//b', '10.1234/a/b')).toBe(false);
    expect(lib.sameDoi('10.1037//0882-7974.17.4.677', '10.1037/0882-7974.17.4.677')).toBe(true);
  });
  it('case is folded for ASCII letters only (DOI Handbook 3.3)', () => {
    expect(lib.sameDoi('10.1234/Ä', '10.1234/ä')).toBe(false);
    expect(lib.sameDoi('10.1234/ABC', '10.1234/abc')).toBe(true);
  });
  it('retraction: a record of 10.1234/a/b is no answer about 10.1234/a//b', async () => {
    route([['api.crossref.org/works/', () => ok({ message: { DOI: '10.1234/a/b', title: ['x'] } })]]);
    expect((await lib.checkRetractionDetailed('10.1234/a//b', { sources: ['crossref'] })).retraction.verdict).toBe('could_not_check');
  });
  it('retraction: a percent-encoded SICI record is the same DOI', async () => {
    const sici = '10.1002/(SICI)1099-0992(199711/12)27:6<635::AID-EJSP835>3.0.CO;2-#';
    route([['api.crossref.org/works/', () => ok({ message: { DOI: '10.1002/(sici)1099-0992(199711/12)27:6%3c635::aid-ejsp835%3e3.0.co;2-%23', title: ['x'] } })]]);
    expect((await lib.checkRetractionDetailed(sici, { sources: ['crossref'] })).retraction.verdict).toBe('clean');
  });
});

describe('A/B: shortDOIs', () => {
  const other = () => ok({ message: { DOI: '10.1234/other', title: ['x'] } });
  it('validateDOI expands a shortDOI the resolver redirects to its full DOI', async () => {
    route([['api.crossref.org/works/10.1111', () => ok({ message: { DOI: '10.1111/ecin.13244', title: ['A record'] } })]]);
    axiosHeadMock.mockImplementation(async (url: string) =>
      url.includes('10/gt3vmw') || url.includes('10%2Fgt3vmw')
        ? { status: 301, headers: { location: 'https://doi.org/10.1111/ECIN.13244' } }
        : { status: 404, headers: {} });
    const r = await lib.validateDOI('10/gt3vmw');
    expect(r.valid).toBe(true);
    expect(String(r.data?.doi).toLowerCase()).toBe('10.1111/ecin.13244');
  });
  it('retraction: the record of another DOI is no answer about a shortDOI', async () => {
    route([['api.crossref.org/works/', other]]);
    expect((await lib.checkRetractionDetailed('10/abc', { sources: ['crossref'] })).retraction.verdict).toBe('could_not_check');
  });
  it('replies: the record of another DOI is no answer about a shortDOI', async () => {
    route([['api.crossref.org', other]]);
    expect((await lib.checkReferenceForRepliesDetailed(ref({ doi: '10/abc' }))).complete).toBe(false);
  });
  it('EoC: the record of another DOI is no answer about a shortDOI', async () => {
    route([['api.crossref.org', other], ['europepmc', () => ok({ resultList: { result: [] } })]]);
    expect((await lib.checkReferenceForEOCDetailed(ref({ doi: '10/abc' }))).complete).toBe(false);
  });
  it('OpenAlex: the record of another DOI is no answer about a shortDOI', async () => {
    route([['api.openalex.org', () => ok({ doi: 'https://doi.org/10.1234/other', primary_location: { source: { display_name: 'Other Journal' } } })]]);
    expect(await lib.resolveOpenAlexByDOI('10/abc')).toMatchObject({ found: false, unavailable: true });
  });
  it.each([[{ url: 'https://doi.org/10/abc' }], [{ suggested_doi: '10/abc' }]])('preprint: a shortDOI written as %o is incomplete, like one in the doi field', async (extra) => {
    route([['/api/handles/', () => ({ status: 404, data: { responseCode: 100 } })]]); // the handle API confirms absence (recorded 2026-12-20; d-d882de)
    expect(await lib.checkReferenceForPreprintDetailed(ref(extra))).toMatchObject({ complete: false, unavailable: { reason: 'not_indexed' } });
  });
});

describe('C: folding', () => {
  it('an emoji variation selector does not hide a predatory phrase', () => {
    const a = lib.checkHeuristics('⚠️guaranteed acceptance', { heuristicSensitivity: 'high' });
    const b = lib.checkHeuristics('⚠guaranteed acceptance', { heuristicSensitivity: 'high' });
    expect(a.indicators).toEqual(b.indicators);
    expect(a.indicators.length).toBeGreaterThan(0);
  });
  it('Arabic and Hebrew vowel points are optional: the pointed and unpointed surname are the same', () => {
    expect(sameSurname('عَلِي', 'علي')).toBe(true);
    expect(sameSurname('כֹּהֵן', 'כהן')).toBe(true);
  });
  it('marks that carry meaning stay (control): Devanagari vowel signs, kana voicing', () => {
    expect(lib.foldForMatch('हिंदी')).not.toBe(lib.foldForMatch('हद'));
    expect(lib.foldForMatch('が')).not.toBe(lib.foldForMatch('か'));
  });
  it('Turkish dotted capital I folds to i', () => {
    expect(lib.foldForMatch('İstanbul')).toBe('istanbul');
  });
  it('dedup: two-syllable Hangul titles are still compared (same DOI, other authors and title)', () => {
    const r1 = { id: 'a', raw_text: 'x', doi: '10.1234/x', normalized_title: '과학', normalized_authors: ['Kim'] };
    const r2 = { id: 'b', raw_text: 'y', doi: '10.1234/x', normalized_title: '문학', normalized_authors: ['Park'] };
    expect(lib.doiRelation(r1, r2)).toBe('same-contradicted');
  });
});

describe('D: dates', () => {
  it('a notice dated only by date-time is ordered by it', async () => {
    route([['api.crossref.org/works/', () => ok({ message: { DOI, title: ['x'], 'updated-by': [
      { type: 'retraction', label: 'earlier', source: 'publisher', updated: { 'date-time': '2020-01-01T00:00:00Z' } },
      { type: 'retraction', label: 'later', source: 'publisher', updated: { 'date-parts': [[2021, 1, 1]] } },
    ] } })]]);
    const r = await lib.checkRetraction(DOI, { sources: ['crossref'] });
    expect(r.retractionReason).toBe('earlier');
    expect(r.retractionDate).toBe('2020-01-01');
  });
  it('a date-time without a day is not a date', () => {
    expect(lib.compareRetractionTiming('2024-03T12:30Z', { date: '2024-04-01' })).toMatchObject({ timing: 'unknown' });
  });
  it('formatDateParts omits an impossible calendar date', () => {
    expect(lib.formatDateParts([2024, 2, 30])).toBeUndefined();
    expect(lib.formatDateParts([2024, 13])).toBeUndefined();
    expect(lib.formatDateParts([2024, 2, 29])).toBe('2024-02-29');
  });
});

describe('E: conflicting journal evidence', () => {
  it("a Beall's / DOAJ conflict stays unknown when a heuristic also fires, and names all three", () => {
    const v = lib.determineVerdict(true, { found: true }, { isPredatory: true, confidence: 0.25, indicators: ['rapid_publication'], details: [] });
    expect(v.status).toBe('unknown');
    expect(v.reasoning).toMatch(/Conflicting/);
    expect(v.reasoning).toMatch(/rapid_publication|indicator/);
  });
});
