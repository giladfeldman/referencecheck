/**
 * 0.7.0 (debt batch 3a), part 1. Two classes, one block per member.
 *
 * d-e1d716: "a 2xx other than 200 read as a full answer". A 206 (partial content) carries part
 * of a body; every source read it as the complete answer. Members: every request that reads a
 * body (crossrefGet callers and direct requests). Each mock returns a body that would be a
 * clean answer at 200, so only the status can make it could-not-check.
 *
 * d-f499ed: "a fault in our own code reported as a network failure". A TypeError thrown while
 * building or reading a request is not the network; it is reported as `internal_error`. A
 * TypeError with a `cause` (how fetch reports a network failure) stays `network` (control).
 * Members: every request-error classifier (shared, expression of concern, retraction, DOAJ).
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const axiosGetMock: any = jest.fn<any>();
const axiosPostMock: any = jest.fn<any>();
const axiosHeadMock: any = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: axiosGetMock, head: axiosHeadMock, post: axiosPostMock, isAxiosError };
  return { default: api, ...api };
});
const { readFileSync } = await import('node:fs');
const lib: any = await import('../../src/index.js');

const ok = (data: unknown) => ({ status: 200, data, headers: {} });
const partial = (data: unknown) => ({ status: 206, data, headers: {} });
function route(table: Array<[string, () => any]>) {
  axiosGetMock.mockImplementation(async (url: string) => {
    for (const [part, fn] of table) if (url.includes(part)) return fn();
    throw Object.assign(new Error('404'), { isAxiosError: true, response: { status: 404, data: {}, headers: {} } });
  });
}
const DOI = '10.1234/abc';
const ref = () => ({ id: 'r1', raw_text: 'Smith, J. (2020). A work.', doi: DOI });
const codeFault = () => { throw new TypeError("Cannot read properties of undefined (reading 'x')"); };
const fetchFault = () => { throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }) }); };

beforeEach(() => {
  axiosGetMock.mockReset();
  axiosPostMock.mockReset();
  axiosHeadMock.mockReset();
  axiosPostMock.mockRejectedValue(new Error('no post'));
  axiosHeadMock.mockRejectedValue(new Error('no head'));
  lib.clearShortDoiCache?.();
});

describe('a 206 is could-not-check, never the answer (d-e1d716)', () => {
  it('expression of concern: Crossref 206', async () => {
    route([['api.crossref.org', () => partial({ message: { DOI } })], ['europepmc', () => ok({ resultList: { result: [] } })]]);
    expect(await lib.checkReferenceForEOCDetailed(ref())).toMatchObject({ complete: false });
  });
  it('expression of concern: Europe PMC 206', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI } })], ['europepmc', () => partial({ resultList: { result: [] } })]]);
    expect(await lib.checkReferenceForEOCDetailed(ref())).toMatchObject({ complete: false });
  });
  it('replies: Crossref 206', async () => {
    route([['api.crossref.org', () => partial({ message: { DOI, relation: {} } })]]);
    expect(await lib.checkReferenceForRepliesDetailed(ref())).toMatchObject({ complete: false });
  });
  it('preprint: Crossref 206', async () => {
    route([['api.crossref.org', () => partial({ message: { DOI, type: 'journal-article' } })]]);
    expect(await lib.checkReferenceForPreprintDetailed(ref())).toMatchObject({ complete: false });
  });
  it('open access: Unpaywall 206', async () => {
    route([['api.unpaywall.org', () => partial({ doi: DOI, is_oa: false })]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'http_error', detail: '206' } });
  });
  it('OpenCitations count: 206 (control, already checked)', async () => {
    route([['opencitations', () => partial([])]]);
    expect(await lib.getCitationCountDetailed(DOI)).toMatchObject({ complete: false });
  });
  it('OpenAlex journal search: 206', async () => {
    route([['api.openalex.org', () => partial({ results: [] })]]);
    expect(await lib.searchOpenAlexByJournalName('Journal of Things')).toMatchObject({ found: false, unavailable: true });
  });
  it('OpenAlex DOI: 206', async () => {
    route([['api.openalex.org', () => partial({ doi: `https://doi.org/${DOI}`, primary_location: { source: { display_name: 'J' } } })]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: false, unavailable: true });
  });
  it('DOAJ: 206', async () => {
    route([['doaj.org', () => partial({ results: [] })]]);
    expect(await lib.checkDOAJ('1932-6203')).toMatchObject({ found: false, unavailable: true });
  });
  it('validateDOI: Crossref 206 does not make the DOI valid', async () => {
    route([['api.crossref.org', () => partial({ message: { DOI: '10.1234/vd206', title: ['x'] } })]]);
    const r = await lib.validateDOI('10.1234/vd206');
    expect(r.valid).not.toBe(true);
  });
  it('retraction: Crossref 206', async () => {
    route([['api.crossref.org/works/', () => partial({ message: { DOI } })]]);
    const d = await lib.checkRetractionDetailed(DOI, { sources: ['crossref'] });
    expect(d.sourcesUnavailable.map((s: any) => s.source)).toContain('crossref');
  });
  it('retraction: OpenRetractions 206', async () => {
    route([['openretractions', () => partial({ doi: DOI, retracted: false })]]);
    const d = await lib.checkRetractionDetailed(DOI, { sources: ['openretractions'] });
    expect(d.sourcesUnavailable.map((s: any) => s.source)).toContain('openretractions');
  });
  it('citing paper date: Crossref 206 gives no date', async () => {
    route([['api.crossref.org/works/', () => partial({ message: { DOI: '10.5555/citing', published: { 'date-parts': [[2020, 1, 1]] } } })]]);
    const c = await lib.resolveCitingPublicationDate('10.5555/citing');
    expect(JSON.stringify(c)).not.toContain('2020');
  });
  it('abstract: a 206 from every source gives no abstract', async () => {
    const text = 'A long enough abstract about priming effects in people. '.repeat(6);
    route([['', () => partial({ message: { DOI, abstract: `<jats:p>${text}</jats:p>` }, abstract: text, resultList: { result: [{ doi: DOI, abstractText: text }] } })]]);
    const r = await lib.fetchAbstract(DOI);
    expect(r.abstract).toBeNull();
  });
  it('DOI search: a Crossref 206 search answer finds nothing', async () => {
    route([['api.crossref.org', () => partial({ message: { items: [{ DOI: '10.1000/found', score: 90, title: [], author: [{ family: 'Smith' }], published: { 'date-parts': [[2020]] } }] } })]]);
    const r = await lib.findDOIFromReference('Smith, J. (2020). A work. Journal, 1, 1-2.');
    expect(r?.doi).not.toBe('10.1000/found');
  });
  it('control: the same answers at 200 are read', async () => {
    route([['api.unpaywall.org', () => ok({ doi: DOI, is_oa: false })]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toEqual({ issues: [], complete: true, doiRead: { doi: DOI, field: 'doi', written: DOI } });
  });
});

describe('a fault in our own code is internal_error, not network (d-f499ed)', () => {
  it('shared classifier (Unpaywall)', async () => {
    route([['api.unpaywall.org', codeFault]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'internal_error' } });
  });
  it('shared classifier: a fetch-style TypeError with a cause stays network (control)', async () => {
    route([['api.unpaywall.org', fetchFault]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'network' } });
  });
  it('expression of concern classifier', async () => {
    route([['api.crossref.org', codeFault], ['europepmc', () => ok({ resultList: { result: [] } })]]);
    const r = await lib.checkReferenceForEOCDetailed(ref());
    expect(JSON.stringify(r)).toContain('internal_error');
  });
  it('retraction classifier', async () => {
    route([['openretractions', codeFault]]);
    const d = await lib.checkRetractionDetailed(DOI, { sources: ['openretractions'] });
    expect(d.sourcesUnavailable).toEqual([expect.objectContaining({ source: 'openretractions', reason: 'internal_error' })]);
  });
  it('DOAJ classifier', async () => {
    route([['doaj.org', codeFault]]);
    expect(await lib.checkDOAJ('1932-6203')).toMatchObject({ found: false, unavailable: true, reason: 'internal_error' });
  });
});

/**
 * d-ee7580: Unpaywall's own miss is its framework's default 404 page (measured 2026-12-10 on
 * three unknown DOIs: text/html, "The requested URL was not found on the server"). Any other
 * 404 (a proxy's page, a captive portal, a gateway's JSON) is no answer about the DOI.
 */
describe('Unpaywall: only its own 404 is "no record" (d-ee7580)', () => {
  const OWN_404 = '<!doctype html>\n<html lang=en>\n<title>404 Not Found</title>\n<h1>Not Found</h1>\n<p>The requested URL was not found on the server. If you entered the URL manually please check your spelling and try again.</p>\n';
  // Served as text/html unless a test says otherwise (round 5: a response with no media type is not Unpaywall's page).
  const miss = (data: unknown, headers: Record<string, string> = { 'content-type': 'text/html; charset=utf-8' }) => () => { throw Object.assign(new Error('404'), { isAxiosError: true, response: { status: 404, data, headers } }); };
  it('Unpaywall\'s own 404 page is not_indexed', async () => {
    route([['api.unpaywall.org', miss(OWN_404)]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'not_indexed' } });
  });
  it('another HTML 404 is http_error', async () => {
    route([['api.unpaywall.org', miss('<!DOCTYPE html><html><body>Please sign in to the network</body></html>')]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'http_error' } });
  });
  it('a proxy HTML 404 with the same title and sentence is http_error (consult v0.7.0 round 2)', async () => {
    route([['api.unpaywall.org', miss('<!doctype html><html><head><title>404 Not Found</title></head><body><h1>Proxy route missing</h1><p>The requested URL was not found on the server. Contact your proxy administrator.</p></body></html>')]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'http_error' } });
  });
  it('a plain-text 404 quoting the same sentence is http_error (consult v0.7.0 round 1)', async () => {
    route([['api.unpaywall.org', miss('The requested URL was not found on the server (proxy)')]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'http_error' } });
  });
  it('the same page with no media type is http_error (consult v0.7.0 round 5)', async () => {
    route([['api.unpaywall.org', miss(OWN_404, {})]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'http_error' } });
  });
  it('the page markers inside a script are not the page (consult v0.7.0 round 5)', async () => {
    const page = `<!doctype html><html><head><script>var t = '<title>404 Not Found</title><h1>Not Found</h1>';</script></head><body><p>The requested URL was not found on the server. If you entered the URL manually please check your spelling and try again.</p><p>Proxy</p></body></html>`;
    route([['api.unpaywall.org', miss(page)]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'http_error' } });
  });
  it('the page inside a <template> is not the page (d-19219f, CONSTRUCTED)', async () => {
    route([['api.unpaywall.org', miss(`<!doctype html><html><body><template>${OWN_404}</template></body></html>`)]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'http_error' } });
  });
  it('a gateway JSON 404 is http_error', async () => {
    route([['api.unpaywall.org', miss({ message: 'Route not found' })]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'http_error' } });
  });
});

