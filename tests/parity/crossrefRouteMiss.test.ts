/**
 * d-7f4447 (consult 2026-12-10 v0.7.0 round 1, Sol 5). Class: "a 404 that is not the source's own
 * miss reads as the source's 'not indexed'". Crossref's own miss is the text "Resource not found.";
 * a gateway's route miss is JSON. Both bodies were measured live on 2026-12-20:
 *   api.crossref.org/works/10.1037/notreal-xyz -> 404 text/plain "Resource not found."
 *   api.crossref.org/workz/10.1037/notreal     -> 404 application/json ROUTE_MISS below
 * Members, one row each: expression of concern, replies, preprint, retraction, validateDOI (Crossref
 * 404 sends the DOI to doi.org), and the OpenAlex journal search (a search route: no 404 is an
 * answer). The abstract adapter already read it this way and is the control.
 */
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';

const axiosGetMock: any = jest.fn<any>();
const axiosHeadMock: any = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: axiosGetMock, head: axiosHeadMock, post: async () => { throw new Error('no'); }, isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const httpError = (status: number, data?: unknown) =>
  Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status, data, headers: {} } });
const ROUTE_MISS = { status: 'error', 'message-type': 'route-not-found', 'message-version': '1.0.0', message: 'Route not found' };
const OWN_MISS = 'Resource not found.';
const DOI = '10.1234/abc';
const ref = () => ({ id: 'r1', raw_text: 'Smith, J. (2020). A work.', doi: DOI });

function route(crossref: unknown) {
  axiosGetMock.mockImplementation(async (url: string) => {
    const u = String(url);
    if (u.includes('api.crossref.org')) throw httpError(404, crossref);
    if (u.includes('europepmc')) return { status: 200, data: { hitCount: 0, resultList: { result: [] } }, headers: {} };
    if (u.includes('api.openalex.org')) throw httpError(404, crossref);
    if (u.includes('doi.org/api/handles')) return { status: 404, data: { responseCode: 100, handle: DOI }, headers: {} };
    throw httpError(404);
  });
  axiosHeadMock.mockResolvedValue({ status: 404, headers: {} });
}

beforeEach(() => { axiosGetMock.mockReset(); axiosHeadMock.mockReset(); lib.setLogger(null); });
afterEach(() => lib.setLogger(undefined));

const BODIES: Array<[string, unknown, boolean]> = [
  ['a route miss (JSON)', ROUTE_MISS, false],
  ['a 404 with no body', undefined, false],
  ['an HTML 404 page', '<html><body>404 Not Found</body></html>', false],
  ["Crossref's own miss (control)", OWN_MISS, true],
];

describe.each(BODIES)('%s', (_label, body, ownMiss) => {
  it('expression of concern: CrossRef', async () => {
    route(body);
    const r = await lib.checkReferenceForEOCDetailed(ref());
    const cr = r.sourcesUnavailable.find((s: any) => s.source === 'CrossRef');
    expect(cr?.reason).toBe(ownMiss ? 'not_indexed' : 'http_error');
  });
  it('replies', async () => {
    route(body);
    const r = await lib.checkReferenceForRepliesDetailed(ref());
    expect(r.unavailable?.reason).toBe(ownMiss ? 'not_indexed' : 'http_error');
  });
  it('preprint', async () => {
    route(body);
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.unavailable?.reason).toBe(ownMiss ? 'not_indexed' : 'http_error');
  });
  it('retraction: crossref', async () => {
    route(body);
    const d = await lib.checkRetractionDetailed(DOI, { sources: ['crossref'] });
    expect(d.sourcesUnavailable.find((s: any) => s.source === 'crossref')?.reason).toBe(ownMiss ? 'not_indexed' : 'http_error');
  });
  it('validateDOI: only an own miss asks doi.org', async () => {
    route(body);
    const r = await lib.validateDOI(DOI);
    expect(r.valid).toBe(false);
    if (ownMiss) {
      expect(axiosHeadMock).toHaveBeenCalled();
      expect(r.unavailable).toBeUndefined(); // the handle API says not registered: an answer
    } else {
      expect(axiosHeadMock).not.toHaveBeenCalled();
      expect(r.unavailable?.reason).toBe('http_error');
    }
  });
});

describe('OpenAlex journal search: a search route, so no 404 is "not indexed"', () => {
  it.each(BODIES)('%s', async (_label, body) => {
    route(body);
    const r = await lib.searchOpenAlexByJournalName('Journal of Things');
    expect(r).toMatchObject({ found: false, unavailable: true });
    expect(String(r.reason)).not.toMatch(/not_indexed/);
  });
});
