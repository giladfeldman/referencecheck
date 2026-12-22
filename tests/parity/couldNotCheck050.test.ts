/**
 * 0.5.0 (debt batch 1). Class: "a lookup that got no answer reads as the source's clean answer".
 * A 429, a 5xx, a timeout, a 404 from a source that is not the authority, a 200 whose body is not
 * the source's answer, a record of ANOTHER work, or a present field of the wrong shape each used
 * to come back as "not open access", "not a preprint", "no citations", "journal not found",
 * "no notices", or a checked clean. Members, one block each: expression of concern, replies,
 * preprint, open access, OpenCitations (count and citing works), OpenAlex (search and DOI),
 * journal metadata, DOAJ, validateDOI (record and resolver), retraction (cited and citing records,
 * OpenRetractions gateway 404, unreadable dates). Plus the readers changed alongside: foldForMatch,
 * the predatory heuristics, formatDateParts, and the library logger.
 *
 * Every body here is a derived failure shape (no recorded fixture can show a 429 or a gateway
 * page); the recorded records are exercised in sourceFields.test.ts and the retraction suites.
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
const HTML = '<!DOCTYPE html><html><body>Please sign in to the network</body></html>';
const OWN_404 = '<!doctype html>\n<html lang=en>\n<title>404 Not Found</title>\n<h1>Not Found</h1>\n<p>The requested URL was not found on the server. If you entered the URL manually please check your spelling and try again.</p>\n';
const ok = (data: unknown) => ({ status: 200, data, headers: {} });

/** Route GETs by a substring of the URL; anything unrouted is a 404. */
function route(table: Array<[string, () => any]>) {
  axiosGetMock.mockImplementation(async (url: string) => {
    for (const [part, fn] of table) if (url.includes(part)) return fn();
    throw httpError(404);
  });
}
const DOI = '10.1234/abc';
const ref = (doi = DOI) => ({ id: 'r1', raw_text: 'Smith, J. (2020). A work.', doi });

beforeEach(() => {
  axiosGetMock.mockReset();
  axiosPostMock.mockReset();
  axiosHeadMock.mockReset();
  axiosPostMock.mockRejectedValue(new Error('no simple text query'));
  lib.setLogger(null);
});
afterEach(() => lib.setLogger(undefined));

describe('expression of concern', () => {
  it('no stub source: only sources that looked something up are named as checked', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI } })], ['europepmc', () => ok({ resultList: { result: [] } })]]);
    const r = await lib.checkReferenceForEOCDetailed(ref());
    // Europe PMC with no record of the DOI looked nothing up (0.12.0, d-1c3e17).
    expect(r.sourcesChecked).toEqual(['CrossRef']);
    expect(r.sourcesNotCovering).toEqual(['PubMed']);
    expect(r.complete).toBe(true);
  });
  it('a Crossref record of another DOI is malformed_response, not clean', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI: '10.9999/other' } })], ['europepmc', () => ok({ resultList: { result: [] } })]]);
    const r = await lib.checkReferenceForEOCDetailed(ref());
    expect(r.complete).toBe(false);
    expect(r.sourcesUnavailable[0]).toMatchObject({ source: 'CrossRef', reason: 'malformed_response' });
  });
  it('an updated-by that is not a list is malformed_response, not clean', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI, 'updated-by': { type: 'expression_of_concern' } } })], ['europepmc', () => ok({ resultList: { result: [] } })]]);
    const r = await lib.checkReferenceForEOCDetailed(ref());
    expect(r.sourcesUnavailable[0]).toMatchObject({ source: 'CrossRef', reason: 'malformed_response' });
  });
  it('a DOI holding a quote or backslash is escaped inside the Europe PMC phrase query', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI: '10.1234/a"b\\c' } })], ['europepmc', () => ok({ resultList: { result: [] } })]]);
    await lib.checkReferenceForEOCDetailed(ref('10.1234/a"b\\c'));
    const call = axiosGetMock.mock.calls.find((c: any[]) => String(c[0]).includes('europepmc'));
    expect(call?.[1]?.params?.query).toBe('DOI:"10.1234/a\\"b\\\\c"');
    expect(lib.europePmcDoiQuery ?? null).toBeNull(); // internal helper, not public API
  });
});

