/**
 * 0.6.0 review round 1 (2026-12-10, Sonnet + Sol). Class: "a DOI is read by a rule of its own, or
 * a source's DOI is used as written". One block per member the round found; each was watched
 * failing on 17d976a before its fix.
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
/** doi.org handle API answers: registered, not registered, or no answer. */
const handle = (state: 'yes' | 'no' | 'down') =>
  state === 'yes' ? { status: 200, data: { responseCode: 1 } } : state === 'no' ? { status: 404, data: { responseCode: 100 } } : { status: 503, data: {} };
/** Route by the decoded URL; the handle API is matched on the exact DOI asked about. */
function route(handles: Record<string, 'yes' | 'no' | 'down'>, table: Array<[string, (url: string) => any]> = []) {
  axiosGetMock.mockImplementation(async (url: string) => {
    const d = decodeURIComponent(url);
    const h = /doi\.org\/api\/handles\/(.+)\?type=URL$/u.exec(d);
    if (h) return handle(handles[h[1]] ?? 'no');
    for (const [part, fn] of table) if (d.includes(part)) return fn(url);
    throw httpError(404);
  });
}
const handleCalls = () => axiosGetMock.mock.calls.filter((c: any[]) => String(c[0]).includes('/api/handles/')).length;
const redirect = (from: string, location: string) =>
  axiosHeadMock.mockImplementation(async (url: string) => (decodeURIComponent(url).includes(from)
    ? { status: 301, headers: { location } } : { status: 404, headers: {} }));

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

describe('doi.org registration answers are keyed by the DOI identity (ASCII case only)', () => {
  it('10.1000/PÄ/full keeps its own answer after 10.1000/pä/full', async () => {
    route({ '10.1000/pä/full': 'no', '10.1000/pä': 'yes', '10.1000/PÄ/full': 'yes' });
    expect((await shortDoi.doiForLookup('10.1000/pä/full')).doi).toBe('10.1000/pä');
    expect((await shortDoi.doiForLookup('10.1000/PÄ/full')).doi).toBe('10.1000/PÄ/full');
  });
  it('ASCII case still shares one answer (control)', async () => {
    route({ '10.1000/ab/full': 'no', '10.1000/ab': 'yes' });
    expect((await shortDoi.doiForLookup('10.1000/ab/full')).doi).toBe('10.1000/ab');
    const before = handleCalls();
    expect((await shortDoi.doiForLookup('10.1000/AB/full')).doi).toBe('10.1000/AB');
    expect(handleCalls()).toBe(before);
  });
});

describe('a shortDOI expanding to a DOI with its own "#" keeps it', () => {
  const FULL = '10.15475/dhz/kfn/1918/12/28#page-1';
  it.each([
    ['encoded in the Location', 'https://doi.org/10.15475/dhz/kfn/1918/12/28%23page-1'],
    ['raw in the Location', 'https://doi.org/10.15475/dhz/kfn/1918/12/28#page-1'],
  ])('expandShortDoi, %s', async (_label, location) => {
    redirect('10/abcd', location);
    expect((await lib.expandShortDoi('10/abcd')).doi).toBe(FULL);
  });
  it('referenceForLookup puts it back in a link that still reads as that DOI', async () => {
    redirect('10/abce', 'https://doi.org/10.15475/dhz/kfn/1918/12/28%23page-1');
    route({ [FULL]: 'yes' });
    const { reference } = await shortDoi.referenceForLookup({ url: 'https://doi.org/10/abce' });
    expect(lib.cleanDoiInput(reference.url)).toBe(FULL);
  });
  it('a DOI with "%" and "?" survives the link too', async () => {
    redirect('10/abcf', 'https://doi.org/10.1000/a%253Fb%3Fc');
    route({ '10.1000/a%3Fb?c': 'yes' });
    const { reference } = await shortDoi.referenceForLookup({ url: 'https://doi.org/10/abcf' });
    expect(lib.cleanDoiInput(reference.url)).toBe('10.1000/a%3Fb?c');
  });
});

