/**
 * 0.6.0 review round 2 (2026-12-10, Sonnet + Sol). Class: "a DOI is read by a rule of its own, or
 * a source's DOI is used as written". One block per member the round found; each was watched
 * failing on e674661 (the round-1 fixes) before its fix.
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
const shortDoi: any = await import('../../src/doi/shortDoi.js');

// A 404 is Crossref's own miss, its live body (d-7f4447).
const httpError = (status: number, data: unknown = status === 404 ? 'Resource not found.' : {}) =>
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

describe('OpenCitations reads one DOI holding "=>" or ",letters:" as one DOI', () => {
  it('a citing DOI with a glued "=>" is reported whole', async () => {
    route({}, [['opencitations', () => ok([{ oci: '1', citing: 'doi:10.1000/a=>b', cited: 'doi:10.1000/target', creation: '2020' }])]]);
    const r = await lib.getCitingWorksDetailed('10.1000/target');
    expect(r.works.map((w: any) => w.citing)).toEqual(['10.1000/a=>b']);
  });
  it('a cited DOI with a glued "=>" matches the DOI asked about, and not its prefix', async () => {
    const row = [{ oci: '1', citing: 'doi:10.1000/source', cited: 'doi:10.1000/a=>b', creation: '2020' }];
    route({}, [['opencitations', () => ok(row)]]);
    const exact = await lib.getCitingWorksDetailed('10.1000/a=>b');
    expect(exact.complete).toBe(true);
    expect(exact.works).toHaveLength(1);
    const prefix = await lib.getCitingWorksDetailed('10.1000/a');
    expect(prefix.works).toHaveLength(0);
  });
  it('a DOI holding ",b:c" is one DOI (Sonnet)', async () => {
    route({}, [['opencitations', () => ok([{ oci: '1', citing: 'doi:10.1000/s', cited: 'doi:10.1234/a,b:c', creation: '2020' }])]]);
    const r = await lib.getCitingWorksDetailed('10.1234/a,b:c');
    expect(r.complete).toBe(true);
    expect(r.works).toHaveLength(1);
  });
  it('a spaced "=>" and a tagged list are still lists (control)', async () => {
    route({}, [['opencitations', () => ok([
      { oci: '1', citing: 'coci => 10.1000/x', cited: 'omid:br/1 doi:10.1000/target', creation: '2020' },
      { oci: '2', citing: 'omid:br/2,doi:10.1000/y', cited: 'doi:10.1000/target', creation: '2020' },
    ])]]);
    const r = await lib.getCitingWorksDetailed('10.1000/target');
    expect(r.works.map((w: any) => w.citing)).toEqual(['10.1000/x', '10.1000/y']);
  });
});

describe('the shortDOI cache keeps a good answer', () => {
  it('a failed forced refresh does not replace a fresh expansion', async () => {
    axiosHeadMock.mockResolvedValueOnce({ status: 301, headers: { location: 'https://doi.org/10.1000/right' } });
    expect((await lib.expandShortDoi('10/cache')).doi).toBe('10.1000/right');
    axiosHeadMock.mockResolvedValue({ status: 503, headers: {} });
    expect((await lib.expandShortDoi('10/cache', { noCache: true })).reason).toBe('network-error');
    expect((await lib.expandShortDoi('10/cache')).doi).toBe('10.1000/right');
  }, 20000);
  it('a request started before clearShortDoiCache() does not overwrite a newer answer', async () => {
    let release: (v: any) => void = () => {};
    axiosHeadMock.mockImplementationOnce(() => new Promise((res) => { release = res; }));
    const old = lib.expandShortDoi('10/race');
    lib.clearShortDoiCache();
    axiosHeadMock.mockResolvedValueOnce({ status: 301, headers: { location: 'https://doi.org/10.1000/new' } });
    expect((await lib.expandShortDoi('10/race')).doi).toBe('10.1000/new');
    release({ status: 404, headers: {} });
    await old;
    axiosHeadMock.mockResolvedValue({ status: 404, headers: {} });
    expect((await lib.expandShortDoi('10/race')).doi).toBe('10.1000/new');
  });
});

describe('a closer candidate doi.org gave no answer about is not skipped', () => {
  it('/full#s: no answer about /full, the shorter DOI registered -> could not check', async () => {
    route({ '10.1000/paper/full#s': 'no', '10.1000/paper/full': 'down', '10.1000/paper': 'yes' });
    const r = await shortDoi.doiForLookup('10.1000/paper/full#s');
    expect(r.unexpanded?.reason).toBe('network');
  });
  it('/full#s: /full not registered, the shorter DOI registered -> the shorter DOI (control)', async () => {
    route({ '10.1000/paper/full#s': 'no', '10.1000/paper/full': 'no', '10.1000/paper': 'yes' });
    expect((await shortDoi.doiForLookup('10.1000/paper/full#s')).doi).toBe('10.1000/paper');
  });
});

describe('doi.org registration answers: a doubled slash is its own handle', () => {
  it('10.1037//x/full keeps its own answer after 10.1037/x/full', async () => {
    route({ '10.1037/x.1/full': 'no', '10.1037/x.1': 'yes', '10.1037//x.1/full': 'yes' });
    expect((await shortDoi.doiForLookup('10.1037/x.1/full')).doi).toBe('10.1037/x.1');
    expect((await shortDoi.doiForLookup('10.1037//x.1/full')).doi).toBe('10.1037//x.1/full');
  });
});

describe('a doi.org link that leads elsewhere gives no DOI in any field', () => {
  const away = 'https://doi.org./10.5555.1/%2e%2e/help';
  it.each(['doi', 'suggested_doi', 'url'])('%s', (field) => {
    expect(lib.referenceDoi({ [field]: away })).toBe('');
  });
  it('a link to the DOI is read in the doi field (control)', () => {
    expect(lib.referenceDoi({ doi: 'https://doi.org./10.5555.1/abc' })).toBe('10.5555.1/abc');
  });
  it('a bare DOI with a dot segment is not a link and is read as written (control)', () => {
    expect(lib.referenceDoi({ doi: '10.5555.1/../help' })).toBe('10.5555.1/../help');
  });
});

describe('journal screening keeps a record of the DOI the lookup would use', () => {
  const record = { DOI: '10.3389/fpsyg.2017.01234', 'container-title': ['Fixture Journal'], ISSN: ['1932-6203'], publisher: 'Fixture Publisher' };
  it.each(['/full', '#sec2', '/full#sec2'])('the written DOI ends %s', async (tail) => {
    // doi.org: the DOI as written is not registered, the bare one is (round 3: the record of the
    // shorter DOI counts only when the lookup uses it).
    route({ [`10.3389/fpsyg.2017.01234${tail}`]: 'no', '10.3389/fpsyg.2017.01234': 'yes' });
    const m = await lib.extractJournalMetadata({ raw_text: '', doi: `10.3389/fpsyg.2017.01234${tail}`, doi_crossref_data: record }, false);
    expect(m.journal).toBe('Fixture Journal');
    expect(m.publisher).toBe('Fixture Publisher');
  });
  it('a record of another DOI is still ignored (control)', async () => {
    const m = await lib.extractJournalMetadata({ raw_text: '', doi: '10.3389/fpsyg.2017.09999/full', doi_crossref_data: record }, false);
    expect(m.journal).toBeUndefined();
  });
});

describe('the preprint check does not call an unresolved DOI checked', () => {
  it('an arXiv DOI with a page ending doi.org gave no answer about: finding kept, not complete', async () => {
    route({ '10.48550/arXiv.1706.03762/full': 'down' });
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', doi: '10.48550/arXiv.1706.03762/full' });
    expect(r.issues.map((i: any) => i.code)).toEqual(['IS_PREPRINT']);
    expect(r.complete).toBe(false);
    expect(r.unavailable?.reason).toBe('network');
  });
  it('the same DOI, doi.org registered the bare form: complete (control)', async () => {
    route({ '10.48550/arXiv.1706.03762/full': 'no', '10.48550/arXiv.1706.03762': 'yes' });
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', doi: '10.48550/arXiv.1706.03762/full' });
    expect(r.complete).toBe(true);
  });
  it('a non-preprint-prefix DOI doi.org gave no answer about: Crossref is not asked', async () => {
    route({ '10.1000/paper/full': 'down' }, [['api.crossref.org', () => ok({ message: { DOI: '10.1000/paper/full', type: 'posted-content' } })]]);
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', doi: '10.1000/paper/full' });
    expect(r.complete).toBe(false);
    expect(axiosGetMock.mock.calls.some((c: any[]) => String(c[0]).includes('api.crossref.org'))).toBe(false);
  });
});

describe('every doi.org link the library reports is encoded', () => {
  it('a published-version suggestion keeps a DOI holding "#"', async () => {
    route({}, [['api.crossref.org', () => ok({ message: { DOI: '10.1000/preprint', type: 'posted-content',
      relation: { 'is-preprint-of': [{ 'id-type': 'doi', id: '10.15475/dhz/kfn/1918/12/28#page-1' }] } } })]]);
    const r = await lib.checkReferenceForPreprintDetailed({ raw_text: '', doi: '10.1000/preprint' });
    expect(r.issues[0].suggestion).toContain('https://doi.org/10.15475/dhz/kfn/1918/12/28%23page-1');
  });
  it('doiResolverLink encodes each part and keeps the slashes', () => {
    expect(lib.doiResolverLink('10.1002/(SICI)1097-4571(199806)49:8<693::AID-ASI4>3.0.CO;2-O'))
      .toBe('https://doi.org/10.1002/(SICI)1097-4571(199806)49%3A8%3C693%3A%3AAID-ASI4%3E3.0.CO%3B2-O');
    expect(lib.doiResolverLink('10.1000/a?b')).toBe('https://doi.org/10.1000/a%3Fb');
    expect(lib.doiResolverLink('10.1000/a%3Fb')).toBe('https://doi.org/10.1000/a%253Fb');
  });
  it('no source file builds a doi.org link by hand', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.ts')) files.push(p);
      }
    };
    walk('src');
    expect(files.length).toBeGreaterThan(10);
    const raw = files.filter((p) => !p.endsWith('shortDoi.ts'))
      .filter((p) => /https:\/\/doi\.org\/\$\{(?!encodeURIComponent)/u.test(readFileSync(p, 'utf8')));
    expect(raw).toEqual([]);
  });
});
