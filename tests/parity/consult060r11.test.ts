/**
 * 0.6.0 review round 11 (2026-12-10, Sonnet and Sol). Class: "a written doi.org link the URL
 * parser refuses, or that text splits, is still read by the shared reader". Each defect was watched
 * failing on 82fe205 (the round-10 fixes) before its fix. Resolver behaviour measured 2026-12-10 with curl.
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





const DOI = '10.48550/arXiv.1706.03762';
const TAB = String.fromCharCode(9);

describe('a doi.org link the URL parser refuses is a link that reaches nothing (Sonnet 1, Sol 1)', () => {
  it.each([`https://doi.org:65536/${DOI}`, `https://doi.org:99999/${DOI}`, `doi.org:70000/${DOI}`])('%s', async (v) => {
    route({}, []);
    expect(lib.parseDoi(v)).toMatchObject({ link: true, elsewhere: true, doi: '' });
    expect(lib.referenceDoiRejected({ url: v })).toBe(true);
    expect(lib.referenceDoiRejected({ doi: v })).toBe(true);
    const r = await lib.checkReferenceForOpenAccessDetailed({ url: v });
    expect(r.complete).toBe(false);
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
  it('another refused host is no link (control)', () => {
    expect(lib.parseDoi(`https://example.org:99999/${DOI}`).link).toBe(false);
  });
});

describe('a tab in the host is dropped, as the parser drops it (Sol 2)', () => {
  it('url reads the DOI', () => {
    expect(lib.referenceDoi({ url: `https://d${TAB}oi.org/${DOI}` })).toBe(DOI);
  });
  it('a tab inside the DOI stays: whitespace in a DOI is reported, never joined (pinned control)', () => {
    expect(lib.parseDoi(`https://doi.org/10.48550/arXiv.1706.${TAB}03762`).shape).toBe('malformed');
  });
});

describe('preprint text: every doi.org link is judged by the shared reader (Sol 3, Sonnet 2)', () => {
  it.each([
    `https://%64oi.org:8443/${DOI}?from=arxiv.org`,
    `http://x@doi.org:443/${DOI}?from=arxiv.org`,
  ])('%s gives no arXiv finding', async (link) => {
    route({}, []);
    const r = await lib.checkReferenceForPreprintDetailed({ url: link, raw_text: `Example ${link}` });
    expect(r.issues).toEqual([]);
    expect(r.complete).toBe(false);
  });
  it('a bracketed rejected link and a separate arXiv link are each read (control)', async () => {
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: 'Example (https://doi.org/help;<https://arxiv.org/abs/1706.03762>' });
    expect(r.issues[0]?.metadata?.preprintServer).toBe('arXiv');
  });
});