describe('a page ending before a fragment is dropped too', () => {
  it('10.3389/x.01234/full#sec2 is looked up as 10.3389/x.01234', async () => {
    route({ '10.3389/x.01234/full#sec2': 'no', '10.3389/x.01234/full': 'no', '10.3389/x.01234': 'yes' });
    expect((await shortDoi.doiForLookup('10.3389/x.01234/full#sec2')).doi).toBe('10.3389/x.01234');
  });
  it('a registered fragment DOI is kept (control)', async () => {
    route({ '10.15475/dhz/kfn/1918/12/29#page-1': 'yes' });
    expect((await shortDoi.doiForLookup('10.15475/dhz/kfn/1918/12/29#page-1')).doi).toBe('10.15475/dhz/kfn/1918/12/29#page-1');
  });
});

describe('doi.org giving no answer about a page-ending DOI is "could not check"', () => {
  it('doiForLookup says so', async () => {
    route({ '10.3389/fpsyg.2017.09999/full': 'down' });
    const r = await shortDoi.doiForLookup('10.3389/fpsyg.2017.09999/full');
    expect(r.unexpanded?.reason).toBe('network');
  });
  it('a citation count is not reported complete for the spelling as written', async () => {
    route({ '10.3389/fpsyg.2017.09998/full': 'down' }, [['opencitations', () => ok([{ count: '0' }])]]);
    const r = await lib.getCitationCountDetailed('10.3389/fpsyg.2017.09998/full');
    expect(r.complete).toBe(false);
    expect(r.count).toBeNull();
  });
  it('no answer about the bare DOI either', async () => {
    route({ '10.3389/fpsyg.2017.09997/full': 'no', '10.3389/fpsyg.2017.09997': 'down' });
    expect((await shortDoi.doiForLookup('10.3389/fpsyg.2017.09997/full')).unexpanded?.reason).toBe('network');
  });
  it('a DOI with no page ending makes no request (control)', async () => {
    route({});
    expect(await shortDoi.doiForLookup('10.3389/fpsyg.2017.01234')).toEqual({ doi: '10.3389/fpsyg.2017.01234' });
    expect(handleCalls()).toBe(0);
  });
});

describe('one run does not repeat a doi.org request', () => {
  it('two concurrent lookups share the handle requests', async () => {
    route({ '10.3389/fpsyg.2017.09996/full': 'no', '10.3389/fpsyg.2017.09996': 'yes' });
    await Promise.all([shortDoi.doiForLookup('10.3389/fpsyg.2017.09996/full'), shortDoi.doiForLookup('10.3389/fpsyg.2017.09996/full')]);
    expect(handleCalls()).toBe(2);
  });
  it('"no answer" is kept for the next check of the same reference', async () => {
    route({ '10.3389/fpsyg.2017.09995/full': 'down' });
    await shortDoi.doiForLookup('10.3389/fpsyg.2017.09995/full');
    await shortDoi.doiForLookup('10.3389/fpsyg.2017.09995/full');
    expect(handleCalls()).toBe(1);
  });
  it('fetchAbstracts asks doi.org once', async () => {
    route({ '10.3389/fpsyg.2017.09994/full': 'down' });
    await lib.fetchAbstracts(['10.3389/fpsyg.2017.09994/full']);
    expect(handleCalls()).toBe(1);
  });
  it('a shortDOI doi.org could not expand is not retried by the next check', async () => {
    axiosHeadMock.mockRejectedValue(Object.assign(new Error('socket hang up'), { isAxiosError: true }));
    expect((await lib.expandShortDoi('10/zzzz')).reason).toBe('network-error');
    const heads = axiosHeadMock.mock.calls.length;
    expect((await lib.expandShortDoi('10/zzzz')).reason).toBe('network-error');
    expect(axiosHeadMock.mock.calls.length).toBe(heads);
  }, 15000);
});