describe('replies', () => {
  it.each([
    ['a record of another DOI', { DOI: '10.9999/other' }],
    ['an updated-by that is not a list', { DOI, 'updated-by': { type: 'correction' } }],
    ['a relation that is not an object', { DOI, relation: 'has-reply' }],
    ['a has-reply that is not a list', { DOI, relation: { 'has-reply': { id: '10.1/x' } } }],
  ])('%s: complete false, malformed_response', async (_n, message) => {
    route([['api.crossref.org', () => ok({ message })]]);
    const r = await lib.checkReferenceForRepliesDetailed(ref());
    expect(r).toMatchObject({ issues: [], complete: false, unavailable: { reason: 'malformed_response' } });
  });
  it('control: the record of this DOI with no replies is complete', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI: DOI.toUpperCase(), relation: {} } })]]);
    expect(await lib.checkReferenceForRepliesDetailed(ref())).toEqual({ issues: [], complete: true, doiRead: { doi: DOI, field: 'doi', written: DOI } });
  });
});

describe('preprint', () => {
  it.each([
    // Crossref 429/502/503/504 are retried with back-off inside crossrefGet; a 500 and a 403
    // are not, so they show the same could-not-check path without waiting.
    ['a 500', () => { throw httpError(500); }, 'server_error'],
    ['a 403', () => { throw httpError(403); }, 'http_error'],
    ['a 404 (not a Crossref DOI: its own "Resource not found.")', () => { throw httpError(404, 'Resource not found.'); }, 'not_indexed'],
    ['a gateway route miss (JSON 404, measured live)', () => { throw httpError(404, { 'message-type': 'route-not-found', message: 'Route not found' }); }, 'http_error'],
    ['a 200 HTML page', () => ok(HTML), 'malformed_response'],
    ['a record of another DOI', () => ok({ message: { DOI: '10.9999/other', type: 'journal-article' } }), 'malformed_response'],
  ])('%s: complete false, never "not a preprint"', async (_n, answer, reason) => {
    route([['api.crossref.org', answer]]);
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r).toMatchObject({ issues: [], complete: false, unavailable: { reason } });
    expect(await lib.checkReferenceForPreprint(ref())).toEqual([]);
  });
  it('an unexpanded shortDOI, and nothing else to read: complete false', async () => {
    axiosHeadMock.mockResolvedValue({ status: 404, headers: {} }); // doi.org: not registered
    route([['/api/handles/', () => ({ status: 404, data: { responseCode: 100 } })]]); // confirmed by the handle API (d-d882de)
    const r = await lib.checkReferenceForPreprintDetailed({ id: 'r', raw_text: 'Smith (2020). A work.', doi: '10/abc' });
    expect(r).toMatchObject({ complete: false, unavailable: { reason: 'not_indexed', detail: 'shortDOI not expanded (not-registered)' } });
  });
  it('a failed Crossref lookup still yields to the reference\'s own preprint link (complete)', async () => {
    route([['api.crossref.org', () => { throw httpError(500); }]]);
    const r = await lib.checkReferenceForPreprintDetailed({ ...ref(), url: 'https://arxiv.org/abs/2001.00001' });
    expect(r.complete).toBe(true);
    expect(r.issues[0].metadata.preprintServer).toBe('arXiv');
  });
  it('control: a journal-article record of this DOI is complete and clean', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI, type: 'journal-article' } })]]);
    expect(await lib.checkReferenceForPreprintDetailed(ref())).toEqual({ issues: [], complete: true, doiRead: { doi: DOI, field: 'doi', written: DOI } });
  });
  it('control: no DOI, link or preprint text is complete (nothing to look up)', async () => {
    expect(await lib.checkReferenceForPreprintDetailed({ id: 'r', raw_text: 'Smith (2020). A book.' })).toEqual({ issues: [], complete: true });
  });
});

