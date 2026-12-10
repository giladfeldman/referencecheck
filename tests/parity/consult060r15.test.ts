/**
 * 0.6.0 review round 15 (2026-12-10, Sonnet and Sol). Class: "every reader of citation text
 * honours the pinned T1-T5 table". Each defect was watched failing on c17afd0 (the round-14 fixes)
 * before its fix.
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





describe('T3 holds for a second rejected link inside nested brackets (Sol 1)', () => {
  it('the arXiv link after both is kept', async () => {
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '((https://doi.org/help)https://doi.org/help)https://arxiv.org/abs/1706.03762' });
    expect(r.issues[0]?.metadata?.preprintServer).toBe('arXiv');
  });
});

describe('the public text helper cuts rejected links too (Sol 2)', () => {
  it.each([
    'https://doi.org:8443/10.1/x?from=x,https://arxiv.org/abs/1706.03762',
    'Available:https://doi.org/help/arxiv.org/abs/2101.00001',
  ])('%s reads no server', (text) => {
    expect(lib.detectKnownPreprintFromText(text)).toBeNull();
  });
  it('a plain arXiv link is read (control)', () => {
    expect(lib.detectKnownPreprintFromText('see https://arxiv.org/abs/1706.03762')).toBe('arXiv');
  });
});
