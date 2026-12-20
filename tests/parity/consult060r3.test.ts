/**
 * 0.6.0 review round 3 (2026-12-10, Sonnet + Sol). Class: "a DOI is read by a rule of its own, or
 * a source's DOI is used as written". One block per member the round found; each was watched
 * failing on cef3f47 (the round-2 fixes) before its fix.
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

const crossrefCalls = () => axiosGetMock.mock.calls.filter((c: any[]) => String(c[0]).includes('api.crossref.org')).length;

describe('retraction: OpenRetractions is not asked about a DOI doi.org could not resolve (Sonnet D1)', () => {
  it('a page-ending DOI doi.org gave no answer about: OpenRetractions unavailable, not checked', async () => {
    route({ '10.3389/fpsyg.2017.01234/full': 'down' }, [['openretractions', () => ok({ retracted: false })]]);
    const r = await lib.checkRetractionDetailed('10.3389/fpsyg.2017.01234/full', { sources: ['openretractions'] });
    expect(r.complete).toBe(false);
    expect(r.sourcesUnavailable.map((s: any) => [s.source, s.reason])).toEqual([['openretractions', 'network']]);
    // Since 0.12.0 (d-74617e, Sol round 4) it IS asked about the exact spelling, and only a
    // "retracted" naming it is kept; its "not retracted" is dropped, as asserted above.
    expect(r.retraction.sourcesChecked).toEqual([]);
  });
  it('the DOI doi.org knows as written: OpenRetractions is asked (control)', async () => {
    route({ '10.3389/fpsyg.2017.01234/full': 'yes' }, [['openretractions', () => ok({ retracted: false })]]);
    await lib.checkRetractionDetailed('10.3389/fpsyg.2017.01234/full', { sources: ['openretractions'] });
    expect(axiosGetMock.mock.calls.some((c: any[]) => String(c[0]).includes('openretractions'))).toBe(true);
  });
});

describe('OpenCitations reads a field one way (Sonnet D2)', () => {
  it('an untagged ";" list is not reported whole as the citing DOI', async () => {
    route({}, [['opencitations', () => ok([{ oci: '1', citing: '10.1000/a;10.1000/b', cited: 'doi:10.1000/target', creation: '2020' }])]]);
    const r = await lib.getCitingWorksDetailed('10.1000/target');
    expect(r.works.map((w: any) => w.citing)).toEqual(['10.1000/a']);
  });
  it('a SICI DOI holding ";" is still one DOI (control)', async () => {
    const sici = '10.1002/(SICI)1099-1379(199901)20:1<1::AID-JOB1>3.0.CO;2-O';
    route({}, [['opencitations', () => ok([{ oci: '1', citing: sici, cited: 'doi:10.1000/target', creation: '2020' }])]]);
    const r = await lib.getCitingWorksDetailed('10.1000/target');
    expect(r.works.map((w: any) => w.citing)).toEqual([sici]);
  });
});

describe('journal screening: a record of the shorter DOI counts only when the lookup uses it (Sol 1)', () => {
  const record = { DOI: '10.1000/paper', 'container-title': ['Other Journal'], ISSN: ['1932-6203'], publisher: 'Other Publisher' };
  it('the written DOI is registered: the shorter DOI\'s record is another work\'s', async () => {
    route({ '10.1000/paper/full': 'yes', '10.1000/paper': 'yes' });
    const m = await lib.extractJournalMetadata({ raw_text: '', doi: '10.1000/paper/full', doi_crossref_data: record }, false);
    expect(m).toEqual({});
  });
  it('doi.org gave no answer: the record is not used', async () => {
    route({ '10.1000/paper/full': 'down' });
    const m = await lib.extractJournalMetadata({ raw_text: '', doi: '10.1000/paper/full', doi_crossref_data: record }, false);
    expect(m.journal).toBeUndefined();
  });
  it('the written DOI is not registered and the shorter one is: the record is used (control)', async () => {
    route({ '10.1000/paper/full': 'no', '10.1000/paper': 'yes' });
    const m = await lib.extractJournalMetadata({ raw_text: '', doi: '10.1000/paper/full', doi_crossref_data: record }, false);
    expect(m.journal).toBe('Other Journal');
  });
});

describe('a DOI holding a lone surrogate is no DOI (Sol 2)', () => {
  it('a preprint whose published-version relation id is broken keeps its finding', async () => {
    const broken = '10.1000/b' + String.fromCharCode(0xd800);
    route({}, [['api.crossref.org', () => ok({ message: { DOI: '10.1000/preprint', type: 'posted-content', relation: { 'is-preprint-of': [{ 'id-type': 'doi', id: broken }] } } })]]);
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', doi: '10.1000/preprint' });
    expect(r.issues.map((i: any) => i.code)).toEqual(['IS_PREPRINT']);
    expect(r.unavailable?.detail ?? '').not.toMatch(/URI malformed/u);
  });
  it('DOI_SHAPE: a lone surrogate fails, a whole emoji passes (control)', async () => {
    const norm: any = await import('../../src/util/normalize.js');
    expect(norm.DOI_SHAPE.test('10.1000/b' + String.fromCharCode(0xd800))).toBe(false);
    expect(norm.DOI_SHAPE.test('10.1000/b' + String.fromCodePoint(0x1f600))).toBe(true);
  });
});

describe('preprint: each field keeps its own "could not check" reason (Sol 3)', () => {
  it('the url\'s DOI got no answer from doi.org: the reason is network, not the doi field\'s', async () => {
    route({ '10.1000/paper/full': 'down' }, [['api.crossref.org', () => ok({ message: { DOI: '10.1000/paper/full', type: 'journal-article' } })]]);
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', doi: '10/absent', url: 'https://doi.org/10.1000/paper/full' });
    expect(r.complete).toBe(false);
    expect(r.unavailable?.reason).toBe('network');
    expect(crossrefCalls()).toBe(0);
  });
  it('referenceForLookup names each field\'s reason', async () => {
    route({ '10.1000/paper/full': 'down' });
    const r = await lib.referenceForLookup({ doi: '10/absent', url: 'https://doi.org/10.1000/paper/full' });
    expect(r.unexpandedReasons.doi?.reason).toBe('not_indexed');
    expect(r.unexpandedReasons.url?.reason).toBe('network');
  });
});

describe('preprint: a suggested DOI doi.org could not resolve is not checked (Sol 4, Sonnet R3)', () => {
  it('Crossref is not asked and the result is not complete', async () => {
    route({ '10.1000/paper/full': 'down' }, [['api.crossref.org', () => ok({ message: { DOI: '10.1000/paper/full', type: 'journal-article' } })]]);
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', suggested_doi: '10.1000/paper/full' });
    expect(r.complete).toBe(false);
    expect(r.unavailable?.reason).toBe('network');
    expect(crossrefCalls()).toBe(0);
  });
  it('a suggested DOI doi.org knows: Crossref answers, complete (control)', async () => {
    route({ '10.1000/paper/full': 'yes' }, [['api.crossref.org', () => ok({ message: { DOI: '10.1000/paper/full', type: 'journal-article' } })]]);
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', suggested_doi: '10.1000/paper/full' });
    expect(r.complete).toBe(true);
  });
});

describe('referenceForLookup does not rewrite a link that leads elsewhere, in any field (Sol 5)', () => {
  it.each(['doi', 'suggested_doi'])('%s', async (field) => {
    route({ '10.1000/a/../help/full': 'no', '10.1000/a/../help': 'yes' });
    const link = 'https://doi.org/10.1000/a/%2e%2e/help/full';
    const r = await lib.referenceForLookup({ [field]: link });
    expect(r.reference[field]).toBe(link);
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
});

describe('an encoded backslash in a doi.org link stays in the DOI (Sol 6, measured)', () => {
  it('https://doi.org/10.1000/a%5Cb is read as 10.1000/a\\b in the doi field', () => {
    expect(lib.referenceDoi({ doi: 'https://doi.org/10.1000/a%5Cb' })).toBe('10.1000/a\\b');
  });
  it('a raw backslash still gives no DOI (control)', () => {
    expect(lib.referenceDoi({ doi: 'https://doi.org/10.1000/a\\b' })).toBe('');
  });
});

describe('a finished request removes only its own in-flight entry (Sol 8, Sonnet R1)', () => {
  it('a request from before clearShortDoiCache() does not make a third caller ask again', async () => {
    let releaseA: (v: any) => void = () => {};
    let releaseB: (v: any) => void = () => {};
    axiosHeadMock.mockImplementationOnce(() => new Promise((res) => { releaseA = res; }));
    const a = lib.expandShortDoi('10/race');
    lib.clearShortDoiCache();
    axiosHeadMock.mockImplementationOnce(() => new Promise((res) => { releaseB = res; }));
    const b = lib.expandShortDoi('10/race');
    releaseA({ status: 404, headers: {} });
    await a;
    const c = lib.expandShortDoi('10/race');
    releaseB({ status: 301, headers: { location: 'https://doi.org/10.1000/right' } });
    expect((await b).doi).toBe('10.1000/right');
    expect((await c).doi).toBe('10.1000/right');
    expect(axiosHeadMock).toHaveBeenCalledTimes(2);
  });
});

describe('a definite doi.org registration answer is renewed after a day (Sonnet R2)', () => {
  it('"not registered" is asked again after 24 h', async () => {
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    try {
      route({ '10.1000/paper/full': 'no', '10.1000/paper': 'yes' });
      expect((await lib.doiForLookup('10.1000/paper/full')).doi).toBe('10.1000/paper');
      route({ '10.1000/paper/full': 'yes', '10.1000/paper': 'yes' });
      clock.mockReturnValue(now + 60 * 60 * 1000);
      expect((await lib.doiForLookup('10.1000/paper/full')).doi).toBe('10.1000/paper');
      clock.mockReturnValue(now + 25 * 60 * 60 * 1000);
      expect((await lib.doiForLookup('10.1000/paper/full')).doi).toBe('10.1000/paper/full');
    } finally {
      clock.mockRestore();
    }
  });
});
