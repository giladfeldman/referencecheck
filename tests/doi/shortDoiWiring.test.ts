// Every DOI-keyed check expands a shortDOI (10/abc) through doi.org before its lookup (0.6.0,
// debt d-03db7e / d-46b16b). Before, only validateDOI did; every other check reported
// "shortDOI not expanded" and looked nothing up.
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const axiosGetMock: any = jest.fn<any>();
const axiosHeadMock: any = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: axiosGetMock, head: axiosHeadMock, post: jest.fn<any>(), isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const SHORT = '10/gt3vmw';
const FULL = '10.1234/full.5';
const notFound = () => Object.assign(new Error('Request failed with status code 404'), { isAxiosError: true, response: { status: 404, data: {}, headers: {} } });
const askedFull = () => axiosGetMock.mock.calls.some(([u]: [string]) => u.includes(FULL) || u.includes(encodeURIComponent(FULL)));
// A source asked about the shortDOI; doi.org's own handle API is the resolver, not a source (d-d882de).
const askedShort = () => axiosGetMock.mock.calls.some(([u]: [string]) => /10(?:%2F|\/)gt3vmw/iu.test(u) && !u.includes('doi.org/api/handles/'));

beforeEach(() => {
  axiosGetMock.mockReset(); axiosHeadMock.mockReset(); lib.clearShortDoiCache();
  axiosGetMock.mockImplementation(async () => { throw notFound(); });
});
const expands = () => axiosHeadMock.mockResolvedValue({ status: 301, headers: { location: `https://doi.org/${FULL}` } });
// Unregistered: the resolver's 404 and the handle API's 404 with responseCode 100 (recorded 2026-12-20 for
// 10/notreal9z); a resolver 404 alone is no answer since d-d882de.
const unregistered = () => {
  axiosHeadMock.mockResolvedValue({ status: 404, headers: {} });
  axiosGetMock.mockImplementation(async (url: string) => {
    if (String(url).includes('/api/handles/')) return { status: 404, data: { responseCode: 100 } };
    throw notFound();
  });
};

const CHECKS: Array<[string, () => Promise<unknown>]> = [
  ['retraction', () => lib.checkRetractionDetailed(SHORT)],
  ['expression of concern', () => lib.checkReferenceForEOCDetailed({ id: 'r', doi: SHORT })],
  ['open access', () => lib.checkReferenceForOpenAccessDetailed({ id: 'r', doi: SHORT })],
  ['replies', () => lib.checkReferenceForRepliesDetailed({ id: 'r', doi: SHORT })],
  ['preprint', () => lib.checkReferenceForPreprintDetailed({ id: 'r', doi: SHORT })],
  ['OpenAlex by DOI', () => lib.resolveOpenAlexByDOI(SHORT)],
  ['citation count', () => lib.getCitationCountDetailed(SHORT)],
  ['citing works', () => lib.getCitingWorksDetailed(SHORT)],
  ['abstract', () => lib.fetchAbstract(SHORT, { sources: ['crossref'] })],
  ['abstracts (batch)', () => lib.fetchAbstracts([SHORT], { sources: ['crossref'] }).then((m: Map<string, unknown>) => [...m.values()])],
  ['citing paper date', () => lib.resolveCitingPublicationDate(SHORT)],
];

describe('a shortDOI is expanded before every DOI-keyed lookup', () => {
  it.each(CHECKS)('%s looks up the full DOI', async (_n, run) => {
    expands();
    const result = await run();
    expect(askedFull()).toBe(true);
    expect(askedShort()).toBe(false);
    expect(JSON.stringify(result ?? null)).not.toContain('shortDOI not expanded');
  });
  it.each(CHECKS)('%s says why when the shortDOI is not registered', async (_n, run) => {
    unregistered();
    const result = await run().catch((e: Error) => ({ thrown: e.message }));
    expect(askedShort()).toBe(false);
    // The batch abstract lookup has no detail field: an unregistered shortDOI is invalid_doi there.
    expect(JSON.stringify(result ?? null)).toMatch(_n === 'abstracts (batch)' ? /"status":"invalid_doi"/u : /not-registered/u);
  });
  it('doi.org unreachable is a network failure, not an unregistered shortDOI', async () => {
    axiosHeadMock.mockRejectedValue(Object.assign(new Error('connect ECONNREFUSED'), { isAxiosError: true, code: 'ECONNREFUSED' }));
    const r: any = await lib.checkReferenceForOpenAccessDetailed({ id: 'r', doi: SHORT });
    expect(r.unavailable.reason).toBe('network');
    expect(askedShort()).toBe(false);
  }, 15000);
  it('a full DOI is never sent to doi.org', async () => {
    await lib.checkReferenceForOpenAccessDetailed({ id: 'r', doi: FULL });
    expect(axiosHeadMock).not.toHaveBeenCalled();
    expect(askedFull()).toBe(true);
  });
});
