/**
 * 0.6.0 review round 14 (2026-12-10, Sonnet and Sol). Class: "where a rejected doi.org link ends
 * in citation text" (pinned table in docs/relation-links.md). Each defect was watched failing on
 * ceb7c9d (the round-13 fixes) before its fix.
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

describe('preprint text: a rejected link runs on past a comma, semicolon or unmatched bracket (Sol 1, Sonnet remark)', () => {
  it.each([',', ';', ']'])('%s in its query', async (sep) => {
    route({}, []);
    const link = `https://doi.org:8443/${DOI}?from=x${sep}https://arxiv.org/abs/1706.03762`;
    const r = await lib.checkReferenceForPreprintDetailed({ url: link, raw_text: link });
    expect(r.issues).toEqual([]);
    expect(r.complete).toBe(false);
  });
  it('a SICI DOI\'s own brackets do not end a bracketed link (T4)', async () => {
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '(https://doi.org:8443/10.1002/(SICI)x?from=arxiv.org)' });
    expect(r.issues).toEqual([]);
  });
  it('the bracket closing one opened before the link ends it (T3, control)', async () => {
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '(https://doi.org:8443/10.1002/(SICI)x)https://arxiv.org/abs/1706.03762' });
    expect(r.issues[0]?.metadata?.preprintServer).toBe('arXiv');
  });
});

describe('abstract lookup asks for the doubled-slash DOI in its folded form (Sol 2, refuted)', () => {
  // Measured 2026-12-10: api.crossref.org/works/10.1037%2F%2F0882-7974.17.4.677 answers 301 to
  // /works/10.1037/0882-7974.17.4.677, the same record; both handles lead to the same article.
  it('asks once, for the folded DOI', async () => {
    const asked: string[] = [];
    const r = await lib.fetchAbstract('10.1037//0882-7974.17.4.677', {
      sources: ['crossref'],
      httpGet: async (url: string) => { asked.push(url); return { message: { DOI: '10.1037/0882-7974.17.4.677', abstract: 'x'.repeat(200) } }; },
    } as any);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('10.1037%2F0882-7974.17.4.677');
    expect(r.status).toBe('found');
  });
});
