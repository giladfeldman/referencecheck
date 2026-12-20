/**
 * A retraction notice DOI written as a shortDOI (`10/abcd`) is expanded through doi.org before
 * Crossref is asked about it (d-990b6e; consult 2026-12-10 v0.6.0 round 1).
 *
 * Before, the notice loop of the replacement lookup kept only DOI_SHAPE DOIs, so a shortDOI
 * notice was silently skipped (its "Retraction and replacement" title was never read), and
 * Crossref, asked about `10/abcd` directly, answers 404. Constructed: Crossref deposits full DOIs
 * in `updated-by`; no real shortDOI there was found. Watched failing first on 1579d3b.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const crossrefGetMock = jest.fn<any>();
const headMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const get = (url: any) =>
    String(url).includes('eutils.ncbi.nlm.nih.gov')
      ? Promise.resolve({ status: 200, data: { esearchresult: { count: '0', idlist: [] } } })
      : Promise.reject(Object.assign(new Error('unrouted'), { isAxiosError: true, response: { status: 503 } }));
  return { default: { get, head: headMock, isAxiosError }, isAxiosError };
});
jest.unstable_mockModule('../../src/http/crossref.js', () => ({ crossrefGet: crossrefGetMock }));
const { checkRetraction } = await import('../../src/retraction/retractionChecker.js');

const ok = (message: any) => ({ status: 200, data: { message } });
const WORK = '10.1111/work';
const NOTICE = '10.1111/notice';

beforeEach(() => {
  crossrefGetMock.mockReset();
  headMock.mockReset();
  headMock.mockImplementation(async (url: string) =>
    /doi\.org\/10\/abcd$/i.test(url)
      ? { status: 302, headers: { location: `https://doi.org/${NOTICE}` } }
      : { status: 404, headers: {} });
  crossrefGetMock.mockImplementation(async (url: string) => {
    if (url.startsWith('https://api.crossref.org/works?')) return ok({ items: [] });
    if (url.startsWith('https://api.labs.crossref.org/works/')) return ok({ DOI: WORK });
    const doi = decodeURIComponent(url.slice('https://api.crossref.org/works/'.length).split('?')[0]).toLowerCase();
    if (doi === WORK) {
      return ok({ DOI: WORK, title: ['A study'], 'updated-by': [
        { type: 'retraction', DOI: '10/abcd', source: 'publisher', updated: { 'date-parts': [[2020, 1, 2]] } },
      ] });
    }
    if (doi === NOTICE) {
      return ok({ DOI: NOTICE, title: ['Retraction and replacement: A study'], 'update-to': [{ DOI: WORK, type: 'retraction' }] });
    }
    throw Object.assign(new Error('nf'), { isAxiosError: true, response: { status: 404 } });
  });
});

describe('a shortDOI notice in updated-by', () => {
  it('constructed: its "Retraction and replacement" title is read after doi.org expands it', async () => {
    const r: any = await checkRetraction(WORK);
    expect(r.isRetracted).toBe(true);
    expect(r.replacement?.status).toBe('replaced');
    expect(r.replacement?.evidence).toContain('notice_title');
  });
});
