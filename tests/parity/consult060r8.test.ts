/**
 * 0.6.0 review round 8 (2026-12-10, Sonnet and Sol). Class: "every reader reads the resolver the
 * same way" (one shared pattern now). Each defect was watched failing on 7628719 (the round-7
 * fixes) before its fix. Resolver behaviour measured 2026-12-10 with curl.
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
const unavailable: any = await import('../../src/util/unavailable.js');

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





const DOI = '10.1037/0022-3514.82.6.878';

describe('every resolver spelling reads the same from doi and from url (Sonnet: one reader)', () => {
  // [spelling, DOI read] — measured: zero-padded default ports resolve; a port that does not
  // match the scheme gets no answer.
  const table: Array<[string, string]> = [
    [`https://doi.org/${DOI}`, DOI],
    [`https://doi.org:443/${DOI}`, DOI],
    [`https://doi.org:0443/${DOI}`, DOI],
    [`http://doi.org:080/${DOI}`, DOI],
    [`doi.org:443/${DOI}`, DOI],
    [`http://doi.org:443/${DOI}`, ''],
    [`https://doi.org:80/${DOI}`, ''],
    [`https://doi.org:8443/${DOI}`, ''],
  ];
  it.each(table)('%s', (spelling, want) => {
    expect(lib.referenceDoi({ url: spelling })).toBe(want);
    if (want) expect(lib.referenceDoi({ doi: spelling })).toBe(want);
    expect(lib.parseDoi(spelling).link).toBe(true);
    expect(lib.parseDoi(spelling).elsewhere).toBe(!want);
  });
});

describe('the bare resolver without its slash gives no DOI (Sol 3)', () => {
  it.each(['https://doi.org', 'http://dx.doi.org', 'doi: https://doi.org'])('%s in doi: not checked, nothing asked', async (doi) => {
    route({}, []);
    expect(lib.referenceDoiRejected({ doi })).toBe(true);
    expect((await lib.checkReferenceForOpenAccessDetailed({ doi })).complete).toBe(false);
    expect((await lib.checkReferenceForPreprintDetailed({ doi })).complete).toBe(false);
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
});

describe('a doi.org web page in url with a dot segment is no DOI written (Sol 4, Sonnet 3)', () => {
  it.each(['https://doi.org/./', 'https://doi.org/help/../x'])('%s', (url) => {
    expect(lib.referenceDoiRejected({ url })).toBe(false);
  });
  it('a link written as a DOI that leads elsewhere is still rejected (control)', () => {
    expect(lib.referenceDoiRejected({ url: 'https://doi.org/10.48550/arxiv.org/../../' })).toBe(true);
  });
});

describe('an empty fragment on a resolver link is the link\'s own (Sol 5)', () => {
  it('cut after an ordinary DOI', () => {
    expect(lib.cleanDoiInput('https://doi.org/10.48550/arXiv.1706.03762#')).toBe('10.48550/arXiv.1706.03762');
  });
  it('kept after a SICI check slot (control)', () => {
    expect(lib.cleanDoiInput('https://doi.org/10.1002/(SICI)1099-0720(199702)11:1<1::AID-ACP420>3.0.CO;2-#')).toMatch(/CO;2-#$/u);
  });
});

describe('preprint text: a doi.org link is read from its own start to its own end (Sol 1, Sonnet 1)', () => {
  it('a separate arXiv link after a rejected one is still read', async () => {
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: 'Example. https://doi.org/help;<https://arxiv.org/abs/1706.03762>' });
    expect(r.issues[0]?.metadata?.preprintServer).toBe('arXiv');
  });
  it.each(['(https://doi.org/10.48550/arxiv.org/../../).', '(https://doi.org/help/arxiv.org/x)'])('a bracketed rejected link %s gives no server', async (link) => {
    route({}, []);
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: `Example ${link}`, url: link.replace(/^\(|\)\.?$/gu, '') });
    expect(r.issues).toEqual([]);
  });
});

describe('OpenCitations: a tagged rejected identifier is read without its tag (Sol 6)', () => {
  it('url: tag on a link that gives no DOI drops the row', async () => {
    route({}, [['opencitations', () => ok([{ oci: '1-2', citing: 'coci => url:https://doi.org/10.48550/../', cited: DOI, creation: '2026' }])]]);
    const w = await lib.getCitingWorksDetailed(DOI);
    expect(w.works).toEqual([]);
    expect(w.complete).toBe(false);
  });
});

describe('preprint: a bare shortDOI in url is no DOI written (Sol 7)', () => {
  it('complete, nothing asked', async () => {
    route({}, []);
    const r = await lib.checkReferenceForPreprintDetailed({ url: '10/gt3vmw' });
    expect(r).toMatchObject({ issues: [], complete: true });
  });
  it('a shortDOI resolver link in url is still not expanded offline (control)', async () => {
    route({ '10/gt3vmw': 'down' }, []);
    const r = await lib.checkReferenceForPreprintDetailed({ url: 'https://doi.org/10/gt3vmw' });
    expect(r.complete).toBe(false);
  });
});
