/**
 * d-94c809 (0.12.0): every lookup against every answer that is no answer. Each source checks its own
 * responses, so a check missing in one of them would read as that source's clean answer. The body is
 * served to every request a lookup makes; none may then report a complete or clean result.
 * The bodies are derived failure shapes (no recorded fixture can show a gateway page).
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const get: any = jest.fn<any>();
const head: any = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get, head, post: jest.fn(), isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');
lib.setLogger(null);

const DOI = '10.1234/asked';
const ref = { id: 'r', raw_text: 'Smith, J. (2020). A study of memory. Journal of Memory, 12(3), 1-9.', doi: DOI };
const fail = (status: number | undefined, data?: unknown, code?: string) => () => {
  throw Object.assign(new Error(code ?? `status ${status}`), { isAxiosError: true, code, ...(status ? { response: { status, data, headers: {} } } : {}) });
};
const ok = (data: unknown, status = 200) => () => ({ status, data, headers: {} });
const OTHER = { DOI: '10.9999/another', doi: '10.9999/another', title: ['Another work'], is_oa: false, retracted: false };

const ANSWERS: Array<[string, () => unknown]> = [
  ['200 HTML', ok('<!DOCTYPE html><html><body>Please sign in to the network</body></html>')],
  ['200 empty body', ok('')],
  ['200 null', ok(null)],
  ['200 {}', ok({})],
  ['200 [null]', ok([null])],
  ['200 with a null message', ok({ status: 'ok', message: null })],
  ['200 with the record of another work', ok({ ...OTHER, message: OTHER, results: [OTHER], resultList: { result: [OTHER] } })],
  ['206 partial', ok({ message: { DOI, title: ['A study of memory'] } }, 206)],
  ['404 HTML', fail(404, '<html><body>Not Found</body></html>')],
  ['404 JSON of a gateway', fail(404, { statusCode: 404, message: 'Not Found' })],
  ['401', fail(401)],
  ['429', fail(429)],
  ['503', fail(503)],
  ['timeout', fail(undefined, undefined, 'ECONNABORTED')],
  ['connection reset', fail(undefined, undefined, 'ECONNRESET')],
];

/** Each lookup, and whether its result says "could not check". */
const LOOKUPS: Array<[string, () => Promise<boolean>]> = [
  ['validateDOI', async () => { const r = await lib.validateDOI(DOI); return r.valid === false && !!r.unavailable; }],
  ['findDOIFromReferenceDetailed', async () => (await lib.findDOIFromReferenceDetailed(ref.raw_text)).status === 'lookup_failed'],
  ['checkRetractionDetailed, crossref', async () => { const r = await lib.checkRetractionDetailed(DOI); return r.complete === false && r.retraction.verdict === 'could_not_check'; }],
  ['checkRetractionDetailed, both sources', async () => { const r = await lib.checkRetractionDetailed(DOI, { sources: ['openretractions', 'crossref'] }); return r.complete === false && r.retraction.verdict === 'could_not_check'; }],
  ['resolveCitingPublicationDate', async () => { const r = await lib.resolveCitingPublicationDate(DOI); return !r.date && !r.publishedDate && !!(r.unavailable ?? r.reason ?? r.unknownReason ?? r.detail); }],
  ['checkReferenceForEOCDetailed', async () => { const r = await lib.checkReferenceForEOCDetailed(ref); return r.complete === false && r.issues.length === 0; }],
  ['checkReferenceForRepliesDetailed', async () => (await lib.checkReferenceForRepliesDetailed(ref)).complete === false],
  ['checkReferenceForPreprintDetailed', async () => (await lib.checkReferenceForPreprintDetailed(ref)).complete === false],
  ['checkReferenceForOpenAccessDetailed', async () => { const r = await lib.checkReferenceForOpenAccessDetailed(ref); return r.complete === false && r.issues.length === 0; }],
  ['getCitationCountDetailed', async () => { const r = await lib.getCitationCountDetailed(DOI); return r.complete === false && r.count === null; }],
  ['getCitingWorksDetailed', async () => { const r = await lib.getCitingWorksDetailed(DOI); return r.complete === false && r.works.length === 0; }],
  ['resolveOpenAlexByDOI', async () => { const r = await lib.resolveOpenAlexByDOI(DOI); return r.found === false && !!r.unavailable; }],
  ['searchOpenAlexByJournalName', async () => { const r = await lib.searchOpenAlexByJournalName('Journal of Memory'); return r.found === false && !!r.unavailable; }],
  ['checkDOAJ', async () => { const r = await lib.checkDOAJ('1234-5679'); return !!r.unavailable; }],
  ['fetchAbstract', async () => (await lib.fetchAbstract(DOI)).status === 'error'],
];

let serve: () => unknown;
beforeEach(() => {
  lib.clearShortDoiCache();
  get.mockImplementation(async () => serve());
  head.mockImplementation(async () => serve());
  jest.spyOn(globalThis, 'setTimeout').mockImplementation(((f: any) => { queueMicrotask(f); return 0; }) as any);
});

/** Public async functions with no lookup of their own to test here, and why. */
const NOT_LISTED: Record<string, string> = {
  crossrefGet: 'the request itself; its callers are listed',
  axiosJsonGet: 'the request itself; fetchAbstract is listed',
  findDOIFromReference: 'the plain form of findDOIFromReferenceDetailed: null for every miss',
  validateMultipleDOIs: 'validateDOI per DOI',
  checkRetraction: 'the plain form of checkRetractionDetailed',
  checkMultipleRetractions: 'checkRetraction per DOI',
  checkReferenceForEOC: 'the plain form of the detailed check',
  checkReferenceForReplies: 'the plain form of the detailed check',
  checkReferenceForPreprint: 'the plain form of the detailed check',
  checkReferenceForOpenAccess: 'the plain form of the detailed check',
  getCitationCount: 'the plain form of the detailed lookup',
  getCitingWorks: 'the plain form of the detailed lookup',
  fetchAbstracts: 'fetchAbstract per DOI',
  extractJournalMetadata: 'reads the reference; its OpenAlex lookups are listed',
  expandShortDoi: 'doi.org HEAD requests: tests/doi',
  doiForLookup: 'asks doi.org only for a shortDOI or a page ending: tests/doi',
  referenceForLookup: 'doiForLookup per field',
  resolveReferenceDoi: 'doiForLookup on the first field that holds a DOI',
};
it('every public async function is in the table or says why not', () => {
  const isAsync = (f: unknown) => typeof f === 'function' && f.constructor.name === 'AsyncFunction';
  const listed = new Set([...LOOKUPS.map(([n]) => n.split(',')[0]), ...Object.keys(NOT_LISTED)]);
  const names = Object.keys(lib).filter((k) => isAsync(lib[k]));
  expect(names.length).toBeGreaterThan(20);
  expect(names.filter((n) => !listed.has(n))).toEqual([]);
});

describe('an answer that is no answer is never a clean result', () => {
  for (const [name, lookup] of LOOKUPS) {
    it.each(ANSWERS)(`${name}: %s`, async (_shape, answer) => {
      serve = answer;
      get.mockClear();
      expect(await lookup()).toBe(true);
      expect(get.mock.calls.length).toBeGreaterThan(0);
    });
  }
});
