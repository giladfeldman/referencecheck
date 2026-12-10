/**
 * 0.6.0 review round 7 (2026-12-10, Sonnet and Sol). Class: "which written string is a DOI
 * that gives none, and which is no DOI at all". Each defect was watched failing on 79c9b32 (the
 * round-6 fixes) before its fix.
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
const shortDoi: any = await import('../../src/doi/shortDoi.js');

const httpError = (status: number, data: unknown = {}) =>
  Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status, data, headers: {} } });
const ok = (data: unknown) => ({ status: 200, data, headers: {} });
const handle = (state: 'yes' | 'no' | 'down') =>
  state === 'yes' ? { status: 200, data: { responseCode: 1 } } : state === 'no' ? { status: 404, data: { responseCode: 100 } } : { status: 503, data: {} };
function route(handles: Record<string, 'yes' | 'no' | 'down'>, table: Array<[string, (url: string) => any]> = []) {
  axiosGetMock.mockImplementation(async (url: string) => {
    const d = decodeURIComponent(url);
    const h = /doi\.org\/api\/handles\/(.+)\?type=URL$/u.exec(d);
    if (h) return handle(handles[h[1]] ?? 'no');
    for (const [part, fn] of table) if (d.includes(part)) return fn(url);
    throw httpError(404);
  });
}

beforeEach(() => {
  axiosGetMock.mockReset();
  axiosHeadMock.mockReset();
  axiosPostMock.mockReset();
  axiosPostMock.mockRejectedValue(new Error('no simple text query'));
  axiosHeadMock.mockResolvedValue({ status: 404, headers: {} });
  lib.clearShortDoiCache();
  lib.setLogger(null);
});
afterEach(() => lib.setLogger(undefined));





const record = { DOI: '10.1000/other', 'container-title': ['Unrelated Journal'], ISSN: ['1932-6203'], publisher: 'Unrelated Publisher' };

describe.each([
  'https://www.doi.org/doi-handbook/DOI_Handbook_Final.pdf',
  'https://doi.org/help',
  'https://doi.org/',
])('a doi.org web page in url (%s) is no DOI written (Sonnet 1)', (url) => {
  it('every per-reference check is complete, nothing asked', async () => {
    route({}, []);
    const ref = { raw_text: 'DOI Foundation. DOI Handbook.', url };
    expect(lib.referenceDoiRejected(ref)).toBe(false);
    expect((await lib.checkReferenceForOpenAccessDetailed(ref)).complete).toBe(true);
    expect((await lib.checkReferenceForRepliesDetailed(ref)).complete).toBe(true);
    expect((await lib.checkReferenceForEOCDetailed(ref)).complete).toBe(true);
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
});
describe('a link to a DOI that leads elsewhere in url is still rejected (control)', () => {
  it('rejected', () => {
    expect(lib.referenceDoiRejected({ url: 'https://doi.org/10.1000/a/../paper' })).toBe(true);
  });
});

describe('OpenCitations citing field read per identifier (Sol 1, Sol 2)', () => {
  const rows = (citing: string) => route({}, [['opencitations', () => ok([{ oci: '1-2', citing, cited: '10.1000/paper', creation: '2026' }])]]);
  it('a rejected url: identifier beside a readable DOI keeps the row', async () => {
    rows('https://doi.org/10.1000/citing url:https://example.org/a/../b');
    const w = await lib.getCitingWorksDetailed('10.1000/paper');
    expect(w.works.map((x: any) => x.citing)).toEqual(['10.1000/citing']);
    expect(w.complete).toBe(true);
  });
  it('a coci => prefix does not hide a link that gives no DOI', async () => {
    rows('coci => https://doi.org/10.1000/a/../paper');
    const w = await lib.getCitingWorksDetailed('10.1000/paper');
    expect(w.works).toEqual([]);
    expect(w.complete).toBe(false);
  });
  it('coci => a readable DOI is kept (control)', async () => {
    rows('coci => 10.1000/citing');
    const w = await lib.getCitingWorksDetailed('10.1000/paper');
    expect(w.works.map((x: any) => x.citing)).toEqual(['10.1000/citing']);
  });
});

describe('preprint: no server read from a rejected link repeated in raw_text (Sol 3)', () => {
  it('no arXiv finding, not complete', async () => {
    const link = 'https://doi.org/10.1000/arxiv.org/../paper';
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: `Example reference. ${link}`, url: link });
    expect(r.issues).toEqual([]);
    expect(r.complete).toBe(false);
  });
  it('an arXiv link in the text is read (control)', async () => {
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: 'Example reference. https://arxiv.org/abs/2101.00001' });
    expect(r.issues[0]?.metadata?.preprintServer).toBe('arXiv');
  });
});

describe('a doi.org link with an explicit default port is the resolver (Sol 4)', () => {
  it.each(['https://doi.org:443/10.1037/0022-3514.82.6.878', 'http://dx.doi.org:80/10.1037/0022-3514.82.6.878'])('%s', (url) => {
    expect(lib.referenceDoi({ url })).toBe('10.1037/0022-3514.82.6.878');
    expect(lib.cleanDoiInput(url)).toBe('10.1037/0022-3514.82.6.878');
  });
  it('another port is not (control)', () => {
    expect(lib.referenceDoi({ url: 'https://doi.org:8443/10.1037/x' })).toBe('');
  });
});

describe('retraction: a readable notice DOI beside one that reads as none is used (Sol 5)', () => {
  it('the readable sibling is the notice', async () => {
    route({}, [['api.crossref.org/works/', () => ok({ message: { DOI: '10.1000/paper', type: 'journal-article', 'updated-by': [
      { type: 'retraction', source: 'publisher', DOI: 'https://doi.org/10.1000/a/../notice', updated: { 'date-parts': [[2021, 3, 1]] } },
      { type: 'retraction', source: 'publisher', DOI: '10.1000/notice', updated: { 'date-parts': [[2021, 3, 2]] } },
    ] } })]]);
    const r = await lib.checkRetraction('10.1000/paper', { sources: ['crossref'], checkReplacement: false });
    expect(r.isRetracted).toBe(true);
    expect(r.retractionNoticeUrl).toBe('https://doi.org/10.1000/notice');
  });
});