describe('a reference url is read by one rule', () => {
  it('a doi.org link leading elsewhere does not hide suggested_doi', () => {
    expect(lib.referenceDoi({ url: 'https://doi.org/10.5555.1/%2e%2e/help', suggested_doi: '10.3389/fpsyg.2017.01234' }))
      .toBe('10.3389/fpsyg.2017.01234');
  });
  it('a doi.org link to the DOI is read (control)', () => {
    expect(lib.referenceDoi({ url: 'https://doi.org/10.5555.1/abc', suggested_doi: '10.3389/fpsyg.2017.01234' })).toBe('10.5555.1/abc');
  });
  it('a root-dot doi.org link is read as the resolver', () => {
    expect(lib.cleanDoiInput('https://doi.org./10.3389/fpsyg.2017.01234')).toBe('10.3389/fpsyg.2017.01234');
  });
  it('a schemeless doi.org link with a shortDOI is expanded', async () => {
    redirect('10/gt3vmx', 'https://doi.org/10.1111/ECIN.13245');
    const { reference, unexpanded } = await shortDoi.referenceForLookup({ url: 'doi.org/10/gt3vmx' });
    expect(unexpanded).toBeUndefined();
    expect(lib.cleanDoiInput(reference.url)).toBe('10.1111/ECIN.13245');
  });
});

describe('OpenAlex: a 404 naming the DOI asked about is its answer', () => {
  it('after shortDOI expansion', async () => {
    redirect('10/gt3vmy', 'https://doi.org/10.1111/ECIN.13246');
    route({}, [['api.openalex.org', () => { throw httpError(404, { message: 'Work doi:10.1111/ecin.13246 not found' }); }]]);
    const r = await lib.resolveOpenAlexByDOI('10/gt3vmy');
    expect(r.found).toBe(false);
    expect(r.unavailable).toBeFalsy();
  });
});

describe('OpenCitations: a tagged list is not reported as one DOI', () => {
  it('citing is the first DOI, cited the one asked about', async () => {
    route({}, [['opencitations', () => ok([{ oci: '1', citing: 'doi:10.1000/a,doi:10.1000/b', cited: 'doi:10.1000/wrong,doi:10.1000/target' }])]]);
    const r = await lib.getCitingWorksDetailed('10.1000/target');
    expect(r.works[0].citing).toBe('10.1000/a');
    expect(r.works[0].cited).toBe('10.1000/target');
  });
  it('a SICI DOI holding ";" is one DOI (control)', async () => {
    const S = '10.1002/(SICI)1099-0992(199711/12)27:6<635::AID-EJSP835>3.0.CO;2-#';
    route({}, [['opencitations', () => ok([{ oci: '1', citing: `doi:${S}`, cited: 'doi:10.1000/target2' }])]]);
    const r = await lib.getCitingWorksDetailed('10.1000/target2');
    expect(r.works[0].citing).toBe(S);
  });
});

describe('journal screening ignores an attached record of another work', () => {
  it('its journal, ISSN and publisher are not taken', async () => {
    const m = await lib.extractJournalMetadata({ raw_text: '', doi: '10.1000/a',
      doi_crossref_data: { DOI: '10.1000/b', 'container-title': ['Wrong Journal'], ISSN: ['1932-6203'], publisher: 'Wrong Publisher' } }, false);
    expect(m.journal).toBeUndefined();
    expect(m.issn).toBeUndefined();
    expect(m.publisher).toBeUndefined();
  });
  it('the record of the same DOI is used (control)', async () => {
    const m = await lib.extractJournalMetadata({ raw_text: '', doi: '10.1000/A',
      doi_crossref_data: { DOI: '10.1000/a', 'container-title': ['Right Journal'] } }, false);
    expect(m.journal).toBe('Right Journal');
  });
});

describe('retraction: the Labs request is keyed by the cleaned DOI', () => {
  it('a record writing its DOI as a link', async () => {
    const W = '10.1000/retracted060';
    route({}, [
      ['api.labs.crossref.org', () => ok({ message: { DOI: W, 'cr-labs-updates': [] } })],
      [`api.crossref.org/works/${W}`, () => ok({ message: { DOI: `https://doi.org/${W}`, title: ['x'],
        'updated-by': [{ DOI: '10.1000/notice060', type: 'retraction', label: 'Retraction', updated: { 'date-parts': [[2021, 3, 1]] } }] } })],
    ]);
    await lib.checkRetraction(W);
    const labs = axiosGetMock.mock.calls.map((c: any[]) => String(c[0])).filter((u: string) => u.includes('api.labs.crossref.org'));
    expect(labs.length).toBeGreaterThan(0);
    for (const u of labs) expect(decodeURIComponent(u)).not.toContain('doi.org/10.1000');
  });
});
