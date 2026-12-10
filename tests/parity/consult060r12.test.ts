/**
 * 0.6.0 review round 12 (2026-12-10, Sonnet and Sol). Class: "a written doi.org link is read
 * the same way wherever it sits and however the URL parser spells its host". Each defect was
 * watched failing on 5c747f5 (the round-11 fixes) before its fix.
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

describe('preprint text: a rejected doi.org link glued to text before it is cut too (Sonnet 1, Sol 1)', () => {
  it.each(['Available:', 'see,', 'x=', '[1]'])('%s before the link', async (glue) => {
    route({}, []);
    const link = `https://doi.org:8443/${DOI}?from=arxiv.org`;
    const r = await lib.checkReferenceForPreprintDetailed({ url: link, raw_text: `${glue}${link}` });
    expect(r.issues).toEqual([]);
    expect(r.complete).toBe(false);
  });
  it('a glued arXiv link is still read (control)', async () => {
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: 'Available:https://arxiv.org/abs/1706.03762' });
    expect(r.issues[0]?.metadata?.preprintServer).toBe('arXiv');
  });
});

describe('a tab inside the scheme is dropped, as the parser drops it (Sol 2)', () => {
  it('url reads the DOI', () => {
    expect(lib.referenceDoi({ url: `ht${TAB}tps://doi.org/${DOI}` })).toBe(DOI);
  });
});

describe('a refused port: the host is read by the URL parser, every spelling of doi.org (Sol 3)', () => {
  it.each([`https://doi%E3%80%82org:65536/${DOI}`, `https://%EF%BD%84oi.org:65536/${DOI}`, `https://doi.org:80:80/${DOI}`])('%s', async (v) => {
    route({}, []);
    expect(lib.parseDoi(v)).toMatchObject({ link: true, elsewhere: true, doi: '' });
    const r = await lib.checkReferenceForOpenAccessDetailed({ url: v });
    expect(r.complete).toBe(false);
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
  it('the same encoded host on a good port reads the DOI (control)', () => {
    expect(lib.parseDoi(`https://doi%E3%80%82org/${DOI}`).doi).toBe(DOI);
  });
});
