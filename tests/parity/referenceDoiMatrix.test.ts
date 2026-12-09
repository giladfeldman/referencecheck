/**
 * 0.6.0 (d-cc5613): every check reads a reference's DOI by one rule, over every combination of
 * the three fields a DOI can come from. Reviews 4-6 of v0.3.0 found one drifted combination per
 * round in the preprint check alone; this binds the others to the same rule.
 *
 *   The rule, written from the docs and not from the code: the DOIs are read in the order
 *   `doi`, the DOI in a doi.org link in `url`, `suggested_doi`. The first full DOI is the one
 *   looked up. With none, a shortDOI (`10/abc`) is expanded through doi.org; here doi.org does
 *   not know it, so nothing is looked up and the check is not complete. A `url` that is not a
 *   doi.org link is never read for a DOI.
 *
 * The preprint check reads the same list but has its own order of evidence (its matrix is
 * tests/parity/preprintMatrix.test.ts): here it is held only to the DOI from `doi` or `url`.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const axiosGetMock: any = jest.fn<any>();
const axiosHeadMock: any = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: axiosGetMock, head: axiosHeadMock, post: jest.fn<any>(), isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const notFound = () => Object.assign(new Error('Request failed with status code 404'), { isAxiosError: true, response: { status: 404, data: {}, headers: {} } });
beforeEach(() => {
  axiosGetMock.mockReset(); axiosHeadMock.mockReset(); lib.clearShortDoiCache();
  axiosGetMock.mockImplementation(async () => { throw notFound(); });
  axiosHeadMock.mockResolvedValue({ status: 404, headers: {} }); // no shortDOI is registered
});

const J = '10.1000/journal.1';
const J2 = '10.1000/link.2';
const U = '10.1000/url.3';
const S = '10.1000/sugg.5';
const KNOWN = [J, J2, U, S, '10.1000/page.4'];

const DOIS = [undefined, 'n/a', '10/abc', J, `https://doi.org/${J2}`];
const URLS = [undefined, `https://doi.org/${U}`, 'https://doi.org/10/xyz', 'https://arxiv.org/abs/2301.12345', 'https://example.org/10.1000/page.4'];
const SUGGESTED = [undefined, 'n/a', S, '10/sss'];

const FULL = /^10\.\d{4,9}\/\S+$/u;
const SHORT = /^10\/[a-z0-9]+$/iu;
/** [the DOI looked up, or '' for none; which field it came from; is a shortDOI left unexpanded]. */
function expected(doi?: string, url?: string, suggested?: string): { doi: string; field: string; short: boolean } {
  const fields: Array<[string, string]> = [];
  if (doi) fields.push(['doi', doi.replace(/^https:\/\/doi\.org\//u, '')]);
  if (url?.startsWith('https://doi.org/')) fields.push(['url', url.slice('https://doi.org/'.length)]);
  if (suggested) fields.push(['suggested_doi', suggested]);
  const full = fields.find(([, d]) => FULL.test(d));
  if (full) return { doi: full[1], field: full[0], short: false };
  return { doi: '', field: '', short: fields.some(([, d]) => SHORT.test(d)) };
}

const asked = () => {
  const urls = axiosGetMock.mock.calls.map(([u]: [string]) => decodeURIComponent(String(u)));
  return KNOWN.filter((d) => urls.some((u: string) => u.includes(d)));
};

const combos: Array<[string | undefined, string | undefined, string | undefined]> = [];
for (const d of DOIS) for (const u of URLS) for (const s of SUGGESTED) combos.push([d, u, s]);

const CHECKS: Array<[string, (r: any) => Promise<any>]> = [
  ['replies', (r) => lib.checkReferenceForRepliesDetailed(r)],
  ['expression of concern', (r) => lib.checkReferenceForEOCDetailed(r)],
  ['open access', (r) => lib.checkReferenceForOpenAccessDetailed(r)],
  ['journal metadata', (r) => lib.extractJournalMetadata(r, true)],
];

describe('every check reads a reference DOI by one rule', () => {
  it.each(combos)('doi %p, url %p, suggested %p', async (doi, url, suggested) => {
    const ref = { id: 'r', raw_text: 'Smith (2020). A study.', doi, url, suggested_doi: suggested };
    const want = expected(doi, url, suggested);
    for (const [name, run] of CHECKS) {
      axiosGetMock.mockClear();
      const result = await run(ref);
      expect([name, asked()]).toEqual([name, want.doi ? [want.doi] : []]);
      if (want.short && name !== 'journal metadata') expect([name, result.complete]).toEqual([name, false]);
    }
    expect(lib.referenceDoi(ref)).toBe(want.doi || lib.referenceDoi(ref));
    if (want.doi && want.field !== 'suggested_doi') {
      axiosGetMock.mockClear();
      await lib.checkReferenceForPreprintDetailed(ref);
      expect(['preprint', asked()]).toEqual(['preprint', [want.doi]]);
    }
  }, 30000);
});
