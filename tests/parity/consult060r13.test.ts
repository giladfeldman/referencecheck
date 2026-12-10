/**
 * 0.6.0 review round 13 (2026-12-10, Sonnet and Sol). Class: "the citation-text filter cuts a
 * rejected doi.org link, and only that link". Each defect was watched failing on ee09bb7 (the
 * round-12 fixes) before its fix.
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

describe('preprint text: a separate link after a rejected one is kept (Sol 1, round-12 regression)', () => {
  // '"' already ends a word, so that case is a control. A ',' ';' or ']' with no matching opener is
  // part of the link, as the URL parser reads it (round 14, pinned table T2 in docs/relation-links.md).
  it.each([')', '"'])('%s between them', async (sep) => {
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: `(Available:https://doi.org/help${sep}https://arxiv.org/abs/1706.03762` });
    expect(r.issues[0]?.metadata?.preprintServer).toBe('arXiv');
  });
  it('a link inside the rejected link\'s own query is cut with it (control)', async () => {
    route({}, []);
    const link = `https://doi.org:8443/${DOI}?from=https://arxiv.org/abs/1706.03762`;
    const r = await lib.checkReferenceForPreprintDetailed({ url: link, raw_text: link });
    expect(r.issues).toEqual([]);
    expect(r.complete).toBe(false);
  });
});

describe('preprint text: a link glued after ".", "-" or "%" is cut (Sonnet 1, refuted on ee09bb7: the host start already cut it; pinned as a control)', () => {
  it.each(['2020.', 'x-', '50%'])('%s before the link', async (glue) => {
    route({}, []);
    const link = `https://doi.org:8443/${DOI}?from=arxiv.org`;
    const r = await lib.checkReferenceForPreprintDetailed({ url: link, raw_text: `${glue}${link}` });
    expect(r.issues).toEqual([]);
    expect(r.complete).toBe(false);
  });
});
