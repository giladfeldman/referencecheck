/**
 * 0.6.0 review round 16 (2026-12-10, Sonnet and Sol). Class: "only brackets in the citation text
 * kept count toward where a rejected link ends" (pinned row T6). Watched failing on f33da20.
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





describe('a bracket inside a cut link does not end the next one (Sol 1, round-15 regression; T6)', () => {
  const text = '(https://doi.org/help?x=[)https://doi.org/help?x=]https://arxiv.org/abs/1706.03762';
  it('detailed check: no server', async () => {
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: text });
    expect(r.issues).toEqual([]);
  });
  it('public helper: no server', () => {
    expect(lib.detectKnownPreprintFromText(text)).toBeNull();
  });
  it('a bracket opened in kept text still ends the second link (T3, control)', async () => {
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '((https://doi.org/help)https://doi.org/help)https://arxiv.org/abs/1706.03762' });
    expect(r.issues[0]?.metadata?.preprintServer).toBe('arXiv');
  });
});
