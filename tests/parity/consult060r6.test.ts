/**
 * 0.6.0 review round 6 (2026-12-10, Sonnet and Sol). Class: "a DOI that was written but gives
 * none reads as no DOI, checked clean". The first block runs every public DOI-taking check on
 * each rejected spelling (Sonnet's property test); the rest pin the single members. Each was
 * watched failing on 3d1aa0c (the round-5 fixes) before its fix.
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




const REJECTED = [
  'https://doi.org/10.1000/a/../paper',
  'https://doi.org/10.1000/a/%2e%2e/paper',
  'https://doi.org/10.1000/a\\paper',
  'doi: https://doi.org/10.1000/a/../paper',
  'dx.doi.org/10.1000/a/../paper',
  'https://doi.org./10.1000/a/../paper',
  'https://doi.org/help',
];
const record = { DOI: '10.1000/other', 'container-title': ['Unrelated Journal'], ISSN: ['1932-6203'], publisher: 'Unrelated Publisher' };

describe.each(REJECTED)('a DOI written as %s: never checked clean, nothing asked', (v) => {
  beforeEach(() => route({}, [['', () => ok({ message: {} })]]));
  // A doi.org web page in `url` is a plain address, no DOI written (round 7): see consult060r7.
  it.each(v === 'https://doi.org/help' ? ['doi'] : ['doi', 'url'])('per-reference checks, written in %s', async (field) => {
    const ref = { raw_text: 'Example reference', [field]: v };
    const results = [
      await lib.checkReferenceForOpenAccessDetailed(ref),
      await lib.checkReferenceForRepliesDetailed(ref),
      await lib.checkReferenceForEOCDetailed(ref),
      await lib.checkReferenceForPreprintDetailed(ref),
    ];
    expect(results.map((r: any) => r.complete)).toEqual([false, false, false, false]);
    expect(results.map((r: any) => r.issues.length)).toEqual([0, 0, 0, 0]);
    expect(await lib.extractJournalMetadata({ ...ref, doi_crossref_data: record }, false)).toEqual({});
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
  it('direct lookups', async () => {
    expect((await lib.getCitationCountDetailed(v)).complete).toBe(false);
    expect((await lib.getCitingWorksDetailed(v)).complete).toBe(false);
    expect((await lib.resolveOpenAlexByDOI(v)).unavailable).toBe(true);
    expect((await lib.validateDOI(v)).valid).toBe(false);
    expect((await lib.checkRetraction(v, { sources: ['crossref'] })).checked).toBe(false);
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
});

describe('a DOI that is read is still checked (controls)', () => {
  it('a plain doi.org link in doi and in url', () => {
    expect(lib.referenceDoiRejected({ doi: 'https://doi.org/10.1000/paper' })).toBe(false);
    expect(lib.referenceDoi({ url: 'https://doi.org/10.1000/paper' })).toBe('10.1000/paper');
    expect(lib.referenceDoiRejected({ raw_text: '' })).toBe(false);
  });
  it('no DOI written: complete, as before', async () => {
    expect((await lib.checkReferenceForOpenAccessDetailed({ raw_text: 'x' })).complete).toBe(true);
    expect((await lib.checkReferenceForRepliesDetailed({ raw_text: 'x' })).complete).toBe(true);
    expect((await lib.checkReferenceForEOCDetailed({ raw_text: 'x' })).complete).toBe(true);
  });
  it('a rejected doi beside a readable suggested_doi is not rejected', () => {
    expect(lib.referenceDoiRejected({ doi: REJECTED[0], suggested_doi: '10.1000/ok' })).toBe(false);
  });
});

describe('retraction notice DOI that reads as none gives no notice link (Sol 2)', () => {
  const crossref = (noticeDoi: string) => route({}, [['api.crossref.org/works/', () => ok({ message: { DOI: '10.1000/paper', type: 'journal-article',
    'updated-by': [{ type: 'retraction', source: 'publisher', DOI: noticeDoi, updated: { 'date-parts': [[2021, 3, 1]] } }] } })]]);
  it('no bare-resolver link', async () => {
    crossref('https://doi.org/10.1000/a/../paper');
    const r = await lib.checkRetraction('10.1000/paper', { sources: ['crossref'], checkReplacement: false });
    expect(r.isRetracted).toBe(true);
    expect(r.retractionNoticeUrl).toBeUndefined();
  });
  it('a readable notice DOI is linked (control)', async () => {
    crossref('10.1000/notice');
    const r = await lib.checkRetraction('10.1000/paper', { sources: ['crossref'], checkReplacement: false });
    expect(r.retractionNoticeUrl).toBe('https://doi.org/10.1000/notice');
  });
});

describe('OpenCitations: a citing link that gives no DOI names no citing work (Sol 4)', () => {
  const rows = (citing: string) => route({}, [['opencitations', () => ok([{ oci: '1-2', citing, cited: '10.1000/paper', creation: '2020-01-01' }])]]);
  it('the row is not kept, and the list is incomplete', async () => {
    rows('https://doi.org/10.1000/a/../paper');
    const w = await lib.getCitingWorksDetailed('10.1000/paper');
    expect(w.works).toEqual([]);
    expect(w.complete).toBe(false);
  });
  it('a readable citing DOI is kept (control)', async () => {
    rows('10.1000/citing');
    const w = await lib.getCitingWorksDetailed('10.1000/paper');
    expect(w.works.map((x: any) => x.citing)).toEqual(['10.1000/citing']);
    expect(w.complete).toBe(true);
  });
});

describe('preprint relations: a link that gives no DOI is unreadable in any entry (Sol 6, Sol 7)', () => {
  const crossref = (relation: any) => route({}, [['api.crossref.org', () => ok({ message: { DOI: '10.1000/paper', type: 'journal-article', relation } })]]);
  it('a uri entry is not reused as a web address', async () => {
    crossref({ 'has-preprint': [{ 'id-type': 'uri', id: 'https://doi.org/10/a/../gt3vmw' }] });
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', doi: '10.1000/paper' });
    expect(r.issues.map((i: any) => i.code)).toEqual(['HAS_PREPRINT_VERSION']);
    expect(r.issues[0].suggestion).not.toContain('gt3vmw');
    expect(r.complete).toBe(false);
  });
  it('the no-finding branch keeps an unreadable is-preprint-of entry', async () => {
    crossref({ 'is-preprint-of': [{ 'id-type': 'doi', id: 'https://doi.org/10.1000/a/../paper' }] });
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', doi: '10.1000/paper' });
    expect(r.issues).toEqual([]);
    expect(r.complete).toBe(false);
  });
  it('no relation: complete (control)', async () => {
    crossref({});
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', doi: '10.1000/paper' });
    expect(r.complete).toBe(true);
  });
});

describe('preprint: no server read from a discarded link path (Sol 8)', () => {
  it('arxiv.org inside a link that leads elsewhere is no arXiv finding', async () => {
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: 'Example reference', url: 'https://doi.org/10.1000/arxiv.org/../paper' });
    expect(r.issues).toEqual([]);
  });
  it('an arXiv link is read (control)', async () => {
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: 'Example reference', url: 'https://arxiv.org/abs/2101.00001' });
    expect(r.issues[0]?.metadata?.preprintServer).toBe('arXiv');
  });
});

describe('validateDOI with a non-string input does not throw a TypeError (Sonnet 2)', () => {
  it('reports invalid', async () => {
    route({}, []);
    const r = await lib.validateDOI(undefined as any);
    expect(r.valid).toBe(false);
    expect(String(r.error)).not.toMatch(/TypeError|trim/u);
  });
});