/**
 * d-7b14bd stays open: making the key decode until stable (tried for 0.7.0) made distinct DOIs one
 * and broke a DOI holding %20 (consult 2026-12-10, v0.7.0 round 1, Sol 1-2). These pin the
 * decode-once key. The validateDOI case the item named already passed on v0.6.0.
 */
describe("DOI key decodes once (consult v0.7.0 round 1)", () => {
  it("a record of 10.1000/a%252Fb is not the record of 10.1000/a/b", async () => {
    route([["api.crossref.org", () => ok({ message: { DOI: "10.1000/a%252Fb", title: ["Another work"] } })]]);
    expect(await lib.validateDOI("10.1000/a/b")).toMatchObject({ valid: false, unavailable: { reason: "malformed_response" } });
  });
  it("a DOI holding %20 keys as its cleaned form", () => {
    expect(lib.doiIdentityKey("10.1000/a%20b")).toBe(lib.doiIdentityKey(lib.cleanDoiInput("10.1000/a%20b")));
  });
  it("Unpaywall: the record of a DOI holding %20 is its answer", async () => {
    route([["api.unpaywall.org", () => ok({ doi: "10.1000/a%20b", is_oa: false })]]);
    expect(await lib.checkReferenceForOpenAccessDetailed({ id: "r", raw_text: "x", doi: "10.1000/a%20b" })).toMatchObject({ complete: true });
  });
  it("validateDOI accepts the Crossref record of a DOI holding an encoded percent (pinned)", async () => {
    route([["api.crossref.org", () => ok({ message: { DOI: "10.1000/a%25b", title: ["x"] } })]]);
    expect((await lib.validateDOI("https://doi.org/10.1000/a%2525b")).valid).toBe(true);
  });
});

/** d-221d75: expression of concern and replies sent the default contact address, never the caller's. */
describe('expression of concern and replies send the caller\'s contact address (d-221d75)', () => {
  const ua = () => axiosGetMock.mock.calls.filter((c: any[]) => String(c[0]).includes('api.crossref.org')).map((c: any[]) => String(c[1]?.headers?.['User-Agent']));
  it('expression of concern', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI } })], ['europepmc', () => ok({ resultList: { result: [] } })]]);
    await lib.checkReferenceForEOCDetailed(ref(), { crossrefEmail: 'someone@example.org' });
    expect(ua().length).toBeGreaterThan(0);
    expect(ua().every((u: string) => u.includes('someone@example.org'))).toBe(true);
  });
  it('replies', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI, relation: {} } })]]);
    await lib.checkReferenceForRepliesDetailed(ref(), { crossrefEmail: 'someone@example.org' });
    expect(ua().length).toBeGreaterThan(0);
    expect(ua().every((u: string) => u.includes('someone@example.org'))).toBe(true);
  });
  it('control: without creds the default address is sent', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI, relation: {} } })]]);
    await lib.checkReferenceForRepliesDetailed(ref());
    expect(ua()[0]).not.toContain('someone@example.org');
  });
});

/** d-8600d9: Europe PMC took the first non-blank abstract even when a later hit of the same DOI had a usable one. */
describe('Europe PMC abstract: a usable hit wins over a short one (d-8600d9)', () => {
  const LONG = 'Participants judged risky choices under time pressure across three preregistered studies. '.repeat(4);
  const run = (result: any[]) => lib.fetchAbstract(DOI, { sources: ['europepmc'], httpGet: async () => ({ resultList: { result } }) });
  it('a short first hit and a usable second hit: the usable one is found', async () => {
    const r = await run([{ doi: DOI, abstractText: 'Erratum.' }, { doi: DOI, abstractText: LONG }]);
    expect(r).toMatchObject({ status: 'found', source: 'europepmc' });
    expect(r.abstract).toContain('time pressure');
  });
  it('control: only short hits stay too short', async () => {
    const r = await run([{ doi: DOI, abstractText: 'Erratum.' }, { doi: DOI, abstractText: 'Correction.' }]);
    expect(r.abstract).toBeNull();
  });
});

/**
 * d-cf8c88: the retraction check called a body that is not the source's answer `server_error`;
 * every other check calls it `malformed_response` (a 200) or `http_error` (a 404 that is not the
 * source answering). Found alongside: any other status (403) read as `network`.
 */
describe('retraction names a non-answer as every other check does (d-cf8c88)', () => {
  const thrown = (status: number, data?: unknown) => () => { throw Object.assign(new Error(String(status)), { isAxiosError: true, response: { status, data, headers: {} } }); };
  it('a Crossref record of another DOI is malformed_response', async () => {
    route([['api.crossref.org/works/', () => ok({ message: { DOI: '10.9999/other' } })]]);
    const d = await lib.checkRetractionDetailed(DOI, { sources: ['crossref'] });
    expect(d.sourcesUnavailable).toEqual([expect.objectContaining({ source: 'crossref', reason: 'malformed_response' })]);
  });
  it('a Crossref 200 without a record is malformed_response', async () => {
    route([['api.crossref.org/works/', () => ok({})]]);
    const d = await lib.checkRetractionDetailed(DOI, { sources: ['crossref'] });
    expect(d.sourcesUnavailable).toEqual([expect.objectContaining({ source: 'crossref', reason: 'malformed_response' })]);
  });
  it('an OpenRetractions 200 that is no answer is malformed_response', async () => {
    route([['openretractions', () => ok('<html>maintenance</html>')]]);
    const d = await lib.checkRetractionDetailed(DOI, { sources: ['openretractions'] });
    expect(d.sourcesUnavailable).toEqual([expect.objectContaining({ source: 'openretractions', reason: 'malformed_response' })]);
  });
  it('an OpenRetractions 404 without a JSON body is http_error', async () => {
    route([['openretractions', thrown(404, '<html>Not Found</html>')]]);
    const d = await lib.checkRetractionDetailed(DOI, { sources: ['openretractions'] });
    expect(d.sourcesUnavailable).toEqual([expect.objectContaining({ source: 'openretractions', reason: 'http_error' })]);
  });
  it('a Crossref 403 is http_error, not network', async () => {
    route([['api.crossref.org/works/', thrown(403)]]);
    const d = await lib.checkRetractionDetailed(DOI, { sources: ['crossref'] });
    expect(d.sourcesUnavailable).toEqual([expect.objectContaining({ source: 'crossref', reason: 'http_error', detail: '403' })]);
  });
  it('control: a 503 stays server_error', async () => {
    route([['openretractions', thrown(503)]]);
    const d = await lib.checkRetractionDetailed(DOI, { sources: ['openretractions'] });
    expect(d.sourcesUnavailable).toEqual([expect.objectContaining({ source: 'openretractions', reason: 'server_error' })]);
  });
});

/** d-03210f: date parts written as digit text ("2019", "3") are the same date; other text is none. */
describe('formatDateParts reads digit text parts (d-03210f)', () => {
  it.each([
    [['2019', '3', '5'], '2019-03-05'],
    [['2019', '3'], '2019-03'],
    [['2019'], '2019'],
    [[2019, '03', 5], '2019-03-05'],
  ])('%j -> %s', (parts, want) => expect(lib.formatDateParts(parts)).toBe(want));
  it.each([
    [['2019', 'March']], [[2024, '13']], [['20.5']], [['2019', '2', '30']], [[' 2019']], [['-5']], [['2019', '']],
  ])('%j is no date', (parts) => expect(lib.formatDateParts(parts)).toBeUndefined());
});

/** d-b2e959: two year/date copies left over from 0.4.0. */
describe('dedup completeness and relation dates (d-b2e959)', () => {
  const base = { id: 'r', raw_text: 'x', normalized_title: 'a title', normalized_authors: ['smith'] };
  it('a year of "in press" does not count as a year for completeness', () => {
    expect(lib.scoreMetadataCompleteness({ ...base, normalized_year: 'in press' }))
      .toBeLessThan(lib.scoreMetadataCompleteness({ ...base, normalized_year: '2019' }));
  });
  it('control: "in press" scores as a missing year', () => {
    expect(lib.scoreMetadataCompleteness({ ...base, normalized_year: 'in press' }))
      .toBe(lib.scoreMetadataCompleteness({ ...base }));
  });
  it('a relation date is zero-padded (already so since 0.4.0; pinned)', async () => {
    route([['api.crossref.org/works/', () => ok({ message: { DOI, 'updated-by': [{ type: 'retraction', source: 'publisher', DOI: '10.1234/notice', updated: { 'date-parts': [[2022, 3, 5]] } }] } })]]);
    const r = await lib.checkRetraction(DOI, { sources: ['crossref'], checkReplacement: false });
    expect(r.retractionDate).toBe('2022-03-05');
  });
});

/**
 * d-d220c5 (review hypothesis "a Crossref 200 without a message reads as an invalid DOI"):
 * validateDOI answered `valid: false` both for a DOI that is not registered and for a lookup
 * no source answered; only an error-string convention told them apart. Now every no-answer
 * carries `unavailable`, and a definitive "not registered" carries none.
 */
