/**
 * 0.6.0 review round 9 (2026-12-10, Sonnet and Sol). Class: "every reader reads the resolver the
 * same way". Each defect was watched failing on 3d3f034 (the round-8 fixes) before its fix. Resolver behaviour measured 2026-12-10 with curl.
 */
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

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

describe('a doi.org link on a port that reaches no resolver gives no DOI (Sol 1, a round-8 regression)', () => {
  it.each([`http://doi.org:443/${DOI}`, `https://doi.org:80/${DOI}`, `https://doi.org:8443/${DOI}`])('%s in doi: not checked, nothing asked', async (doi) => {
    route({}, []);
    expect(lib.referenceDoi({ doi })).toBe('');
    expect(lib.referenceDoiRejected({ doi })).toBe(true);
    const r = await lib.checkReferenceForOpenAccessDetailed({ doi });
    expect(r.complete).toBe(false);
    expect(r.unavailable?.detail).toBe('no DOI read from the input');
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
  it('in url, written as a DOI: a DOI written that gives none', () => {
    expect(lib.referenceDoiRejected({ url: `http://doi.org:443/${DOI}` })).toBe(true);
  });
  it('no preprint server read from its path', async () => {
    route({}, []);
    const r = await lib.checkReferenceForPreprintDetailed({ url: 'http://doi.org:443/10.48550/arxiv.org/../../' });
    expect(r.issues).toEqual([]);
  });
});

describe('measured resolver spellings read the DOI (Sol 3, Sonnet 3)', () => {
  it.each([`https://%64oi.org/${DOI}`, `https://doi.org:/${DOI}`])('%s from doi and from url', (v) => {
    expect(lib.referenceDoi({ doi: v })).toBe(DOI);
    expect(lib.referenceDoi({ url: v })).toBe(DOI);
  });
  it('another encoded host is left as written (control)', () => {
    expect(lib.referenceDoi({ url: `https://%65xample.org/${DOI}` })).toBe('');
  });
});

describe('the slashless resolver with a query gives no DOI (Sol 2)', () => {
  it.each(['https://doi.org?utm_source=x', 'https://doi.org#top'])('%s in doi: not checked, nothing asked', async (doi) => {
    route({}, []);
    expect(lib.referenceDoiRejected({ doi })).toBe(true);
    expect((await lib.checkReferenceForOpenAccessDetailed({ doi })).complete).toBe(false);
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
});

describe('no doi.org pattern outside the shared reader (Sonnet: release gate)', () => {
  // Patterns that read something other than a written DOI, each with its reason.
  const allowed: Record<string, string> = {
    'http/crossref.ts': "the resolver's own redirect Location header",
    'retraction/retractionChecker.ts': 'free-text notes (an introducer before a DOI) and a notice URL this library builds itself',
  };
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
  it('every other source file uses RESOLVER_*_SRC', () => {
    const src = join(process.cwd(), 'src');
    const all = files(src);
    expect(all.length).toBeGreaterThan(20);
    const offenders = all
      .map((p) => p.slice(src.length + 1).split(String.fromCharCode(92)).join('/'))
      .filter((rel) => rel !== 'util/normalize.ts' && !allowed[rel])
      .filter((rel) => /doi\\.org/u.test(readFileSync(join(src, rel), 'utf8')));
    expect(offenders).toEqual([]);
  });
  it('the scan finds the shared reader itself (control)', () => {
    expect(/doi\\.org/u.test(readFileSync(join(process.cwd(), 'src/util/normalize.ts'), 'utf8'))).toBe(true);
  });
});
