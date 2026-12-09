/**
 * 0.5.0 review round 2 (consult 2026-12-09, Sonnet and Sol seats), on the round-1 fixes. Same
 * classes as consult050: (A) no answer read as a clean one, (B) another work's record read as
 * this one's, (C) folding, (D) dates, (E) a verdict that drops evidence. Each was run against
 * 4ef0e2d and watched failing before the fix (controls excepted).
 *
 * Measured 2026-12-09: OpenAlex answers an unknown DOI with a JSON 404 whose message names it
 * ("Work doi:<doi> not found"); doi.org accepts %2F in the path (10.5281%2Fzenodo.3242074 -> 302).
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

const httpError = (status: number, data?: unknown) =>
  Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status, data, headers: {} } });
const HTML = '<!DOCTYPE html><html><body>Not Found</body></html>';
const ok = (data: unknown, status = 200) => ({ status, data, headers: {} });
function route(table: Array<[string, (url: string) => any]>) {
  axiosGetMock.mockImplementation(async (url: string) => {
    for (const [part, fn] of table) if (url.includes(part)) return fn(url);
    throw httpError(404);
  });
}
const DOI = '10.1234/request';
const ref = (extra: Record<string, unknown> = { doi: DOI }) => ({ id: 'r1', raw_text: 'Smith, J. (2020). A work.', ...extra });
const crossref = (message: any) => route([['api.crossref.org/works/', () => ok({ message: { DOI, title: ['x'], ...message } })], ['europepmc', () => ok({ resultList: { result: [] } })]]);
const heur = (isPredatory: boolean) => ({ isPredatory, confidence: 0.25, indicators: isPredatory ? ['rapid_publication'] : [], details: [] });

beforeEach(() => {
  axiosGetMock.mockReset();
  axiosPostMock.mockReset();
  axiosHeadMock.mockReset();
  axiosHeadMock.mockResolvedValue({ status: 404, headers: {} });
  lib.clearShortDoiCache?.();
  lib.setLogger(null);
});
afterEach(() => lib.setLogger(undefined));

describe('E: the predatory verdict', () => {
  it('heuristics alone still give "predatory" (regression in the round-1 fix)', () => {
    const v = lib.determineVerdict(false, { found: false }, heur(true));
    expect(v).toMatchObject({ status: 'predatory', source: 'heuristics', confidence: 0.25 });
  });
  it("an allowlisted publisher that is also on Beall's list is a conflict, not legitimate", () => {
    const v = lib.determineVerdict(true, { found: false }, heur(false), 'Elsevier');
    expect(v.status).toBe('unknown');
    expect(v.details.beallsCheck).toBe(true);
  });
  it("Beall's list with DOAJ unavailable says DOAJ was not checked", () => {
    const v = lib.determineVerdict(true, { found: false, unavailable: true, reason: 'rate_limited' }, heur(false));
    expect(v.reasoning).toMatch(/DOAJ could not be checked/);
  });
});

describe('A: an unreadable sibling entry does not erase a readable finding', () => {
  it('preprint: a posted-content record with is-preprint-of [null] is still a preprint, incompletely read', async () => {
    crossref({ type: 'posted-content', relation: { 'is-preprint-of': [null] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues.map((i: any) => i.code)).toEqual(['IS_PREPRINT']);
    expect(r.complete).toBe(false);
  });
  it('expression of concern: a readable notice beside [null] is still reported', async () => {
    crossref({ 'updated-by': [null, { type: 'expression_of_concern', DOI: '10.1234/notice', source: 'publisher' }] });
    const r = await lib.checkReferenceForEOCDetailed(ref());
    expect(r.issues.map((i: any) => i.code)).toContain('EOC_DETECTED');
  });
  it('replies: a correction beside an unreadable has-reply is still reported, incompletely read', async () => {
    crossref({ 'updated-by': [{ type: 'correction', DOI: '10.1234/notice' }], relation: { 'has-reply': [null] } });
    const r = await lib.checkReferenceForRepliesDetailed(ref());
    expect(r.issues.map((i: any) => i.code)).toContain('HAS_ERRATA');
    expect(r.complete).toBe(false);
  });
});

describe('A: entries that are records but say nothing', () => {
  it('expression of concern: an updated-by entry with no type is unreadable', async () => {
    crossref({ 'updated-by': [{}] });
    expect((await lib.checkReferenceForEOCDetailed(ref())).complete).toBe(false);
  });
  it('expression of concern: a Europe PMC commentCorrection [null] is unreadable', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI } })],
      ['europepmc', () => ok({ resultList: { result: [{ doi: DOI, commentCorrectionList: { commentCorrection: [null] } }] } })]]);
    const r = await lib.checkReferenceForEOCDetailed(ref());
    expect(r.complete).toBe(false);
    expect(r.sourcesChecked).not.toContain('PubMed');
  });
  it('replies: a has-reply entry with no id is unreadable, not one reply', async () => {
    crossref({ relation: { 'has-reply': [{}] } });
    expect(await lib.checkReferenceForRepliesDetailed(ref())).toMatchObject({ issues: [], complete: false });
  });
  it('preprint: a has-preprint entry with no id is unreadable, not a preprint version', async () => {
    crossref({ type: 'journal-article', relation: { 'has-preprint': [{}] } });
    expect(await lib.checkReferenceForPreprintDetailed(ref())).toMatchObject({ issues: [], complete: false });
  });
});

describe('A/B: OpenCitations rows and status', () => {
  it.each([['a source prefix', `coci => ${DOI}`], ['several identifiers', `10.1234/x ${DOI}`]])('a cited field with %s that names this DOI is read', async (_n, cited) => {
    route([['opencitations', () => ok([{ oci: '1', citing: '10.1234/citing', cited, creation: '2020' }])]]);
    expect(await lib.getCitingWorksDetailed(DOI)).toMatchObject({ complete: true, works: [{ citing: '10.1234/citing' }] });
  });
  it('a row naming no citing work is malformed', async () => {
    route([['opencitations', () => ok([{ cited: DOI }])]]);
    expect(await lib.getCitingWorksDetailed(DOI)).toMatchObject({ works: [], complete: false, unavailable: { reason: 'malformed_response' } });
  });
  it.each([['count', 'getCitationCountDetailed'], ['citing works', 'getCitingWorksDetailed']])('%s: a 206 partial answer is not complete', async (_n, fn) => {
    route([['opencitations', () => ok([], 206)]]);
    expect((await lib[fn](DOI)).complete).toBe(false);
  });
});

describe('B: 404s and records that do not name this work', () => {
  it.each([
    ['a gateway JSON 404', { statusCode: 404, message: 'Not Found' }],
    ['a miss naming another DOI', { error: 'Not Found', message: 'Work doi:10.1234/other not found' }],
  ])('OpenAlex DOI lookup: %s is unavailable', async (_n, body) => {
    route([['api.openalex.org', () => { throw httpError(404, body); }]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: false, unavailable: true });
  });
  it.each([
    ['a 404 saying retracted', () => { throw httpError(404, { retracted: true, doi: DOI }); }],
    ['a route 404 carrying the DOI', () => { throw httpError(404, { message: 'Route not found', doi: DOI }); }],
    ['a 200 about another DOI', () => ok({ retracted: false, doi: '10.1234/other' })],
  ])('OpenRetractions: %s is could_not_check', async (_n, answer) => {
    route([['openretractions', answer]]);
    expect((await lib.checkRetractionDetailed(DOI, { sources: ['openretractions'] })).retraction.verdict).toBe('could_not_check');
  });
  it('citing date: another work\'s record is no date for a shortDOI', async () => {
    route([['api.crossref.org/works/', () => ok({ message: { DOI: '10.1234/other', published: { 'date-parts': [[2020, 1, 1]] } } })]]);
    expect((await lib.resolveCitingPublicationDate('10/abc')).date).toBeUndefined();
  });
  it('validateDOI: a shortDOI that expands stays valid when Crossref cannot be asked about the full DOI', async () => {
    route([['api.crossref.org', () => { throw httpError(429); }]]);
    axiosHeadMock.mockImplementation(async (url: string) =>
      /10(?:\/|%2F)gt3vmw/.test(url) ? { status: 301, headers: { location: 'https://doi.org/10.1111/ECIN.13244' } } : { status: 404, headers: {} });
    const r = await lib.validateDOI('10/gt3vmw');
    expect(r.valid).toBe(true);
    expect(String(r.data?.doi).toLowerCase()).toBe('10.1111/ecin.13244');
  }, 30000);
  it('abstract: an HTML 404 is an error, not "no record"', async () => {
    route([['api.openalex.org', () => { throw httpError(404, HTML); }]]);
    const r = await lib.fetchAbstract('10.1234/abstract-html', { sources: ['openalex'], cache: new lib.MemoryAbstractCache() });
    expect(r.status).toBe('error');
  });
});

describe('A: DOI discovery', () => {
  it('a search candidate with no DOI is not "found"', async () => {
    route([['api.crossref.org', () => ok({ message: { items: [{ score: 80 }] } })]]);
    const r = await lib.findDOIFromReferenceDetailed('Smith, J. (2020). Effects of framing on decisions. Behavioral Science.');
    expect(r.status).not.toBe('found');
    expect(r.result).toBeNull();
  });
});

describe('C: folding and word length', () => {
  it.each([
    ['a soft hyphen', 'inter­national', 'international'],
    ['a zero-width non-joiner', 'می‌خواهم', 'میخواهم'],
    ['Arabic tatweel', 'محمـد', 'محمد'],
    ['an Arabic open fathatan', 'عࣰلي', 'علي'],
    ['a Mongolian free variation selector', 'ᠠ᠋ᠠ', 'ᠠᠠ'],
  ])('%s is not a letter of the word', (_n, a, b) => {
    expect(lib.foldForMatch(a)).toBe(lib.foldForMatch(b));
  });
  it('a hamza seat is a letter: أمل is not امل', () => {
    expect(lib.foldForMatch('أمل')).not.toBe(lib.foldForMatch('امل'));
  });
  it('DOI search: a Korean title that differs is a title mismatch', async () => {
    route([['api.crossref.org', () => ok({ message: { items: [{ DOI: '10.1234/ko', score: 90, title: ['문학 비평 이론'], author: [{ family: 'Kim', given: 'J.' }], issued: { 'date-parts': [[2020]] } }] } })]]);
    const r = await lib.findDOIFromReferenceDetailed('Kim, J. (2020). 과학 교육 연구. 한국 교육학회지, 3, 1-10.');
    expect(r.result).toBeNull();
    expect(r.rejected[0]).toMatchObject({ titleCheck: 'mismatched' });
  });
});

describe('D: notice dates', () => {
  it('a placeholder date-parts falls back to the date-time', async () => {
    crossref({ 'updated-by': [{ type: 'retraction', source: 'publisher', updated: { 'date-parts': [[null]], 'date-time': '2022-12-06T00:00:00Z' } }] });
    expect((await lib.checkRetraction(DOI, { sources: ['crossref'] })).retractionDate).toBe('2022-12-06');
  });
  it('an impossible date-time does not win the earliest-notice choice', async () => {
    crossref({ 'updated-by': [
      { type: 'retraction', label: 'impossible', source: 'publisher', updated: { 'date-time': '2020-02-30T00:00:00Z' } },
      { type: 'retraction', label: 'real', source: 'publisher', updated: { 'date-time': '2020-03-03T00:00:00Z' } },
    ] });
    expect((await lib.checkRetraction(DOI, { sources: ['crossref'] })).retractionReason).toBe('real');
  });
  it('a month written as text is no date, so the timing is unknown', async () => {
    crossref({ 'updated-by': [{ type: 'retraction', source: 'publisher', updated: { 'date-parts': [[2024, '13']] } }] });
    const r = await lib.checkRetraction(DOI, { sources: ['crossref'], citing: { publishedDate: '2025-01-01' } });
    expect(r.retractionDate).not.toBe('2024');
    expect(r.timing.timing).toBe('unknown');
  });
  it('expression of concern: a notice dated only by date-time is dated', async () => {
    crossref({ 'updated-by': [{ type: 'expression_of_concern', DOI: '10.1234/notice', updated: { 'date-time': '2020-01-02T00:00:00Z' } }] });
    const r = await lib.checkReferenceForEOCDetailed(ref());
    expect(r.issues[0].metadata.dateIssued).toBe('2020-01-02');
  });
  it('replies: a correction dated only by date-time is dated', async () => {
    crossref({ 'updated-by': [{ type: 'correction', DOI: '10.1234/notice', updated: { 'date-time': '2020-01-02T00:00:00Z' } }] });
    const r = await lib.checkReferenceForRepliesDetailed(ref());
    expect(r.issues[0].metadata.replyDate).toBe('2020-01-02');
  });
});