describe('validateDOI says when it could not check (d-d220c5)', () => {
  const thrown = (status: number, data?: unknown) => () => { throw Object.assign(new Error(String(status)), { isAxiosError: true, response: { status, data, headers: {} } }); };
  const fresh = (tag: string) => `10.1234/vd-${tag}-${Math.random().toString(36).slice(2)}`;
  it('a 200 without a work record', async () => {
    route([['api.crossref.org', () => ok('<html>portal</html>')]]);
    expect(await lib.validateDOI(fresh('a'))).toMatchObject({ valid: false, unavailable: { reason: 'malformed_response' } });
  });
  it('a record of another DOI', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI: '10.9999/other' } })]]);
    expect(await lib.validateDOI(fresh('b'))).toMatchObject({ valid: false, unavailable: { reason: 'malformed_response' } });
  });
  it('a Crossref 429', async () => {
    route([['api.crossref.org', thrown(429)]]);
    expect(await lib.validateDOI(fresh('c'))).toMatchObject({ valid: false, unavailable: { reason: 'rate_limited' } });
  }, 60_000); // crossrefGet retries a 429 with backoff before giving up
  it('Crossref 404 and doi.org gives no answer', async () => {
    route([['api.crossref.org', thrown(404, 'Resource not found.')]]);
    axiosHeadMock.mockResolvedValue({ status: 503, headers: {} });
    expect(await lib.validateDOI(fresh('d'))).toMatchObject({ valid: false, unavailable: { reason: 'server_error' } });
  });
  it('control: Crossref 404 and doi.org 404 is a definitive invalid, with no unavailable', async () => {
    route([['api.crossref.org', thrown(404, 'Resource not found.')], ['/api/handles/', () => ({ status: 404, data: { responseCode: 100 } })]]); // the handle API confirms absence (recorded 2026-12-20; d-d882de)
    axiosHeadMock.mockResolvedValue({ status: 404, headers: {} });
    const r = await lib.validateDOI(fresh('e'));
    expect(r.valid).toBe(false);
    expect(r.unavailable).toBeUndefined();
  });
  it('control: a valid DOI has no unavailable', async () => {
    const d = fresh('f');
    route([['api.crossref.org', () => ok({ message: { DOI: d, title: ['x'] } })]]);
    const r = await lib.validateDOI(d);
    expect(r).toMatchObject({ valid: true });
    expect(r.unavailable).toBeUndefined();
  });
});

/**
 * d-afd1d7: the earliest notice was picked by text sort, so a year-only "2020" came before
 * "2020-03-05" though it may be later; and noticeDay returned the year when the date-time gave
 * the day. (The retraction comparator's transitivity half was fixed in 0.5.0 round 6.)
 */
describe('notice dates: earliest at the precision both carry (d-afd1d7)', () => {
  const upd = (parts: any[], dt?: string) => ({ 'date-parts': [parts], ...(dt ? { 'date-time': dt } : {}) });
  it('noticeDay takes the date-time\'s day when the parts give only its year or month', () => {
    expect(lib.noticeDay(upd([2020], '2020-03-05T10:00:00Z'))).toBe('2020-03-05');
    expect(lib.noticeDay(upd([2020, 3], '2020-03-05T10:00:00Z'))).toBe('2020-03-05');
  });
  it('compareNoticeDays: a year before 1000 or a date not on the calendar sorts last (consult v0.7.0 rounds 1-2)', () => {
    // Date.UTC read 0050 as 1950; isCalendarDate (the shared rule) reads years 1000-9999 only.
    expect(['1951', '0050', '1900'].sort(lib.compareNoticeDays)).toEqual(['1900', '1951', '0050']);
    expect(['2020-12-32', '2020'].sort(lib.compareNoticeDays)).toEqual(['2020', '2020-12-32']);
  });
  it('replies: a repeated correction DOI keeps its dated copy (consult v0.7.0 round 2)', async () => {
    const c = (doi: string, parts?: any[]) => ({ type: 'correction', source: 'publisher', DOI: doi, ...(parts ? { updated: upd(parts) } : {}) });
    route([['api.crossref.org', () => ok({ message: { DOI, relation: {}, 'updated-by': [c('10.1234/a'), c('10.1234/a', [2020, 1, 1]), c('10.1234/b', [2021, 1, 1])] } })]]);
    const r = await lib.checkReferenceForRepliesDetailed(ref());
    expect(r.issues.find((i: any) => i.code === 'HAS_ERRATA')?.metadata).toMatchObject({ replyCount: 2, replyDOI: '10.1234/a', replyDate: '2020-01-01' });
  });
  it('control: a date-time outside the parts\' period does not replace them', () => {
    expect(lib.noticeDay(upd([2020], '2021-03-05T10:00:00Z'))).toBe('2020');
    expect(lib.noticeDay(upd([2020, 3, 4], '2020-03-05T10:00:00Z'))).toBe('2020-03-04');
  });
  const notice = (n: number, parts: any[]) => ({ type: 'correction', source: 'publisher', DOI: `10.1234/c${n}`, updated: upd(parts) });
  it('replies: a year-only correction does not sort before a dated one of the same year', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI, relation: {}, 'updated-by': [notice(1, [2020]), notice(2, [2020, 3, 5])] } })]]);
    const r = await lib.checkReferenceForRepliesDetailed(ref());
    expect(r.issues.find((i: any) => i.code === 'HAS_ERRATA')?.metadata).toMatchObject({ replyDate: '2020-03-05', replyDOI: '10.1234/c2' });
  });
  it('replies control: an earlier year still comes first', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI, relation: {}, 'updated-by': [notice(2, [2020, 3, 5]), notice(1, [2019])] } })]]);
    const r = await lib.checkReferenceForRepliesDetailed(ref());
    expect(r.issues.find((i: any) => i.code === 'HAS_ERRATA')?.metadata.replyDate).toBe('2019');
  });
  it('expression of concern: the same rule', async () => {
    const eoc = (n: number, parts: any[]) => ({ ...notice(n, parts), type: 'expression_of_concern' });
    route([['api.crossref.org', () => ok({ message: { DOI, 'updated-by': [eoc(1, [2020]), eoc(2, [2020, 3, 5])] } })], ['europepmc', () => ok({ resultList: { result: [] } })]]);
    const r = await lib.checkReferenceForEOCDetailed(ref());
    expect(JSON.stringify(r.issues)).toContain('2020-03-05');
    expect(JSON.stringify(r.issues)).not.toMatch(/"2020"/);
  });
});

describe('retraction date: the same day rule (d-afd1d7)', () => {
  it('a year-only notice with a date-time on a day of that year is dated by the day', async () => {
    route([['api.crossref.org/works/', () => ok({ message: { DOI, 'updated-by': [{ type: 'retraction', source: 'publisher', DOI: '10.1234/notice', updated: { 'date-parts': [[2022]], 'date-time': '2022-03-05T10:00:00Z' } }] } })]]);
    const r = await lib.checkRetraction(DOI, { sources: ['crossref'], checkReplacement: false });
    expect(r.retractionDate).toBe('2022-03-05');
  });
});

/**
 * d-5dfb65: an unlabelled "1004-1028" in a reference is a page range, yet it passes the ISSN
 * check digit and was read as the journal's ISSN, hiding a labelled ISSN later in the text.
 */
describe('ISSN from reference text (d-5dfb65)', () => {
  const meta = (raw: string) => lib.extractJournalMetadata({ id: 'r', raw_text: raw });
  beforeEach(() => route([]));
  it('a page range that passes the check digit is not an ISSN', async () => {
    expect((await meta('Smith, J. (2020). A work. Journal of Things, 3, 1004-1028.')).issn).toBeUndefined();
  });
  it('a labelled ISSN after a page range is read', async () => {
    expect((await meta('Smith, J. (2020). A work. Journal of Things, 3, 1004-1028. ISSN 0028-0836.')).issn).toBe('0028-0836');
  });
  // consult v0.7.0 rounds 1-2: no rule tells an unlabelled ISSN from a page range or an article
  // number, so only a labelled ISSN is read; every unlabelled candidate is listed as passed over.
  it.each([
    ['Smith, J. (2020). A work. PLoS ONE. ISSN 1932-6203.', '1932-6203'],
    ['Smith, J. (2020). A work. PLoS ONE. eISSN: 1932-6203.', '1932-6203'],
    ['Smith, J. (2020). A work. PLoS ONE. ISSN (Online) 1932-6203.', '1932-6203'],
    ['Smith, J. (2020). A work. Journal of Guesswork ISSN (1932-6203).', '1932-6203'],
  ])('a labelled ISSN is read: %s', async (raw, issn) => {
    expect((await meta(raw)).issn).toBe(issn);
  });
  it.each([
    ['Smith, J. (2010). A work. Am Nat 175:1-10. 0003-0147', '0003-0147'],
    ['Smith, J. (2020). A work. Journal of Things, 3, pp. 1000-1301.', '1000-1301'],
    ['Smith, J. (2020). A work. Journal of Guesswork, 1004-1028 pp.', '1004-1028'],
    ['Smith, J. (2020). A work. Journal of Guesswork, article 1004-1028.', '1004-1028'],
    ['Smith, J. (2020). A work. Journal of Guesswork, 2019, 1932-6203.', '1932-6203'],
  ])('an unlabelled ISSN-shaped number is not read, and is listed: %s', async (raw, n) => {
    const m = await meta(raw);
    expect(m.issn).toBeUndefined();
    expect(m.issnTextRejected).toContain(n);
  });
  it('DOAJ: an invalid ISSN is could-not-check with its reason (pinned)', async () => {
    expect(await lib.checkDOAJ('1004-1029')).toMatchObject({ found: false, unavailable: true, reason: 'invalid_issn' });
  });
});

/** d-53987c (isValidReference part): real references were skipped as "not a reference". */
describe('isValidReference reads more author and year forms (d-53987c)', () => {
  const v = (raw: string) => lib.isValidReference({ id: 'r', raw_text: raw });
  it.each([
    "McDonald, J. (2019). Risk and choice. Journal of Things, 3, 1-2.",
    "O'Brien, K. (2019). Risk and choice. Journal of Things, 3, 1-2.",
    'van Dijk, E. (2019). Risk and choice. Journal of Things, 3, 1-2.',
    'Smith, J. (2019, March 3). Risk and choice. Blog of Things.',
    'Smith, J. (in press). Risk and choice. Journal of Things.',
  ])('%s is a reference', (raw) => expect(v(raw)).toBe(true));
  it.each([
    'We replicated the effect (2019) in a larger sample of students.',
    'Note. Values in brackets are 95% confidence intervals for the estimates.',
  ])('control: %s is not', (raw) => expect(v(raw)).toBe(false));
});