describe('open access (Unpaywall)', () => {
  it.each([
    ['a 429', () => { throw httpError(429); }, 'rate_limited'],
    // Unpaywall's whole framework 404 page, served as text/html (0.7.0: anything less is no answer).
    ['a 404 (Unpaywall does not know the DOI)', () => { const e: any = httpError(404, OWN_404); e.response.headers = { 'content-type': 'text/html; charset=utf-8' }; throw e; }, 'not_indexed'],
    ['a 200 HTML page', () => ok(HTML), 'malformed_response'],
    ['a record without is_oa', () => ok({ doi: DOI }), 'malformed_response'],
    ['a record of another DOI', () => ok({ doi: '10.9999/other', is_oa: false }), 'malformed_response'],
  ])('%s: complete false, never "closed"', async (_n, answer, reason) => {
    route([['api.unpaywall.org', answer]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ issues: [], complete: false, unavailable: { reason } });
  });
  it('control: is_oa false for this DOI is complete and empty', async () => {
    route([['api.unpaywall.org', () => ok({ doi: DOI, is_oa: false })]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toEqual({ issues: [], complete: true, doiRead: { doi: DOI, field: 'doi', written: DOI } });
  });
  it('sends the caller\'s contact email, not a fixed address', async () => {
    route([['api.unpaywall.org', () => ok({ doi: DOI, is_oa: false })]]);
    await lib.checkReferenceForOpenAccessDetailed(ref(), { contactEmail: 'someone@example.org' });
    expect(axiosGetMock.mock.calls[0][1].params.email).toBe('someone@example.org');
    expect(String(axiosGetMock.mock.calls[0][0])).not.toContain('email=');
  });
});

describe('OpenCitations', () => {
  // Revised 2026-12-09 (consult round 1, measured live): OpenCitations answers an unknown DOI
  // with 200 [{"count":"0"}]; its 404 is "no such route", so a 404 is could-not-check.
  it('count: a 429 or a 404 is could-not-check; an empty list is "no record"', async () => {
    route([['opencitations', () => { throw httpError(429); }]]);
    expect(await lib.getCitationCountDetailed(DOI)).toMatchObject({ count: null, complete: false, unavailable: { reason: 'rate_limited' } });
    axiosGetMock.mockReset();
    route([]);
    expect(await lib.getCitationCountDetailed(DOI)).toMatchObject({ count: null, complete: false, unavailable: { reason: 'http_error' } });
    axiosGetMock.mockReset();
    route([['opencitations', () => ok([])]]);
    expect(await lib.getCitationCountDetailed(DOI)).toEqual({ count: null, complete: true });
  });
  it('count: several records are read only when they agree', async () => {
    route([['opencitations', () => ok([{ count: '4' }, { count: '9' }])]]);
    expect(await lib.getCitationCountDetailed(DOI)).toMatchObject({ count: null, complete: false, unavailable: { reason: 'malformed_response' } });
    axiosGetMock.mockReset();
    route([['opencitations', () => ok([{ count: '4' }, { count: 4 }])]]);
    expect(await lib.getCitationCountDetailed(DOI)).toEqual({ count: 4, complete: true });
  });
  it('count: a text body is malformed, never a number', async () => {
    route([['opencitations', () => ok('500 Internal Server Error')]]);
    expect(await lib.getCitationCountDetailed(DOI)).toMatchObject({ count: null, complete: false });
  });
  it('citing works: a 500 or a body that is not a list of records is could-not-check', async () => {
    route([['opencitations', () => { throw httpError(500); }]]);
    expect(await lib.getCitingWorksDetailed(DOI)).toMatchObject({ works: [], complete: false, unavailable: { reason: 'server_error' } });
    axiosGetMock.mockReset();
    route([['opencitations', () => ok(HTML)]]);
    expect(await lib.getCitingWorksDetailed(DOI)).toMatchObject({ works: [], complete: false, unavailable: { reason: 'malformed_response' } });
    axiosGetMock.mockReset();
    route([['opencitations', () => ok([])]]);
    expect(await lib.getCitingWorksDetailed(DOI)).toEqual({ works: [], unconfirmed: true, complete: true });
  });
  it('sends a library User-Agent with the caller\'s contact email, not a browser string', async () => {
    route([['opencitations', () => ok([{ count: '1' }])]]);
    await lib.getCitationCount(DOI, { contactEmail: 'someone@example.org' });
    const ua = axiosGetMock.mock.calls[0][1].headers['User-Agent'];
    expect(ua).toBe('referencecheck (mailto:someone@example.org)');
  });
});

describe('OpenAlex', () => {
  it('journal search: a 429 is unavailable, not "journal not found"', async () => {
    route([['api.openalex.org', () => { throw httpError(429); }]]);
    expect(await lib.searchOpenAlexByJournalName('Journal of Things')).toMatchObject({ found: false, unavailable: true });
  });
  it('journal search: a 200 without a result list is unavailable', async () => {
    route([['api.openalex.org', () => ok(HTML)]]);
    expect(await lib.searchOpenAlexByJournalName('Journal of Things')).toMatchObject({ found: false, unavailable: true });
  });
  it('control: an empty result list is a plain "not found"', async () => {
    route([['api.openalex.org', () => ok({ results: [] })]]);
    expect(await lib.searchOpenAlexByJournalName('Journal of Things')).toEqual({ found: false });
  });
  it('DOI: a 500 or a record of another DOI is unavailable; a JSON 404 is a plain "not found"', async () => {
    route([['api.openalex.org', () => { throw httpError(500); }]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: false, unavailable: true });
    axiosGetMock.mockReset();
    route([['api.openalex.org', () => ok({ doi: 'https://doi.org/10.9999/other', primary_location: { source: { display_name: 'J' } } })]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: false, unavailable: true });
    axiosGetMock.mockReset();
    // OpenAlex's own answer for an unknown DOI is a JSON 404 whose message names it (measured
    // 2026-12-09; review round 2 requires the message to name the requested DOI).
    route([['api.openalex.org', () => { throw httpError(404, { error: 'Not Found', message: `Work doi:${DOI} not found` }); }]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toEqual({ found: false });
  });
  it('sends the caller\'s OpenAlex email in the User-Agent too', async () => {
    route([['api.openalex.org', () => ok({ results: [] })]]);
    await lib.searchOpenAlexByJournalName('Journal of Things', { openAlexEmail: 'someone@example.org' });
    expect(axiosGetMock.mock.calls[0][1].headers['User-Agent']).toBe('referencecheck (mailto:someone@example.org)');
  });
  it('journal metadata names the OpenAlex lookup that could not be answered', async () => {
    route([['api.openalex.org', () => { throw httpError(429); }]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Journal of Things, 3, 1-2.', doi: DOI });
    expect(m.lookupsUnavailable?.[0]).toMatch(/^doi: rate_limited/);
  });
});

describe('DOAJ', () => {
  it('a 200 HTML page is unavailable; the caller\'s contact email is sent', async () => {
    route([['doaj.org', () => ok(HTML)]]);
    expect(await lib.checkDOAJ('1932-6203', { contactEmail: 'someone@example.org' })).toMatchObject({ found: false, unavailable: true, reason: 'malformed_response' });
    expect(axiosGetMock.mock.calls[0][1].headers['User-Agent']).toBe('referencecheck (mailto:someone@example.org)');
  });
});

describe('validateDOI', () => {
  it('a Crossref record of another DOI does not make this DOI valid', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI: '10.9999/other', title: ['x'] } })]]);
    const r = await lib.validateDOI('10.1234/vd-other');
    expect(r.valid).toBe(false);
    expect(r.error).toMatch(/another DOI/);
  });
  it.each([
    ['a 200 page served by an intercepting network', { status: 200, headers: {} }, false],
    ['a redirect back onto doi.org', { status: 302, headers: { location: 'https://doi.org/10.1234/x' } }, false],
    ['a 404', { status: 404, headers: {} }, false],
    ['a redirect to the publisher', { status: 302, headers: { location: 'https://journal.example.org/article/1' } }, true],
  ])('resolver fallback, %s', async (_n, head, valid) => {
    route([['api.crossref.org', () => { throw httpError(404, 'Resource not found.'); }]]); // Crossref's own miss (d-7f4447)
    axiosHeadMock.mockResolvedValue(head);
    const r = await lib.validateDOI(`10.1234/resolver-${head.status}-${String(valid)}-${Math.random()}`);
    expect(r.valid).toBe(valid);
    expect(axiosHeadMock.mock.calls[0][1].maxRedirects).toBe(0);
  });
});

