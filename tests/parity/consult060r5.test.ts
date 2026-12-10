/**
 * 0.6.0 review round 5 (2026-12-10, Sonnet and Sol). Class: "a doi.org link that leads
 * elsewhere is read as a DOI by a reader with a check of its own, or none". The check now lives
 * in the shared reader (cleanDoiInput / parseDoi). One block per member; each was watched
 * failing on bd4747f (the round-4 fixes) before its fix.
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



const ELSEWHERE = 'doi: https://doi.org/10.1000/a/../paper';
const record = { DOI: '10.1000/other', 'container-title': ['Other Journal'], ISSN: ['1932-6203'], publisher: 'Other Publisher' };

describe('the shared reader gives no DOI for a link that leads elsewhere', () => {
  it('cleanDoiInput and parseDoi', () => {
    expect(lib.cleanDoiInput(ELSEWHERE)).toBe('');
    expect(lib.cleanDoiInput('https://doi.org/10.1000/a/%2e%2e/paper')).toBe('');
    const p = lib.parseDoi(ELSEWHERE);
    expect(p.elsewhere).toBe(true);
    expect(p.shape).toBe('malformed');
  });
  it('a plain link is read (control)', () => {
    expect(lib.cleanDoiInput('doi: https://doi.org/10.1000/paper')).toBe('10.1000/paper');
    expect(lib.parseDoi('https://doi.org/10.1000/paper').elsewhere).toBe(false);
  });
});

describe('relation ids: a doi: label does not hide a link that leads elsewhere (Sonnet 1, Sol 5)', () => {
  it('an id-type doi entry holding a labelled link gives no relation DOI', async () => {
    const { relationDoi } = await import('../../src/util/unavailable.js');
    expect(relationDoi([{ 'id-type': 'doi', id: ELSEWHERE }])).toBeUndefined();
    expect(relationDoi([{ 'id-type': 'doi', id: 'doi.org/10.1/%2e%2e/help' }])).toBeUndefined();
  });
  it('a labelled plain link is read (control)', async () => {
    const { relationDoi } = await import('../../src/util/unavailable.js');
    expect(relationDoi([{ 'id-type': 'doi', id: 'doi: https://doi.org/10.1000/paper' }])).toBe('10.1000/paper');
  });
});

describe('journal screening: a rejected link is not an absent DOI (Sol 1)', () => {
  it('the attached record is not trusted', async () => {
    const m = await lib.extractJournalMetadata({ raw_text: '', doi: ELSEWHERE, doi_crossref_data: record }, false);
    expect(m).toEqual({});
  });
  it('no DOI written: the record is used (control)', async () => {
    const m = await lib.extractJournalMetadata({ raw_text: '', doi_crossref_data: record }, false);
    expect(m.journal).toBe('Other Journal');
  });
});

describe('a doi.org link to a page that is no DOI gives no candidate (Sol 2)', () => {
  it('a labelled help page in url', () => {
    expect(lib.referenceDoiCandidates({ url: 'doi: https://doi.org/help' })).toEqual([]);
    expect(lib.referenceDoiCandidates({ url: 'https://doi.org/help' })).toEqual([]);
  });
  it('a DOI link in url is read (control)', () => {
    expect(lib.referenceDoiCandidates({ url: 'https://doi.org/10.1000/x' })).toEqual([{ field: 'url', doi: '10.1000/x' }]);
  });
});

describe('preprint: relation ids in both directions (Sol 3, Sol 4, Sonnet 3)', () => {
  const crossref = (relation: any, type = 'posted-content') =>
    route({}, [['api.crossref.org', () => ok({ message: { DOI: '10.1000/preprint', type, relation } })]]);
  it('a shortDOI published-version link is not malformed', async () => {
    crossref({ 'is-preprint-of': [{ 'id-type': 'doi', id: 'https://doi.org/10/gt3vmw' }] });
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', doi: '10.1000/preprint' });
    expect(r.issues.map((i: any) => i.code)).toEqual(['IS_PREPRINT']);
    expect(r.complete).toBe(true);
  });
  it('a has-preprint entry declared doi that is no DOI: not complete', async () => {
    crossref({ 'has-preprint': [{ 'id-type': 'doi', id: 'not a DOI' }] }, 'journal-article');
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', doi: '10.1000/preprint' });
    expect(r.issues.map((i: any) => i.code)).toEqual(['HAS_PREPRINT_VERSION']);
    expect(r.complete).toBe(false);
    expect(r.unavailable?.reason).toBe('malformed_response');
  });
  it('a readable has-preprint DOI: complete (control)', async () => {
    crossref({ 'has-preprint': [{ 'id-type': 'doi', id: '10.1000/pre' }] }, 'journal-article');
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', doi: '10.1000/preprint' });
    expect(r.complete).toBe(true);
  });
});

describe('retraction: a replacement link that leads elsewhere is unreadable (Sol 6)', () => {
  const crossref = (id: string) => route({}, [['api.crossref.org/works/', () => ok({ message: { DOI: '10.1000/retracted', title: ['Original work'],
    'updated-by': [{ type: 'retraction', source: 'retraction-watch', DOI: '10.1000/retracted', updated: { 'date-parts': [[2021, 3, 1]] } }],
    relation: { 'is-replaced-by': [{ 'id-type': 'doi', id }] } } })]]);
  it('no replacement DOI, replacement unknown', async () => {
    crossref('https://doi.org/10.1000/a/../paper');
    const r = await lib.checkRetraction('10.1000/retracted', { sources: ['crossref'] });
    expect(r.isRetracted).toBe(true);
    expect(r.replacement?.replacementDOI).toBeUndefined();
    expect(r.replacement?.status).toBe('unknown');
  });
  it('a plain replacement link is read (control)', async () => {
    crossref('https://doi.org/10.1000/paper');
    const r = await lib.checkRetraction('10.1000/retracted', { sources: ['crossref'] });
    expect(r.replacement?.replacementDOI).toBe('10.1000/paper');
  });
});

describe('direct-input lookups ask nothing for a link that leads elsewhere (Sol 7)', () => {
  it('OpenCitations count and citing works', async () => {
    route({}, [['opencitations', () => ok([{ count: '17' }])]]);
    const c = await lib.getCitationCountDetailed('https://doi.org/10.1000/a/../paper');
    expect(c.count).toBeNull();
    expect(c.complete).toBe(false);
    const w = await lib.getCitingWorksDetailed('https://doi.org/10.1000/a/../paper');
    expect(w.complete).toBe(false);
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
  it('validateDOI and OpenAlex', async () => {
    route({}, []);
    expect((await lib.validateDOI('https://doi.org/10.1000/a/../paper')).valid).toBe(false);
    const o = await lib.resolveOpenAlexByDOI('https://doi.org/10.1000/a/../paper');
    expect(o.unavailable).toBe(true);
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
  it('a plain link is asked (control)', async () => {
    route({}, [['opencitations', () => ok([{ count: '17' }])]]);
    const c = await lib.getCitationCountDetailed('https://doi.org/10.1000/paper');
    expect(c.count).toBe(17);
  });
});