/**
 * d-afd63b: (1) the copyright pattern "(c) 2019 Elsevier Ltd." set the publisher to the year;
 * (2) the DOI's journal record filled the ISSN and publisher next to a journal name guessed
 * from the text, binding one journal's ISSN to another journal's name.
 */
describe('journal metadata binds fields of one journal (d-afd63b)', () => {
  it('the copyright pattern gives the publisher, not the year', async () => {
    route([]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2019). A work. Some Review, 3, 1-2. © 2019 Elsevier Ltd. All rights reserved.' }, false);
    expect(m.publisher).toBe('Elsevier Ltd');
  });
  it('the DOI\'s journal replaces a journal name guessed from the text', async () => {
    route([['api.openalex.org', () => ok({ doi: `https://doi.org/${DOI}`, primary_location: { source: { display_name: 'Real Journal of Things', issn_l: '0028-0836', host_organization_name: 'Real Publisher' } } })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Journal of Guesswork, 3, 1-2.', doi: DOI });
    expect(m).toMatchObject({ journal: 'Real Journal of Things', issn: '0028-0836', publisher: 'Real Publisher' });
  });
  const source = (s: Record<string, unknown>) => () => ok({ doi: `https://doi.org/${DOI}`, primary_location: { source: s } });
  it("the record ISSN replaces one read from the text when the record names the journal (consult v0.7.0 round 1)", async () => {
    route([['api.openalex.org', source({ display_name: 'Nature', issn_l: '0028-0836', host_organization_name: 'Nature Publisher' })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Journal of Guesswork, ISSN 1932-6203.', doi: DOI });
    expect(m).toMatchObject({ journal: 'Nature', issn: '0028-0836', publisher: 'Nature Publisher' });
    expect(m.issnTextRejected).toContain('1932-6203');
  });
  it("a record naming the journal with no ISSN drops the text ISSN (consult v0.7.0 round 2)", async () => {
    route([['api.openalex.org', source({ display_name: 'Nature', host_organization_name: 'Nature Publisher' })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Journal of Guesswork, ISSN 1932-6203.', doi: DOI });
    expect(m.journal).toBe('Nature');
    expect(m.issn).toBeUndefined();
    expect(m.issnTextRejected).toContain('1932-6203');
  });
  it("a record naming the journal with no publisher drops the text publisher (consult v0.7.0 round 2)", async () => {
    route([['api.openalex.org', source({ display_name: 'Nature', issn_l: '0028-0836' })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Journal of Guesswork. Published by Guesswork Press.', doi: DOI });
    expect(m).toMatchObject({ journal: 'Nature', issn: '0028-0836' });
    expect(m.publisher).toBeUndefined();
  });
  it("all three fields from the text: the DOI record is still asked (consult v0.7.0 round 2)", async () => {
    route([['api.openalex.org', source({ display_name: 'Nature', issn_l: '0028-0836', host_organization_name: 'Nature Publisher' })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Journal of Guesswork, ISSN 0028-0836. Published by Guesswork Press.', doi: DOI });
    expect(m).toMatchObject({ journal: 'Nature', issn: '0028-0836', publisher: 'Nature Publisher' });
  });
});

/** d-4dcd8d: private date and ISSN readers go through the shared ones in util/normalize. */
describe('one date reader and one ISSN reader (d-4dcd8d)', () => {
  it('the retraction date reads date parts as formatDateParts does (digit text)', async () => {
    route([['api.crossref.org/works/', () => ok({ message: { DOI, 'updated-by': [{ type: 'retraction', source: 'publisher', DOI: '10.1234/notice', updated: { 'date-parts': [['2022', '3', '5']] } }] } })]]);
    const r = await lib.checkRetraction(DOI, { sources: ['crossref'], checkReplacement: false });
    expect(r.retractionDate).toBe('2022-03-05');
  });
  it('OpenAlex journal search: the ISSN is the first valid one, in the one form', async () => {
    route([['api.openalex.org', () => ok({ results: [{ display_name: 'Journal of Things', issn_l: '1234-5678', issn: ['1234-5678', '00280836'] }] })]]);
    expect(await lib.searchOpenAlexByJournalName('Journal of Things')).toMatchObject({ found: true, issn: '0028-0836' });
  });
  it('OpenAlex DOI: the same', async () => {
    route([['api.openalex.org', () => ok({ doi: `https://doi.org/${DOI}`, primary_location: { source: { display_name: 'J', issn_l: 'n/a', issn: ['1932 6203'] } } })]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: true, issn: '1932-6203' });
  });
});

/**
 * Consult 2026-12-10, v0.7.0 round 3 (Sonnet, Sol). The class: a journal field read from the
 * reference text (an ISSN, a publisher, a guessed name) bound to a journal the DOI's record does
 * not confirm. Members: the reconciliation ran only for a guessed name (Crossref or parsed name
 * shielded a text ISSN/publisher); the name search renamed a DOI-identified journal; a repository
 * source was read as the journal; a nameless record left conflicting text values; the record's
 * second ISSN was not compared; the label grammar missed real labels and accepted non-labels;
 * two labelled ISSNs lost one; DOAJ unasked read as "not found"; Unpaywall markers by case/type.
 */
describe('the DOI record decides the journal fields (consult v0.7.0 round 3)', () => {
  const TEXT = 'Smith, J. (2020). A work. Journal of Guesswork. ISSN 1932-6203. Published by Guesswork Press.';
  const work = (s: Record<string, unknown>) => () => ok({ doi: `https://doi.org/${DOI}`, primary_location: { source: s } });
  const NATURE = { display_name: 'Nature', issn_l: '0028-0836', host_organization_name: 'Nature Publisher' };
  it.each([
    ['a parsed journal name', { parsed_data: { source: 'Nature' } }],
    ['a Crossref journal name', { doi_crossref_data: { DOI, 'container-title': ['Nature'] } }],
  ])('%s does not shield a text ISSN and publisher of another journal', async (_l, extra) => {
    route([['api.openalex.org/works', work(NATURE)]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: TEXT, doi: DOI, ...extra });
    expect(m).toMatchObject({ journal: 'Nature', issn: '0028-0836', publisher: 'Nature Publisher' });
    expect(m.issnTextRejected).toContain('1932-6203');
  });
  it('the name search does not rename a journal the DOI identified, and is not asked', async () => {
    route([
      ['api.openalex.org/works', work({ display_name: 'Journal of Things', issn_l: '0028-0836' })],
      ['api.openalex.org/sources', () => ok({ results: [{ type: 'journal', display_name: 'Journal of Things and Methods', issn_l: '1932-6203', host_organization_name: 'Other Publisher' }] })],
    ]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: TEXT, doi: DOI });
    expect(m.journal).toBe('Journal of Things');
    expect(m.issn).toBe('0028-0836');
    expect(m.publisher).toBeUndefined();
    expect(axiosGetMock.mock.calls.filter((c: any[]) => String(c[0]).includes('/sources')).length).toBe(0);
  });
  it('a name-search hit listing other ISSNs than the one held is not merged', async () => {
    route([['api.openalex.org/sources', () => ok({ results: [{ type: 'journal', display_name: 'Journal of Things and Methods', issn_l: '1932-6203', host_organization_name: 'Other Publisher' }] })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work.', doi_crossref_data: { DOI: '10.1234/x', 'container-title': ['Journal of Things'], ISSN: ['0028-0836'] }, doi: '10.1234/x' });
    expect(m).toMatchObject({ journal: 'Journal of Things', issn: '0028-0836' });
    expect(m.publisher).toBeUndefined();
  });
  it('a repository source is not the journal', async () => {
    route([['api.openalex.org/works', work({ type: 'repository', display_name: 'Repository X', host_organization_name: 'University X' })]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: false });
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: TEXT, doi: DOI });
    expect(m.journal).not.toBe('Repository X');
    expect(m.publisher).not.toBe('University X');
  });
  it('a nameless record with an ISSN and publisher replaces conflicting text values', async () => {
    route([['api.openalex.org/works', work({ issn_l: '0028-0836', host_organization_name: 'Nature Publisher' })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: TEXT, doi: DOI });
    expect(m).toMatchObject({ issn: '0028-0836', publisher: 'Nature Publisher' });
    expect(m.journal).toBeUndefined();
    expect(m.issnTextRejected).toContain('1932-6203');
  });
  it("a text ISSN the record lists as its second ISSN is kept", async () => {
    route([['api.openalex.org/works', work({ ...NATURE, issn: ['0028-0836', '1476-4687'] })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Journal of Guesswork. ISSN 1476-4687. Published by Nature Publisher.', doi: DOI });
    expect(m).toMatchObject({ journal: 'Nature', issn: '1476-4687', publisher: 'Nature Publisher' });
    expect(m.issnTextRejected ?? []).not.toContain('1476-4687');
  });
  it('two labelled ISSNs: the one the record lists is kept, whatever the order', async () => {
    route([['api.openalex.org/works', work({ display_name: 'Nature', issn_l: '1476-4687' })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Journal of Guesswork. eISSN 0028-0836; pISSN 1476-4687.', doi: DOI });
    expect(m.issn).toBe('1476-4687');
    expect(m.issnTextRejected).toContain('0028-0836');
  });
  // Round 5: with no DOI-bound source, the text is the venue and both its labelled ISSNs are its
  // editions, so the second is not passed over (round 3 listed it).
  it('two labelled ISSNs, no record: the first is read and the second is kept as one of the venue ISSNs', async () => {
    route([]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Journal of Guesswork. eISSN 0028-0836; pISSN 1476-4687.' }, false);
    expect(m.issn).toBe('0028-0836');
    expect(m.issnTextRejected).toBeUndefined();
  });
  it('a failing labelled ISSN given twice is listed once', async () => {
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Journal of Guesswork. ISSN 1004-1029. Again ISSN 1004-1029.' }, false);
    expect(m.issnTextRejected).toEqual(['1004-1029']);
  });
  const meta = (frag: string) => lib.extractJournalMetadata({ id: 'r', raw_text: `Smith, J. (2020). A work. Journal of Guesswork. ${frag}` }, false);
  it.each([
    ['ISSN-L 1932-6203', '1932-6203'],
    ['ISSN (Online): 1932-6203', '1932-6203'],
    ['ISSN (print): 0028-0836', '0028-0836'],
    ['ISSN print 0028-0836', '0028-0836'],
    ['ISSN No. 1932-6203', '1932-6203'],
    ['ISSN number: 1932-6203', '1932-6203'],
    ['ISSN 19326203', '1932-6203'],
  ])('label form %s is read', async (frag, issn) => {
    expect((await meta(frag)).issn).toBe(issn);
  });
  it.each([
    ['ISSN (see pages) 1004-1028'],
    ['ISSN 1004-1028-5'],
  ])('%s is no labelled ISSN', async (frag) => {
    expect((await meta(frag)).issn).toBeUndefined();
  });
  it('DOAJ with no ISSN was not asked, and the verdict says so', async () => {
    const doaj = await lib.checkDOAJ('');
    expect(doaj).toMatchObject({ found: false, unavailable: true, reason: 'no_issn' });
    const v = lib.determineVerdict(false, doaj, { isPredatory: false, confidence: 0, indicators: [], details: [] });
    expect(v.reasoning).not.toMatch(/Not found in Beall's List or DOAJ/);
    expect(v.reasoning).toMatch(/DOAJ could not be checked \(no_issn\)/);
  });
  const OWN = '<!doctype html>\n<html lang=en>\n<title>404 Not Found</title>\n<h1>Not Found</h1>\n<p>The requested URL was not found on the server. If you entered the URL manually please check your spelling and try again.</p>\n';
  const miss404 = (data: string, type: string) => () => { throw Object.assign(new Error('404'), { isAxiosError: true, response: { status: 404, data, headers: { 'content-type': type } } }); };
  it('Unpaywall: the page served as plain text is not its own 404', async () => {
    route([['api.unpaywall.org', miss404(OWN, 'text/plain')]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'http_error' } });
  });
  it('Unpaywall: tag case does not matter', async () => {
    route([['api.unpaywall.org', miss404(OWN.replace('</h1>', '</H1>'), 'text/html; charset=utf-8')]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'not_indexed' } });
  });
});

/**
 * Consult 2026-12-10, v0.7.0 round 4 (Sonnet, Sol). Same class, closed structurally: the venue
 * (name, ISSN, publisher) comes from one source, the strongest that identifies it (Crossref, then
 * the DOI's OpenAlex record, then the text); a weaker source fills a field only when it agrees
 * (shares an ISSN or names the same journal). Members: a parsed name beside the record's ISSN
 * and publisher; a Crossref ISSN beside the record's publisher; a publisher-only record; a
 * name-search hit with no ISSN renaming an ISSN-bound journal; a guess merged with a hit while a
 * text publisher stayed; a third record ISSN; the venue in a non-primary location; an ebook
 * platform; label grammar (padded edition, embedded label, minus sign, lists, ISSNs, dash/equals
 * separators, edition word after the colon); Unpaywall media type and comments.
 */
describe('one venue from one source (consult v0.7.0 round 4)', () => {
  const work = (source: Record<string, unknown>, extra: Record<string, unknown> = {}) => () => ok({ doi: `https://doi.org/${DOI}`, primary_location: { source }, ...extra });
  const BETA = { type: 'journal', display_name: 'Beta Review', issn_l: '0028-0836', host_organization_name: 'Beta Press' };
  const base = (extra: Record<string, unknown>, tail = '') => ({ id: 'r', doi: DOI, raw_text: `Smith, J. (2020). A work.${tail}`, ...extra });
  it('a parsed name gives way to the record: the whole tuple is the record\'s', async () => {
    route([['api.openalex.org/works', work(BETA)]]);
    const m = await lib.extractJournalMetadata(base({ parsed_data: { source: 'Alpha Review' } }, ' ISSN 1932-6203.'));
    expect(m).toMatchObject({ journal: 'Beta Review', issn: '0028-0836', publisher: 'Beta Press' });
    expect(m.issnTextRejected).toContain('1932-6203');
  });
  it('a Crossref venue that the record contradicts takes nothing from the record or the text', async () => {
    route([['api.openalex.org/works', work(BETA)]]);
    const m = await lib.extractJournalMetadata(base({ doi_crossref_data: { DOI, 'container-title': ['Alpha Review'], ISSN: ['1932-6203'] } }, ' Published by Alpha Press.'));
    expect(m).toMatchObject({ journal: 'Alpha Review', issn: '1932-6203' });
    expect(m.publisher).toBeUndefined();
  });
  it('a Crossref venue the record agrees with is completed from it', async () => {
    route([['api.openalex.org/works', work({ ...BETA, display_name: 'Alpha Review', issn_l: '1932-6203' })]]);
    const m = await lib.extractJournalMetadata(base({ doi_crossref_data: { DOI, 'container-title': ['Alpha Review'], ISSN: ['1932-6203'] } }));
    expect(m).toMatchObject({ journal: 'Alpha Review', issn: '1932-6203', publisher: 'Beta Press' });
  });
  it('a publisher-only record does not overwrite a venue it does not identify', async () => {
    route([['api.openalex.org/works', work({ type: 'journal', host_organization_name: 'Beta Press' })]]);
    const m = await lib.extractJournalMetadata(base({ parsed_data: { source: 'Alpha Review' } }, ' ISSN 1932-6203. Published by Alpha Press.'));
    expect(m).toMatchObject({ journal: 'Alpha Review', issn: '1932-6203', publisher: 'Alpha Press' });
  });
  it('a record with only an id leaves the text venue whole (the guess is not dropped alone)', async () => {
    route([['api.openalex.org/works', work({ id: 'https://openalex.org/S1' })]]);
    const m = await lib.extractJournalMetadata(base({}, ' Journal of Guesswork. ISSN 1932-6203. Published by Alpha Press.'));
    expect(m).toMatchObject({ journal: 'Journal of Guesswork', issn: '1932-6203', publisher: 'Alpha Press' });
  });
  it('a name-search hit with no ISSN does not rename an ISSN-bound journal', async () => {
    route([['api.openalex.org/sources', () => ok({ results: [{ type: 'journal', display_name: 'Alpha Review Plus', host_organization_name: 'Beta Press' }] })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work.', doi_crossref_data: { 'container-title': ['Alpha Review'], ISSN: ['1932-6203'] } });
    expect(m).toMatchObject({ journal: 'Alpha Review', issn: '1932-6203' });
    expect(m.publisher).toBeUndefined();
  });
  it('a name-search hit with another publisher than the text one is not merged', async () => {
    route([['api.openalex.org/sources', () => ok({ results: [{ type: 'journal', display_name: 'Alpha Review', issn_l: '0028-0836', host_organization_name: 'Beta Press' }] })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Published by Alpha Press.', parsed_data: { source: 'Alpha Review' } });
    expect(m).toMatchObject({ journal: 'Alpha Review', publisher: 'Alpha Press' });
    expect(m.issn).toBeUndefined();
  });
  it('a third ISSN of the record counts as the record\'s', async () => {
    route([['api.openalex.org/works', work({ ...BETA, issn: ['1932-6203', '1476-4687'] })]]);
    const m = await lib.extractJournalMetadata(base({}, ' Beta Review. ISSN 1476-4687.'));
    expect(m.issn).toBe('1476-4687');
    expect(m.issnTextRejected ?? []).not.toContain('1476-4687');
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ issns: ['0028-0836', '1932-6203', '1476-4687'] });
  });
  it('the venue in a later location is used when the primary one is a repository', async () => {
    route([['api.openalex.org/works', work({ type: 'repository', display_name: 'Repository X' }, { locations: [{ source: { type: 'repository', display_name: 'Repository X' } }, { source: BETA }] })]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: true, journalTitle: 'Beta Review', issn: '0028-0836' });
  });
  it('an ebook platform is no venue', async () => {
    route([['api.openalex.org/works', work({ type: 'ebook platform', display_name: 'Book Platform', host_organization_name: 'Beta Press' })]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: false });
  });
  const meta = (frag: string) => lib.extractJournalMetadata({ id: 'r', raw_text: `Smith, J. (2020). A work. Journal of Guesswork. ${frag}` }, false);
  it.each([
    ['ISSN ( Online ) 1932-6203', '1932-6203'],
    ['ISSNs: 1932-6203 and 0028-0836', '1932-6203'],
    ['ISSN: print 1932-6203; online 0028-0836', '1932-6203'],
    ['ISSN – 1932-6203', '1932-6203'],
    ['ISSN= 1932-6203', '1932-6203'],
  ])('label form %s is read', async (frag, issn) => {
    expect((await meta(frag)).issn).toBe(issn);
  });
  it.each([
    ['ISSNs: 1932-6203 and 0028-0836', '0028-0836'],
    ['ISSN: print 1932-6203; online 0028-0836', '0028-0836'],
    ['ISSN 1932-6203 (print), 0028-0836 (online)', '0028-0836'],
  ])('the list after a label is read: %s keeps %s as a labelled ISSN', async (frag, second) => {
    // The record lists the second, not the first: only a labelled read of the second keeps it.
    route([['api.openalex.org/works', work({ type: 'journal', display_name: 'Nature', issn_l: '1476-4687', issn: ['1476-4687', second] })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', doi: DOI, raw_text: `Smith, J. (2020). A work. Journal of Guesswork. ${frag}` });
    expect(m.issn).toBe(second);
  });
  it.each([
    ['préISSN: 19326203'],
    ['ISSN 1004-1028−5'],
  ])('%s is no labelled ISSN', async (frag) => {
    expect((await meta(frag)).issn).toBeUndefined();
  });
  const OWN = '<!doctype html>\n<html lang=en>\n<title>404 Not Found</title>\n<h1>Not Found</h1>\n<p>The requested URL was not found on the server. If you entered the URL manually please check your spelling and try again.</p>\n';
  const miss404 = (data: string, type: string) => () => { throw Object.assign(new Error('404'), { isAxiosError: true, response: { status: 404, data, headers: { 'content-type': type } } }); };
  it('Unpaywall: a non-HTML media type naming html is not its own 404', async () => {
    route([['api.unpaywall.org', miss404(OWN, 'text/plain; profile=html')]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'http_error' } });
  });
  it('Unpaywall: the markers inside an HTML comment do not count', async () => {
    route([['api.unpaywall.org', miss404(`<h1>Gateway routing error</h1><!--${OWN.replace('<title>', '<TITLE>')}-->`, 'text/html')]]);
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'http_error' } });
  });
});

/**
 * Consult 2026-12-10, v0.7.0 round 5 (Sonnet, Sol): agreement was judged against a venue that
 * grew as sources merged, so a chain of partial matches brought in a third journal; Crossref's
 * name hid the text's; the name search renamed to a sibling; label parsing was quadratic.
 */
describe('every field describes one journal (consult v0.7.0 round 5)', () => {
  const work = (source: Record<string, unknown>, extra: Record<string, unknown> = {}) => () => ok({ doi: `https://doi.org/${DOI}`, primary_location: { source }, ...extra });
  const base = (extra: Record<string, unknown>, tail = '') => ({ id: 'r', doi: DOI, raw_text: `Smith, J. (2020). A work.${tail}`, ...extra });
  // Round 6 reversed round 5 here: an ISSN in common outweighs a different name, because Crossref
  // and OpenAlex name one journal differently (an abbreviation against the full title).
  it('a record sharing an ISSN under another name of the journal completes it (Sol 1, round 6 Sonnet 1)', async () => {
    route([['api.openalex.org/works', work({ type: 'journal', display_name: 'Proceedings of the National Academy of Sciences', issn_l: '0027-8424', issn: ['0027-8424', '1091-6490'], host_organization_name: 'National Academy of Sciences' })]]);
    const m = await lib.extractJournalMetadata(base({ doi_crossref_data: { DOI, 'container-title': ['Proc Natl Acad Sci U S A'], ISSN: ['0027-8424'] } }));
    expect(m).toMatchObject({ journal: 'Proc Natl Acad Sci U S A', issn: '0027-8424', publisher: 'National Academy of Sciences' });
  });
  it('names that differ by a word are different journals (Sol 1)', async () => {
    route([['api.openalex.org/works', work({ type: 'journal', display_name: 'Law Medicine', issn_l: '1932-6203', host_organization_name: 'Beta Press' })]]);
    const m = await lib.extractJournalMetadata(base({ doi_crossref_data: { DOI, 'container-title': ['Law and Medicine'] } }));
    expect(m.journal).toBe('Law and Medicine');
    expect(m.issn).toBeUndefined();
    expect(m.publisher).toBeUndefined();
  });
  it('the text name is read beside Crossref\'s, so the text publisher of the same journal is kept (Sol 2)', async () => {
    const m = await lib.extractJournalMetadata(base({ doi_crossref_data: { DOI, 'container-title': ['Alpha Review'] }, parsed_data: { source: 'Alpha Review' } }, ' Published by Alpha Press.'), false);
    expect(m).toMatchObject({ journal: 'Alpha Review', publisher: 'Alpha Press' });
  });
  it('a name-search hit for a sibling journal is not used (Sonnet 4, Sol 3)', async () => {
    route([['api.openalex.org/sources', () => ok({ results: [{ type: 'journal', display_name: 'Alpha Reviews', issn_l: '0028-0836', host_organization_name: 'Beta Press' }] })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work.', parsed_data: { source: 'Alpha Review' } });
    expect(m.journal).toBe('Alpha Review');
    expect(m.issn).toBeUndefined();
    expect(m.publisher).toBeUndefined();
  });
  it('an empty primary source does not hide a later venue (Sol 4)', async () => {
    route([['api.openalex.org/works', work({}, { locations: [{ source: {} }, { source: { type: 'journal', display_name: 'Beta Review', issn_l: '0028-0836' } }] })]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: true, journalTitle: 'Beta Review', issn: '0028-0836' });
  });
  it('with Crossref ISSNs, the text picks among them and a foreign one is listed (Sol 5)', async () => {
    const m = await lib.extractJournalMetadata(base({ doi_crossref_data: { DOI, 'container-title': ['Alpha Review'], ISSN: ['1932-6203', '0028-0836'] } }, ' ISSN 0028-0836. eISSN 1476-4687.'), false);
    expect(m.issn).toBe('0028-0836');
    expect(m.issnTextRejected).toEqual(['1476-4687']);
  });
  it('the venue\'s own second ISSN given in the text is not listed as passed over (Sonnet 7)', async () => {
    route([['api.openalex.org/works', work({ type: 'journal', display_name: 'Beta Review', issn_l: '0028-0836', issn: ['0028-0836', '1932-6203'] })]]);
    const m = await lib.extractJournalMetadata(base({}, ' ISSN 0028-0836. eISSN 1932-6203.'));
    expect(m.issn).toBe('0028-0836');
    expect(m.issnTextRejected).toBeUndefined();
  });
  const meta = (frag: string) => lib.extractJournalMetadata({ id: 'r', raw_text: `Smith, J. (2020). A work. Journal of Guesswork. ${frag}` }, false);
  it('ISSN run into its number is read (Sol 6)', async () => {
    expect((await meta('ISSN19326203.')).issn).toBe('1932-6203');
  });
  it('ISSN inside an identifier is no label (Sol 6)', async () => {
    const m = await meta('foo_ISSN: 1932-6203.');
    expect(m.issn).toBeUndefined();
    expect(m.issnTextRejected).toEqual(['1932-6203']);
  });
  it('a page range after a labelled ISSN is not read as a second ISSN (Sonnet 8, Sol 6)', async () => {
    const m = await meta('ISSN 1932-6203, 1004-1028 pp.');
    expect(m.issn).toBe('1932-6203');
    expect(m.issnTextRejected).toEqual(['1004-1028']);
  });
  it('a number running on is no ISSN, labelled or not (Sonnet 8)', async () => {
    const m = await meta('Article 1932-6203-5.');
    expect(m.issn).toBeUndefined();
    expect(m.issnTextRejected).toBeUndefined();
  });
  it('a long run of spaces after a label is read quickly (Sonnet 6, Sol 7)', async () => {
    const raw = `Smith, J. (2020). A work. ISSN:${' '.repeat(40000)}print${' '.repeat(40000)}x`;
    const t0 = Date.now();
    await lib.extractJournalMetadata({ id: 'r', raw_text: raw }, false);
    expect(Date.now() - t0).toBeLessThan(400);
  });

  // Three journals; each source names one of them (or none) with any subset of its fields. Every
  // field returned must belong to one journal.
  it('over every combination of sources, the fields returned describe one journal', async () => {
    const J = {
      A: { name: 'Alpha Review', issn: '1932-6203', pub: 'Alpha Press' },
      B: { name: 'Beta Review', issn: '0028-0836', pub: 'Beta Press' },
      C: { name: 'Gamma Review', issn: '1476-4687', pub: 'Gamma Press' },
    } as const;
    type L = keyof typeof J;
    const letterOf = (v: string | undefined) => (Object.keys(J) as L[]).find((k) => v !== undefined && Object.values(J[k]).includes(v as never));
    const choices: Array<[L, number] | null> = [null];
    for (const k of ['A', 'B', 'C'] as L[]) for (let mask = 1; mask < 8; mask++) choices.push([k, mask]);
    const spy = jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => { fn(); return 0; }) as any);
    const bad: string[] = [];
    try {
      for (const cr of choices) for (const rec of choices) for (const tx of [null, ...choices.filter((c) => c && c[0] !== 'C')]) {
        const has = (c: [L, number] | null, bit: number) => !!c && (c[1] & bit) !== 0;
        // Round 6: Crossref and the OpenAlex record are two views of this DOI, so a publisher from
        // one that names no journal is the publisher of the journal the other names. Not a mix.
        if ((cr?.[1] === 4 && rec && rec[1] !== 4) || (rec?.[1] === 4 && cr && cr[1] !== 4)) continue;
        const crossref: Record<string, unknown> = { DOI };
        if (cr && has(cr, 1)) crossref['container-title'] = [J[cr[0]].name];
        if (cr && has(cr, 2)) crossref.ISSN = [J[cr[0]].issn];
        if (cr && has(cr, 4)) crossref.publisher = J[cr[0]].pub;
        const source: Record<string, unknown> = { type: 'journal' };
        if (rec && has(rec, 1)) source.display_name = J[rec[0]].name;
        if (rec && has(rec, 2)) source.issn_l = J[rec[0]].issn;
        if (rec && has(rec, 4)) source.host_organization_name = J[rec[0]].pub;
        route([
          ['api.openalex.org/works', rec ? work(source) : () => ok({ doi: `https://doi.org/${DOI}`, primary_location: null })],
          ['api.openalex.org/sources', () => ok({ results: [] })],
        ]);
        let tail = '';
        if (tx && has(tx, 2)) tail += ` ISSN ${J[tx[0]].issn}.`;
        if (tx && has(tx, 4)) tail += ` Published by ${J[tx[0]].pub}.`;
        const ref: Record<string, unknown> = { id: 'r', doi: DOI, raw_text: `Smith, J. (2020). A work.${tail}` };
        if (tx && has(tx, 1)) ref.parsed_data = { source: J[tx[0]].name };
        if (cr) ref.doi_crossref_data = crossref;
        const m = await lib.extractJournalMetadata(ref);
        const letters = new Set([m.journal, m.issn, m.publisher].filter((v) => v !== undefined).map((v) => letterOf(v) ?? `?${v}`));
        if (letters.size > 1) bad.push(`${JSON.stringify([cr, rec, tx])} -> ${JSON.stringify([m.journal, m.issn, m.publisher])}`);
      }
    } finally {
      spy.mockRestore();
    }
    expect(bad.slice(0, 5)).toEqual([]);
  }, 120000);
});

/** Consult 2026-12-10, v0.7.0 round 6 (Sonnet, Sol): cases seen in real reference lists. */
describe('one journal, its editions and real label spacing (consult v0.7.0 round 6)', () => {
  const work = (source: Record<string, unknown>, extra: Record<string, unknown> = {}) => () => ok({ doi: `https://doi.org/${DOI}`, primary_location: { source }, ...extra });
  const base = (extra: Record<string, unknown>, tail = '') => ({ id: 'r', doi: DOI, raw_text: `Smith, J. (2020). A work.${tail}`, ...extra });
  const NATURE = { type: 'journal', display_name: 'Nature', issn_l: '0028-0836', issn: ['0028-0836', '1476-4687'], host_organization_name: 'Springer Nature' };
  it('a Crossref publisher with no journal completes the record\u2019s journal (Sonnet 2)', async () => {
    route([['api.openalex.org/works', work({ type: 'journal', display_name: 'Beta Review', issn_l: '0028-0836' })]]);
    const m = await lib.extractJournalMetadata(base({ doi_crossref_data: { DOI, publisher: 'Elsevier BV' } }));
    expect(m).toMatchObject({ journal: 'Beta Review', issn: '0028-0836', publisher: 'Elsevier BV' });
  });
  it('the online ISSN the record lists is the journal\u2019s, not passed over (Sonnet 3, Sol 3)', async () => {
    route([['api.openalex.org/works', work(NATURE)]]);
    const m = await lib.extractJournalMetadata(base({ doi_crossref_data: { DOI, 'container-title': ['Nature'], ISSN: ['0028-0836'] } }, ' eISSN 1476-4687.'));
    expect(m.issn).toBe('1476-4687');
    expect(m.issnTextRejected).toBeUndefined();
  });
  it('a stray text ISSN is not adopted beside the record\u2019s (Sol 1)', async () => {
    route([['api.openalex.org/works', work({ ...NATURE, issn: ['1476-4687'] })]]);
    const m = await lib.extractJournalMetadata(base({ doi_crossref_data: { DOI, 'container-title': ['Nature'], publisher: 'Springer Nature' }, parsed_data: { source: 'Nature' } }, ' Appendix: PLOS ONE, ISSN 1932-6203; eISSN 1476-4687.'));
    expect(m).toMatchObject({ journal: 'Nature', issn: '1476-4687', publisher: 'Springer Nature' });
    expect(m.issnTextRejected).toEqual(['1932-6203']);
  });
  it('the venue\u2019s ISSN inside an old Elsevier DOI is not listed as passed over (Sonnet 4)', async () => {
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (1991). A work. Lancet. https://doi.org/10.1016/0140-6736(91)90001-X', doi_crossref_data: { 'container-title': ['The Lancet'], ISSN: ['0140-6736'] } }, false);
    expect(m.issn).toBe('0140-6736');
    expect(m.issnTextRejected).toBeUndefined();
  });
  const meta = (frag: string) => lib.extractJournalMetadata({ id: 'r', raw_text: `Smith, J. (2020). A work. Nature. ${frag}`, parsed_data: { source: 'Nature' } }, false);
  it.each([
    ['ISSN:   0028-0836.', '0028-0836'],
    ['ISSN (  Online ) 1476-4687.', '1476-4687'],
    ['ISSN print:  0028-0836.', '0028-0836'],
  ])('label with PDF spacing %s is read (Sol 5)', async (frag, issn) => {
    const m = await meta(frag);
    expect(m.issn).toBe(issn);
    expect(m.issnTextRejected).toBeUndefined();
  });
  it('an invalid first ISSN opens no list (Sol 5)', async () => {
    const m = await meta('ISSNs 1932-6204, 1004-1028 pp.');
    expect(m.issn).toBeUndefined();
    expect(m.issnTextRejected).toEqual(expect.arrayContaining(['1932-6204', '1004-1028']));
  });
  it('a same-title hit with no publisher is not paired with the text publisher (Sol 2)', async () => {
    route([['api.openalex.org/sources', () => ok({ results: [{ type: 'journal', display_name: 'Alpha Review', issn_l: '1932-6203' }] })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Published by Alpha Press.', parsed_data: { source: 'Alpha Review' } });
    expect(m).toMatchObject({ journal: 'Alpha Review', publisher: 'Alpha Press' });
    expect(m.issn).toBeUndefined();
  });
  it('a name-search hit does not add ISSNs to a Crossref list (Sol 2)', async () => {
    route([['api.openalex.org/sources', () => ok({ results: [{ type: 'journal', display_name: 'Nature', issn_l: '0028-0836', issn: ['1932-6203'], host_organization_name: 'Springer Nature' }] })]]);
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. ISSN 1932-6203.', doi_crossref_data: { 'container-title': ['Nature'], ISSN: ['0028-0836'] } });
    expect(m.issn).toBe('0028-0836');
    expect(m.issnTextRejected).toEqual(['1932-6203']);
  });
  it('a source whose only ISSN is not one does not hide a later venue (Sol 4)', async () => {
    route([['api.openalex.org/works', work({ type: 'journal', issn_l: 'not an ISSN' }, { locations: [{ source: { type: 'journal', display_name: 'Nature', issn_l: '0028-0836' } }] })]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: true, journalTitle: 'Nature', issn: '0028-0836' });
  });
  it('a long malformed Unpaywall 404 page is classified quickly (Sol 6)', async () => {
    route([['api.unpaywall.org', () => { throw Object.assign(new Error('404'), { isAxiosError: true, response: { status: 404, data: '<'.repeat(60000), headers: { 'content-type': 'text/html' } } }); }]]);
    const t0 = Date.now();
    expect(await lib.checkReferenceForOpenAccessDetailed(ref())).toMatchObject({ complete: false, unavailable: { reason: 'http_error' } });
    expect(Date.now() - t0).toBeLessThan(400);
  });
});

/** Consult 2026-12-10, v0.7.0 round 7 (Sonnet, Sol): the name search and real publisher spellings. */
describe('name search and publisher spellings (consult v0.7.0 round 7)', () => {
  const hdsr = () => JSON.parse(readFileSync('tests/fixtures/crossref/has-reply.json', 'utf8')).message;
  const sources = (hit: Record<string, unknown>) => route([['api.openalex.org/sources', () => ok({ results: [{ type: 'journal', ...hit }] })]]);
  it('Harvard Data Science Review: no ISSN held, so the name search does not supply one (owner decision 2026-12-11)', async () => {
    sources({ display_name: 'Harvard data science review', issn_l: '2644-2353', issn: ['2644-2353'], host_organization_name: null });
    const m = await lib.extractJournalMetadata({ id: 'kolda', raw_text: 'Kolda, Tamara. "Mathematics: The Tao of Data Science." Harvard Data Science Review (2020).', doi_crossref_data: hdsr() });
    expect(m).toMatchObject({ journal: 'Harvard Data Science Review', publisher: 'MIT Press' });
    expect(m.issn).toBeUndefined();
    expect(axiosGetMock.mock.calls.some((c: any[]) => String(c[0]).includes('/sources'))).toBe(false);
  });
  it('a Crossref name with no ISSN gets no ISSN from the name search (Journal of Risk Research)', async () => {
    sources({ display_name: 'Journal of Risk Research', issn_l: '1366-9877', host_organization_name: 'Taylor & Francis' });
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work.', doi_crossref_data: { 'container-title': ['Journal of Risk Research'], publisher: 'Informa UK Limited' } });
    expect(m).toEqual({ venueSource: 'crossref', journal: 'Journal of Risk Research', publisher: 'Informa UK Limited' });
  });
  it('a text name and publisher with no ISSN get no ISSN from the name search', async () => {
    sources({ display_name: 'Alpha Review', issn_l: '1932-6203', host_organization_name: 'Wiley-Blackwell' });
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Published by Wiley.', parsed_data: { source: 'Alpha Review' } });
    expect(m.issn).toBeUndefined();
    expect(axiosGetMock.mock.calls.some((c: any[]) => String(c[0]).includes('/sources'))).toBe(false);
  });
  it('a text publisher sharing only a company word with the hit\u2019s does not', async () => {
    sources({ display_name: 'Alpha Review', issn_l: '1932-6203', host_organization_name: 'Beta Press' });
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Published by Alpha Press.', parsed_data: { source: 'Alpha Review' } });
    expect(m.issn).toBeUndefined();
  });
});

/**
 * v0.7.0 /release review (R2, d-ea4bb5): every piece of venue evidence passed over is named in
 * venuePassedOver, and every location skipped before the venue is counted. One test per reject
 * path, plus a control with nothing passed over. R1 (d-7b33fa): one key for "the same journal
 * name", used both to pick a name-search hit and to accept it.
 */
describe('venue evidence passed over is named (v0.7.0 release review)', () => {
  const work = (s: Record<string, unknown>, extra: Record<string, unknown> = {}) => () => ok({ doi: `https://doi.org/${DOI}`, primary_location: { source: s }, ...extra });
  const sources = (...hits: Record<string, unknown>[]) => route([['api.openalex.org/sources', () => ok({ results: hits.map((h) => ({ type: 'journal', ...h })) })]]);
  const passed = async (ref: Record<string, unknown>, useOpenAlex = false) => (await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work.', ...ref }, useOpenAlex)).venuePassedOver;
  it('control: a text name that confirms Crossref passes nothing over', async () => {
    expect(await passed({ parsed_data: { source: 'Nature' }, doi_crossref_data: { 'container-title': ['Nature'], ISSN: ['0028-0836'] } })).toBeUndefined();
  });
  it('a text name of another journal', async () => {
    expect(await passed({ parsed_data: { source: 'Science' }, doi_crossref_data: { 'container-title': ['Nature'], ISSN: ['0028-0836'] } })).toEqual(['text: another name']);
  });
  it('a text name that does not confirm an ISSN-only record', async () => {
    expect(await passed({ parsed_data: { source: 'Alpha Review' }, doi_crossref_data: { ISSN: ['1932-6203'] } })).toEqual(['text: does not confirm the journal']);
  });
  it('an OpenAlex DOI record of another journal', async () => {
    route([['api.openalex.org/works', work({ type: 'journal', display_name: 'Nature', issn_l: '0028-0836' })]]);
    expect(await passed({ doi: DOI, doi_crossref_data: { DOI, ISSN: ['1932-6203'] } }, true)).toEqual(['openalex doi record: no ISSN in common']);
  });
  it('a held ISSN no name-search hit lists', async () => {
    sources({ display_name: 'Alpha Review', issn_l: '0028-0836', host_organization_name: 'Beta Press' });
    expect(await passed({ raw_text: 'Smith, J. (2020). A work. Alpha Review. ISSN 1932-6203.', parsed_data: { source: 'Alpha Review' } }, true)).toEqual(['openalex name search: none of the top 5 results lists these ISSNs']);
  });
  it('a name-search hit listing the held ISSN gives the publisher, whatever its name', async () => {
    sources({ display_name: 'Alpha Reviews (Online)', issn_l: '1932-6203', host_organization_name: 'Beta Press' });
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Alpha Review. ISSN 1932-6203.', parsed_data: { source: 'Alpha Review' } });
    expect(m).toEqual({ venueSource: 'text', journal: 'Alpha Review', issn: '1932-6203', publisher: 'Beta Press' });
  });
  it('a text publisher already held: the name search is not asked', async () => {
    sources({ display_name: 'Alpha Review', issn_l: '1932-6203', host_organization_name: 'Beta Press' });
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. ISSN 1932-6203. Published by Alpha Press.', parsed_data: { source: 'Alpha Review' } });
    expect(m.publisher).toBe('Alpha Press');
    expect(axiosGetMock.mock.calls.some((c: any[]) => String(c[0]).includes('/sources'))).toBe(false);
  });
  it('more than 20 ISSN labels', async () => {
    expect(await passed({ raw_text: 'Smith, J. (2020). A work. ' + 'ISSN 1932-6203. '.repeat(21) })).toContain('text: over 20 ISSN labels');
  });
  it('more than 10 ISSNs in one list', async () => {
    expect(await passed({ raw_text: 'Smith, J. (2020). A work. ISSNs 1932-6203' + ', 0028-0836'.repeat(11) + '.' })).toContain('text: over 10 ISSNs in a list');
  });
  it('a repository location before the journal is counted once', async () => {
    route([['api.openalex.org/works', work({ type: 'repository', display_name: 'Repository X' }, { locations: [{ source: { type: 'repository', display_name: 'Repository X' } }, { source: { type: 'journal', display_name: 'Nature', issn_l: '0028-0836' } }] })]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: true, journalTitle: 'Nature', locationsPassedOver: 1 });
  });
  it('control: a journal primary location passes nothing over', async () => {
    route([['api.openalex.org/works', work({ type: 'journal', display_name: 'Nature', issn_l: '0028-0836' })]]);
    expect((await lib.resolveOpenAlexByDOI(DOI)).locationsPassedOver).toBeUndefined();
  });
  it('the held ISSN picks the hit among journals of one name (R1, owner decision 2026-12-11)', async () => {
    sources({ display_name: 'Law Medicine', issn_l: '0028-0836', host_organization_name: 'Wrong Press' }, { display_name: 'Law and Medicine', issn_l: '1932-6203', host_organization_name: 'Right Press' });
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. ISSN 1932-6203.', parsed_data: { source: 'Law and Medicine' } });
    expect(m).toMatchObject({ journal: 'Law and Medicine', issn: '1932-6203', publisher: 'Right Press' });
  });
});

/** Consult 2026-12-10, v0.7.0 round 9 (Sol): real journal names and records. */
describe('a leading The, same-name ties and real location lists (consult v0.7.0 round 9)', () => {
  const sources = (...hits: Record<string, unknown>[]) => route([['api.openalex.org/sources', () => ok({ results: hits.map((h) => ({ type: 'journal', ...h })) })]]);
  it('a citation with only a journal name gets no ISSN from the name search (Behrman 2004, owner decision 2026-12-11)', async () => {
    sources({ display_name: 'The Review of Economics and Statistics', issn_l: '0034-6535', host_organization_name: 'The MIT Press' });
    const m = await lib.extractJournalMetadata({ id: 'behrman', raw_text: 'Behrman, J. R., & Rosenzweig, M. R. (2004). The Returns to Birthweight. Review of Economics and Statistics, 86(2), 586-601.', parsed_data: { source: 'Review of Economics and Statistics' } });
    expect(m).toEqual({ venueSource: 'text', journal: 'Review of Economics and Statistics' });
    expect(axiosGetMock.mock.calls.some((c: any[]) => String(c[0]).includes('/sources'))).toBe(false);
  });
  it('two journals of the same name with no ISSN in common give no hit by name alone (Annals of Internal Medicine, round 10)', async () => {
    sources({ display_name: 'Annals of Internal Medicine', issn_l: '0003-4819', host_organization_name: 'American College of Physicians' },
      { display_name: 'The Annals of Internal Medicine', issn_l: '3064-6650', host_organization_name: 'Directive Publications' });
    expect(await lib.searchOpenAlexByJournalName('The Annals of Internal Medicine')).toEqual({ found: false, ambiguous: true });
  });
  it('a held ISSN picks the right one of two same-name journals (Berkman 2011, round 11)', async () => {
    sources({ display_name: 'The Annals of Internal Medicine', issn_l: '3064-6650', host_organization_name: 'Directive Publications' },
      { display_name: 'Annals of Internal Medicine', issn_l: '0003-4819', host_organization_name: 'American College of Physicians' });
    const m = await lib.extractJournalMetadata({ id: 'berkman', raw_text: 'Berkman, N. D., et al. (2011). Low health literacy and health outcomes. Annals of Internal Medicine, 155(2), 97-107. ISSN 0003-4819.', parsed_data: { source: 'Annals of Internal Medicine' } });
    expect(m).toEqual({ venueSource: 'text', journal: 'Annals of Internal Medicine', issn: '0003-4819', publisher: 'American College of Physicians' });
  });
  it('a look-alike alone in the results gives nothing to a name-only citation (round 11)', async () => {
    sources({ display_name: 'The Annals of Internal Medicine', issn_l: '3064-6650', host_organization_name: 'Directive Publications' });
    const m = await lib.extractJournalMetadata({ id: 'berkman', raw_text: 'Berkman, N. D., et al. (2011). Low health literacy and health outcomes. Annals of Internal Medicine, 155(2), 97-107.', parsed_data: { source: 'Annals of Internal Medicine' } });
    expect(m).toEqual({ venueSource: 'text', journal: 'Annals of Internal Medicine' });
  });
  it('control: two records of one journal sharing an ISSN are one hit, and a record with an ISSN beats a stub', async () => {
    sources({ display_name: 'Annals of Internal Medicine' }, { display_name: 'Annals of Internal Medicine', issn_l: '0003-4819' }, { display_name: 'Annals of internal medicine', issn: ['0003-4819'] });
    expect(await lib.searchOpenAlexByJournalName('Annals of Internal Medicine')).toMatchObject({ found: true, issn: '0003-4819' });
  });
  it('a journal split across two records: the held ISSN finds its record (Journal of Health, round 11)', async () => {
    sources({ display_name: 'Journal of Health (JoH)', issn: ['2407-6376'] }, { display_name: 'Journal of Health (JoH)', issn: ['2355-8857'], host_organization_name: 'Gunabangsa' });
    const m = await lib.extractJournalMetadata({ id: 'joh', raw_text: 'A, B. (2023). A work. Journal of Health (JoH). ISSN 2355-8857.', parsed_data: { source: 'Journal of Health (JoH)' } });
    expect(m).toMatchObject({ issn: '2355-8857', publisher: 'Gunabangsa' });
  });
  it('a text eISSN the print-only deposit does not list is named as no ISSN in common (JAMA)', async () => {
    const jama = JSON.parse(readFileSync('tests/fixtures/crossref/retraction/jama-notice.json', 'utf8')).message;
    const m = await lib.extractJournalMetadata({ id: 'jama', doi: '10.1001/jama.2019.11954', raw_text: 'Aboumatar H, Wise RA. Notice of Retraction. JAMA. 2019;322(14):1417-1418. eISSN 1538-3598.', parsed_data: { source: 'JAMA' }, doi_crossref_data: jama }, false);
    expect(m.venuePassedOver).toEqual(['text: no ISSN in common']);
  });
  it('a preprint with only repository locations counts them (bioRxiv 10.1101/2020.02.07.939207)', async () => {
    const biorxiv = { source: { type: 'repository', display_name: 'bioRxiv' } };
    route([['api.openalex.org/works', () => ok({ doi: `https://doi.org/${DOI}`, primary_location: biorxiv, locations: [biorxiv, { source: { type: 'repository', display_name: 'PubMed Central' } }, { source: { type: 'repository', display_name: 'PubMed' } }] })]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toEqual({ found: false, locationsPassedOver: 3 });
  });
});

describe('ISSN-matched name hits and publisher phrases (consult v0.7.0 round 12)', () => {
  const sources = (...hits: Record<string, unknown>[]) => route([['api.openalex.org/sources', () => ok({ results: hits.map((h) => ({ type: 'journal', ...h })) })]]);
  it('a "Publisher Correction:" title is not a publisher, so the held ISSN finds it (Sol r12, 10.1038/s41558-020-0708-1)', async () => {
    sources({ display_name: 'Nature Climate Change', issn_l: '1758-678X', issn: ['1758-678X', '1758-6798'], host_organization_name: 'Nature Portfolio' });
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Publisher Correction: Firing up ambition. (2020). Nature Climate Change, 10, 175. ISSN 1758-678X.', parsed_data: { source: 'Nature Climate Change' } });
    expect(m.publisher).toBe('Nature Portfolio');
  });
  it('a "Publisher:" label still gives the publisher', async () => {
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Alpha Review. Publisher: Alpha Press.', parsed_data: { source: 'Alpha Review' } }, false);
    expect(m.publisher).toBe('Alpha Press');
  });
  it('of two records listing the held ISSN, one naming a publisher is taken before a stub (Sonnet r12)', async () => {
    sources(
      { display_name: 'Annals of Internal Medicine', issn_l: '0003-4819', host_organization_name: null },
      { display_name: 'Annals of Internal Medicine', issn_l: '0003-4819', host_organization_name: 'American College of Physicians' },
    );
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Annals of Internal Medicine. ISSN 0003-4819.', parsed_data: { source: 'Annals of Internal Medicine' } });
    expect(m.publisher).toBe('American College of Physicians');
  });
  it('the pass-over says only the top results were searched (Sonnet r12)', async () => {
    sources({ display_name: 'Alpha Review', issn_l: '0028-0836', host_organization_name: 'Beta Press' });
    const m = await lib.extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work. Alpha Review. ISSN 1932-6203.', parsed_data: { source: 'Alpha Review' } });
    expect(m.venuePassedOver).toEqual(['openalex name search: none of the top 5 results lists these ISSNs']);
  });
});
