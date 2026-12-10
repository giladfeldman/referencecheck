/**
 * 0.6.0 review round 10 (2026-12-10, Sonnet and Sol). Class: "every reader reads the resolver the
 * same way, whatever wraps it". The resolver is now read by the WHATWG URL parser after any `doi:`
 * label. Each defect was watched failing on d81de08 (the round-9 fixes) before its fix. Resolver behaviour measured 2026-12-10 with curl.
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
const BS = String.fromCharCode(92);

// Every resolver spelling crossed with every label form (Sonnet: the wrapper axis).
const spellings: Array<[string, string, boolean]> = [
  // [spelling, DOI read, leads elsewhere or nowhere]
  [`https://doi.org/${DOI}`, DOI, false],
  [`http://dx.doi.org/${DOI}`, DOI, false],
  [`doi.org/${DOI}`, DOI, false],
  [`https://doi.org:0443/${DOI}`, DOI, false],
  [`https://doi.org:/${DOI}`, DOI, false],
  [`https://%64oi.org/${DOI}`, DOI, false],
  [`https://DOI.ORG./${DOI}`, DOI, false],
  [`http://doi.org:443/${DOI}`, '', true],
  [`https://doi.org:8080/${DOI}`, '', true],
  [`https://doi.org${BS}${DOI}`, '', true],
  [`https://doi.org/10.1000/a/../${DOI}`, '', true],
  ['https://doi.org?utm_source=x', '', false],
  ['https://doi.org', '', false],
];
const labels = ['', 'doi: ', 'DOI:', 'doi : '];
describe.each(labels)('label %j', (label) => {
  it.each(spellings)('%s', (spelling, want, leads) => {
    const p = lib.parseDoi(label + spelling);
    expect(p.doi).toBe(want);
    expect(p.link).toBe(true);
    expect(p.elsewhere).toBe(!want);
    expect(lib.referenceDoi({ doi: label + spelling })).toBe(want);
    expect(lib.referenceDoiRejected({ doi: label + spelling })).toBe(!want);
    // The two link readers agree (Sonnet 3).
    expect(lib.resolverLinkLeadsElsewhere(label + spelling)).toBe(leads);
  });
});

describe('a labelled link on a port that reaches no resolver is not looked up (Sonnet 1, Sol 3)', () => {
  it.each([`doi: https://doi.org:8080/${DOI}`, `doi: http://doi.org:443/${DOI}`])('%s', async (doi) => {
    route({}, []);
    const r = await lib.checkReferenceForOpenAccessDetailed({ doi });
    expect(r.complete).toBe(false);
    expect(r.unavailable?.detail).toBe('no DOI read from the input');
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
});

describe('resolverLinkLeadsElsewhere agrees with parseDoi on a link that reaches nothing (Sonnet 3)', () => {
  it.each([`https://doi.org:8080/${DOI}`, `http://doi.org:443/${DOI}`])('%s', (v) => {
    expect(lib.parseDoi(v).elsewhere).toBe(true);
    expect(lib.resolverLinkLeadsElsewhere(v)).toBe(true);
  });
  it('a plain link does not lead elsewhere (control)', () => {
    expect(lib.resolverLinkLeadsElsewhere(`https://doi.org/${DOI}`)).toBe(false);
  });
});

describe('an escaped colon in the host is no resolver (Sol 1)', () => {
  it('url gives no DOI and nothing is asked', async () => {
    route({}, []);
    const ref = { url: `https://doi.org%3A443/${DOI}` };
    expect(lib.referenceDoi(ref)).toBe('');
    expect((await lib.checkReferenceForOpenAccessDetailed(ref)).complete).toBe(true);
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
});

describe('a raw backslash right after the host gives no DOI, in doi and in url (Sol 4)', () => {
  it.each(['doi', 'url'])('%s', async (field) => {
    route({}, []);
    const ref = { [field]: `https://doi.org${BS}${DOI}` };
    expect(lib.referenceDoiRejected(ref)).toBe(true);
    const r = await lib.checkReferenceForOpenAccessDetailed(ref);
    expect(r.complete).toBe(false);
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
});

describe('a Crossref uri relation reads every spelling the doi relation reads (Sol 2)', () => {
  it.each(['uri', 'doi'])('id-type %s with a percent-encoded resolver host', async (idType) => {
    route({}, [['api.crossref.org/works/', () => ok({ message: { DOI: '10.5555/review-example', type: 'posted-content', relation: { 'is-preprint-of': [{ 'id-type': idType, id: `https://%64oi.org/${DOI}` }] } } })]]);
    const r = await lib.checkReferenceForPreprintDetailed({ doi: '10.5555/review-example' });
    expect(r.issues[0]?.metadata?.publishedDOI).toBe(DOI);
  });
});

describe('preprint text: a doi.org link on another port gives no server (Sol, out of scope; same reader)', () => {
  it('no arXiv finding', async () => {
    route({}, []);
    const link = 'https://doi.org:8443/10.48550/arxiv.org/1706.03762';
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: `Example ${link}`, url: link });
    expect(r.issues).toEqual([]);
  });
});
