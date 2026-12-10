// A DOI copied with a journal page's ending ("10.3389/x.01234/full", ".../pdf", "#sec1") is looked
// up without it when doi.org says the DOI as written is not registered (0.6.0, debt d-d85982).
// Before, every source was asked for the DOI as written and answered "no record".
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const axiosGetMock: any = jest.fn<any>();
const axiosHeadMock: any = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: axiosGetMock, head: axiosHeadMock, post: jest.fn<any>(), isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const BARE = '10.3389/fpsyg.2017.01234';
const notFound = () => Object.assign(new Error('Request failed with status code 404'), { isAxiosError: true, response: { status: 404, data: {}, headers: {} } });
// doi.org's handle API: only the DOIs in `registered` are registered.
let registered: Set<string>;
const isHandle = (u: string) => u.includes('doi.org/api/handles/');
const sourceCalls = () => axiosGetMock.mock.calls.map(([u]: [string]) => u).filter((u: string) => !isHandle(u));
const asked = (doi: string) => sourceCalls().some((u: string) => {
  const d = decodeURIComponent(u);
  const at = d.toLowerCase().indexOf(doi.toLowerCase());
  return at >= 0 && !/^[/#.][a-z]/iu.test(d.slice(at + doi.length));
});

beforeEach(() => {
  axiosGetMock.mockReset(); axiosHeadMock.mockReset(); lib.clearShortDoiCache();
  registered = new Set([BARE, '10.58079/pdf']);
  axiosGetMock.mockImplementation(async (u: string) => {
    if (isHandle(u)) {
      const doi = decodeURIComponent(u.split('/api/handles/')[1].split('?')[0]);
      return registered.has(doi) ? { status: 200, data: { responseCode: 1, handle: doi } } : { status: 404, data: { responseCode: 100, handle: doi } };
    }
    throw notFound();
  });
});

const checks = (doi: string): Array<[string, () => Promise<unknown>]> => [
  ['retraction', () => lib.checkRetractionDetailed(doi)],
  ['expression of concern', () => lib.checkReferenceForEOCDetailed({ id: 'r', doi })],
  ['open access', () => lib.checkReferenceForOpenAccessDetailed({ id: 'r', doi })],
  ['replies', () => lib.checkReferenceForRepliesDetailed({ id: 'r', doi })],
  ['preprint', () => lib.checkReferenceForPreprintDetailed({ id: 'r', doi })],
  ['preprint (doi.org link)', () => lib.checkReferenceForPreprintDetailed({ id: 'r', url: `https://doi.org/${doi}` })],
  ['OpenAlex by DOI', () => lib.resolveOpenAlexByDOI(doi)],
  ['citation count', () => lib.getCitationCountDetailed(doi)],
  ['citing works', () => lib.getCitingWorksDetailed(doi)],
  ['abstract', () => lib.fetchAbstract(doi, { sources: ['crossref'] })],
  ['citing paper date', () => lib.resolveCitingPublicationDate(doi)],
];

describe('a page ending doi.org does not know is dropped before every DOI-keyed lookup', () => {
  for (const tail of ['/full', '/pdf', '/abstract', '#sec1', '/fulltext', '.pdf']) {
    it.each(checks(BARE + tail))(`%s asks for the DOI without ${tail}`, async (_n, run) => {
      await run();
      expect(asked(BARE)).toBe(true);
      expect(sourceCalls().some((u: string) => decodeURIComponent(u).includes(BARE + tail))).toBe(false);
    });
  }
  it.each(checks('10.58079/pdf'))('control: %s keeps a registered DOI that ends in /pdf', async (_n, run) => {
    await run();
    expect(asked('10.58079/pdf')).toBe(true);
  });
  it('control: a DOI with no page ending costs no doi.org request', async () => {
    await lib.checkReferenceForOpenAccessDetailed({ id: 'r', doi: BARE });
    expect(axiosGetMock.mock.calls.some(([u]: [string]) => isHandle(u))).toBe(false);
  });
  it('when doi.org gives no answer the result is "could not check", not a lookup of the DOI as written', async () => {
    // 0.6.0 review round 1: asking for the page-ending spelling turned a source's "no record" into a clean answer.
    axiosGetMock.mockImplementation(async () => { throw notFound(); });
    const r = await lib.checkReferenceForOpenAccessDetailed({ id: 'r', doi: `${BARE}/full` });
    expect(r.complete).toBe(false);
    expect(r.unavailable?.reason).toBe('network');
    expect(sourceCalls().some((u: string) => decodeURIComponent(u).includes(`${BARE}/full`))).toBe(false);
  });
  it('control: when neither form is registered the DOI is asked for as written', async () => {
    registered = new Set();
    await lib.checkReferenceForOpenAccessDetailed({ id: 'r', doi: `${BARE}/full` });
    expect(sourceCalls().some((u: string) => decodeURIComponent(u).includes(`${BARE}/full`))).toBe(true);
  });
});