describe('retraction', () => {
  const crossref = (message: any) => route([['api.crossref.org/works/', () => ok({ message })]]);
  it('a record of another DOI is could_not_check, not clean', async () => {
    crossref({ DOI: '10.9999/other', title: ['x'] });
    const d = await lib.checkRetractionDetailed(DOI, { sources: ['crossref'] });
    expect(d.retraction.verdict).toBe('could_not_check');
    expect(d.sourcesUnavailable[0].detail).toMatch(/another DOI/);
  });
  it('an updated-by that is not a list is could_not_check, not clean', async () => {
    crossref({ DOI, title: ['x'], 'updated-by': { type: 'retraction' } });
    const d = await lib.checkRetractionDetailed(DOI, { sources: ['crossref'] });
    expect(d.retraction.verdict).toBe('could_not_check');
  });
  it('OpenRetractions: a gateway\'s JSON 404 is no answer; the index\'s own JSON 404 is', async () => {
    route([['openretractions', () => { throw httpError(404, { message: 'Route not found' }); }]]);
    let d = await lib.checkRetractionDetailed(DOI, { sources: ['openretractions'] });
    expect(d.retraction.verdict).toBe('could_not_check');
    axiosGetMock.mockReset();
    route([['openretractions', () => { throw httpError(404, { retracted: false }); }]]);
    d = await lib.checkRetractionDetailed(DOI, { sources: ['openretractions'] });
    expect(d.retraction.verdict).toBe('clean');
  });
  it('the citing paper\'s record must be of the citing DOI', async () => {
    route([['api.crossref.org/works/', () => ok({ message: { DOI: '10.9999/other', published: { 'date-parts': [[2020, 1, 1]] } } })]]);
    const c = await lib.resolveCitingPublicationDate('10.5555/citing');
    expect(c.date).toBeUndefined();
    expect(c.unavailable?.detail).toMatch(/work record of this DOI/);
  });
  it('a notice dated [[2022, null, 42]] has no date (it is not "2022")', async () => {
    crossref({ DOI, title: ['x'], 'updated-by': [{ DOI: '10.1234/notice', type: 'retraction', source: 'publisher', updated: { 'date-parts': [[2022, null, 42]] } }] });
    const r = await lib.checkRetraction(DOI, { sources: ['crossref'], checkReplacement: false });
    expect(r.isRetracted).toBe(true);
    expect(r.retractionDate).toBeUndefined();
  });
  it('a year-only notice does not sort as January 1 ahead of a dated notice of the same year', async () => {
    crossref({
      DOI, title: ['x'],
      'updated-by': [
        { DOI: '10.1234/n-year', type: 'retraction', source: 'retraction-watch', updated: { 'date-parts': [[2021]] } },
        { DOI: '10.1234/n-day', type: 'retraction', source: 'publisher', updated: { 'date-parts': [[2021, 6, 15]] } },
      ],
    });
    const r = await lib.checkRetraction(DOI, { sources: ['crossref'], checkReplacement: false });
    expect(r.retractionDate).toBe('2021-06-15');
    expect(r.retractionNoticeUrl).toBe('https://doi.org/10.1234/n-day');
  });
  it('control: an earlier year still sorts first', async () => {
    crossref({
      DOI, title: ['x'],
      'updated-by': [
        { DOI: '10.1234/n-day', type: 'retraction', source: 'publisher', updated: { 'date-parts': [[2021, 6, 15]] } },
        { DOI: '10.1234/n-year', type: 'retraction', source: 'retraction-watch', updated: { 'date-parts': [[2020]] } },
      ],
    });
    const r = await lib.checkRetraction(DOI, { sources: ['crossref'], checkReplacement: false });
    expect(r.retractionDate).toBe('2020');
  });
  it('a caller date-time with an impossible time is refused; a real one is read', async () => {
    await expect(lib.checkRetraction(DOI, { citing: { publishedDate: '2020-01-05T99:99' } })).rejects.toThrow(RangeError);
    crossref({ DOI, title: ['x'] });
    const r = await lib.checkRetraction(DOI, { sources: ['crossref'], citing: { publishedDate: '2020-01-05T10:30:00Z' }, checkReplacement: false });
    expect(r.verdict).toBe('clean');
  });
});

