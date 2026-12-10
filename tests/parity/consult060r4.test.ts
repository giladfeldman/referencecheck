/**
 * 0.6.0 review round 4 (2026-12-10, Sol). Class: "a DOI is read by a rule of its own, or
 * a source's DOI is used as written". One block per member the round found; each was watched
 * failing on 42c2ae0 (the round-3 fixes) before its fix.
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


const LONE = String.fromCharCode(0xd800);
const record = { DOI: '10.1000/paper', 'container-title': ['Other Journal'], ISSN: ['1932-6203'], publisher: 'Other Publisher' };

describe('journal screening: a malformed DOI does not trust an unrelated record (Sol 1)', () => {
  it('a DOI holding a lone surrogate: the record of another DOI is ignored', async () => {
    const m = await lib.extractJournalMetadata({ raw_text: '', doi: `10.1000/other${LONE}`, doi_crossref_data: record }, false);
    expect(m).toEqual({});
  });
  it('no DOI written: the record is used (control)', async () => {
    const m = await lib.extractJournalMetadata({ raw_text: '', doi_crossref_data: record }, false);
    expect(m.journal).toBe('Other Journal');
  });
});

describe('journal screening says when doi.org could not place the attached record (Sol 2)', () => {
  it('doi.org gave no answer: the record is not used, and the lookup is listed as unavailable', async () => {
    route({ '10.1000/paper/full': 'down' });
    const m = await lib.extractJournalMetadata({ raw_text: '', doi: '10.1000/paper/full', doi_crossref_data: record }, false);
    expect(m.journal).toBeUndefined();
    expect(m.lookupsUnavailable?.length).toBe(1);
  });
  it('the written DOI is registered: ignored with nothing unavailable (control)', async () => {
    route({ '10.1000/paper/full': 'yes' });
    const m = await lib.extractJournalMetadata({ raw_text: '', doi: '10.1000/paper/full', doi_crossref_data: record }, false);
    expect(m.lookupsUnavailable).toBeUndefined();
  });
});

describe('preprint: a declared published-version DOI that is no DOI is unreadable (Sol 3)', () => {
  it('finding kept, not complete, malformed_response', async () => {
    route({}, [['api.crossref.org', () => ok({ message: { DOI: '10.1000/preprint', type: 'posted-content', relation: { 'is-preprint-of': [{ 'id-type': 'doi', id: `10.1000/b${LONE}` }] } } })]]);
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', doi: '10.1000/preprint' });
    expect(r.issues.map((i: any) => i.code)).toEqual(['IS_PREPRINT']);
    expect(r.complete).toBe(false);
    expect(r.unavailable?.reason).toBe('malformed_response');
  });
  it('a readable published-version DOI: complete (control)', async () => {
    route({}, [['api.crossref.org', () => ok({ message: { DOI: '10.1000/preprint', type: 'posted-content', relation: { 'is-preprint-of': [{ 'id-type': 'doi', id: '10.1000/b' }] } } })]]);
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', doi: '10.1000/preprint' });
    expect(r.complete).toBe(true);
  });
});

describe('a doi: label does not hide a link that leads elsewhere (Sol 4)', () => {
  it('referenceForLookup leaves it unchanged and asks nothing', async () => {
    route({ '10.1000/a/../paper/full': 'no', '10.1000/a/../paper': 'yes' });
    const v = 'doi: https://doi.org/10.1000/a/%2e%2e/paper/full';
    const r = await lib.referenceForLookup({ doi: v });
    expect(r.reference.doi).toBe(v);
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
  it('referenceDoi reads no DOI from it; a labelled plain link is read (control)', () => {
    expect(lib.referenceDoi({ doi: 'doi: https://doi.org/10.1000/a/%2e%2e/paper' })).toBe('');
    expect(lib.referenceDoi({ doi: 'doi: https://doi.org/10.1000/paper' })).toBe('10.1000/paper');
  });
});

describe('deduplication and relation ids apply the link rule too (Sol 5)', () => {
  it('a raw-backslash link gives no DOI relation in deduplication', () => {
    expect(lib.doiRelation({ doi: 'https://doi.org/10.1000/a%5Cb' }, { doi: 'https://doi.org/10.1000/a\\b' })).toBeNull();
  });
  it('an id-type doi entry holding a raw-backslash link gives no relation DOI', async () => {
    expect((await import('../../src/util/unavailable.js')).relationDoi([{ 'id-type': 'doi', id: 'https://doi.org/10.1000/a\\b' }])).toBeUndefined();
  });
  it('two encoded spellings are the same DOI (control)', () => {
    expect(lib.doiRelation({ doi: 'https://doi.org/10.1000/a%5Cb' }, { doi: '10.1000/a\\b' })).toBe('same');
  });
});

describe('a shortDOI redirect holding a lone surrogate is not an expansion (Sol 6)', () => {
  it('readExpansionTarget rejects it before the URL parser replaces it', () => {
    expect(lib.readExpansionTarget(`https://doi.org/10.1000/b${LONE}`)).toEqual({ reason: 'unexpanded-target' });
  });
  it('a whole emoji is kept (control)', () => {
    expect(lib.readExpansionTarget(`https://doi.org/10.1000/b${String.fromCodePoint(0x1f600)}`)).toEqual({ doi: `10.1000/b${String.fromCodePoint(0x1f600)}` });
  });
});