describe('readers changed alongside', () => {
  it('foldForMatch keeps the marks of scripts whose marks are letters (が is not か; हिंदी keeps its vowels)', () => {
    expect(lib.foldForMatch('が')).not.toBe(lib.foldForMatch('か'));
    expect(lib.foldForMatch('हिंदी')).toBe('हिंदी');
    expect(lib.foldForMatch('Müller-Łukasz Ὀδυσσεύς Йорк')).toBe('muller lukasz οδυσσευς иорк');
  });
  it('predatory heuristics match whole phrases, not substrings', () => {
    const cfg = { heuristicSensitivity: 'high' };
    expect(lib.checkHeuristics('Typoscript Quarterly', cfg).indicators).toEqual([]);
    expect(lib.checkHeuristics('Journal of No Rejections', cfg).indicators).toEqual([]);
    expect(lib.checkHeuristics('Journal of Rapid Publication', cfg).indicators).toEqual(['rapid_publication']);
  });
  it('formatDateParts: a day with no month is no date', () => {
    expect(lib.formatDateParts([2022, null, 42])).toBeUndefined();
    expect(lib.formatDateParts([2022, 3])).toBe('2022-03');
  });
  it('the logger: debug is silent by default, setLogger routes warn, null silences', async () => {
    lib.setLogger(undefined);
    const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const warn = jest.fn();
    lib.setLogger({ warn });
    route([['api.openalex.org', () => { throw httpError(500); }]]);
    await lib.searchOpenAlexByJournalName('Journal of Things');
    expect(warn).toHaveBeenCalled();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
