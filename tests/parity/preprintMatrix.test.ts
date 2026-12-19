/**
 * v0.3.0 review 6 (2026-11-20): the preprint check, every combination of what a reference can
 * carry. Reviews 4, 5 and 6 each found one more combination read wrongly (a mention of
 * ssrn.com overriding a journal DOI; a suggested DOI switching off the link; a DOI Crossref
 * cannot answer for read as clean; a junk DOI hiding the DOI in a doi.org link; a suggested
 * DOI beating the author's link; a junk DOI reported as the reference's DOI). This matrix
 * states the rule once, independently of the code, and checks all 324 combinations:
 *
 *   author's DOI = the `doi` field when it is a full DOI, else the DOI in a doi.org `url`.
 *   With an author's DOI: a known preprint prefix decides; else Crossref decides; when
 *   Crossref cannot answer (404, failure, a 200 without a record), the `url` decides; the
 *   citation text never does.
 *   Without one: the `url`, then the citation text, then the suggested DOI (prefix, then
 *   Crossref).
 *   A reported DOI is always a full DOI, and only when a DOI decided (review 7: a server
 *   read from the link reports none).
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const crossrefGetMock = jest.fn<any>();
jest.unstable_mockModule('../../src/http/crossref.js', () => ({ crossrefGet: crossrefGetMock }));
// doi.org: the shortDOI `10/abc` is not registered (0.6.0 expands a shortDOI first), so it
// stays a shortDOI and the rule below reads it as no DOI. No request leaves the test.
const axiosHeadMock = jest.fn<any>();
const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { head: axiosHeadMock, get: axiosGetMock, isAxiosError };
  return { default: api, ...api };
});
const preprint = await import('../../src/preprint/preprintDetectionService.js');

// Real records (Crossref, 2026-12-19), each checked by hand: two journal articles, two
// preprints, a DataCite DOI Crossref answers 404 for. E (a 200 with no record) is a transport
// shape, constructed. v0.11.0 (d-408d74): every axis is a hand-written table of written forms
// with the reading a person gives it, never a copy of the code's DOI pattern.
const J = '10.1177/0956797611417632'; // False-Positive Psychology, journal-article
const J2 = '10.1126/science.aac4716'; // Estimating the reproducibility..., journal-article
const P = '10.31234/osf.io/9654g'; // Many Labs 2, PsyArXiv preprint
const P2 = '10.2139/ssrn.2160588'; // A 21 Word Solution, SSRN preprint
const PU = '10.2139/ssrn.2694998'; // Specification Curve, SSRN preprint (in a doi.org link)
const D = '10.5281/zenodo.3233853'; // Zenodo (DataCite): Crossref 404
const E = '10.1000/empty'; // Crossref 200 without a work record (constructed)
const PREFIX_SERVER: Record<string, string> = { [P]: 'PsyArXiv', [P2]: 'SSRN', [PU]: 'SSRN' };

const httpError = (status: number) => Object.assign(new Error(`status ${status}`), { isAxiosError: true, response: { status }, toJSON: () => ({}) });

beforeEach(() => {
  axiosHeadMock.mockReset();
  axiosHeadMock.mockRejectedValue(httpError(404));
  axiosGetMock.mockReset();
  axiosGetMock.mockRejectedValue(httpError(404));
  crossrefGetMock.mockReset();
  crossrefGetMock.mockImplementation(async (u: unknown) => {
    const doi = decodeURIComponent(String(u).split('/works/')[1]);
    if (doi.toLowerCase() === D) throw httpError(404);
    if (doi === E) return { status: 200, data: {} };
    const preprintRecord = PREFIX_SERVER[doi.toLowerCase()] !== undefined;
    return { status: 200, data: { message: { DOI: doi, type: preprintRecord ? 'posted-content' : 'journal-article', ...(preprintRecord ? { subtype: 'preprint' } : {}), relation: {} } } };
  });
});

// [written in the doi field, the DOI a person reads there ('' = none)].
const DOIS: Array<[string | undefined, string]> = [
  [undefined, ''], ['n/a', ''], ['10/abc', ''], // shortDOI that is not registered
  [J, J], [`doi:${J}`, J], [`https://doi.org/${P}`, P], [`${P}.`, P], [D, D], [E, E],
];
// [written in suggested_doi, the DOI read there].
const SUGGESTED: Array<[string | undefined, string]> = [[undefined, ''], [J2, J2], [P2, P2]];
// [written in the url field, the DOI it carries, the server it names].
const URLS: Array<[string | undefined, string, string | null]> = [
  [undefined, '', null],
  ['https://arxiv.org/abs/1706.03762', '', 'arXiv'],
  [`https://doi.org/${J}`, J, null],
  [`http://dx.doi.org/${J}`, J, null],
  [`https://doi.org/${PU}`, PU, null],
  ['https://example.org/page', '', null],
];
// [citation text, the server it names].
const TEXTS: Array<[string, string | null]> = [
  ['Smith (2020). A study.', null],
  ['Smith (2020). A study. Earlier version at ssrn.com/abstract=1', 'SSRN'],
];
// What Crossref says: 'journal'/'preprint' (answered) or 'none' (cannot answer).
const crossref = (doi: string) => (doi === D || doi === E ? 'none' : 'answered');

/** The rule, written from the header above, not from the code. [server or null, reported DOI]. */
function expected(doi: string, suggested: string, url: [string, string | null], text: string | null): [string | null, string | undefined] {
  const [urlDoi, urlServer] = url;
  const author = doi || urlDoi;
  if (author) {
    if (PREFIX_SERVER[author]) return [PREFIX_SERVER[author], author];
    if (crossref(author) === 'answered') return [null, undefined];
    return [urlServer, undefined];
  }
  const t = urlServer ?? text;
  if (t) return [t, undefined];
  if (suggested && PREFIX_SERVER[suggested]) return [PREFIX_SERVER[suggested], suggested];
  return [null, undefined];
}

type Case = [string | undefined, string | undefined, string | undefined, string, string, string, [string, string | null], string | null];
const cases: Case[] = [];
for (const [doi, doiRead] of DOIS) for (const [s, sRead] of SUGGESTED) for (const [url, urlDoi, urlServer] of URLS) for (const [t, tServer] of TEXTS)
  cases.push([doi, s, url, t, doiRead, sRead, [urlDoi, urlServer], tServer]);

describe('preprint check: every combination of doi, suggested_doi, url and citation text', () => {
  it('covers 324 combinations', () => { expect(cases.length).toBe(324); });
  it.each(cases)('doi %j, suggested %j, url %j, text %j', async (doi, suggested_doi, url, raw_text, doiRead, sRead, urlRead, tServer) => {
    const issues = await preprint.checkReferenceForPreprint({ id: 'r', raw_text, doi, suggested_doi, url } as any);
    const [server, reportedDoi] = expected(doiRead, sRead, urlRead, tServer);
    expect(issues.map((i: any) => [i.code, i.metadata?.preprintServer])).toEqual(server ? [['IS_PREPRINT', server]] : []);
    for (const i of issues as any[]) {
      // A reported DOI is a full DOI, and the one the decision was made on.
      expect(i.metadata?.doi).toBe(reportedDoi);
      expect(String(i.location)).not.toBe('n/a');
    }
  });
});

describe('preprintDois: one rule for the DOIs the check reads', () => {
  it.each([
    [{ doi: 'n/a', url: `https://doi.org/${P2}` }, P2, ''],
    [{ doi: '10/abc', url: `https://doi.org/${J}`, suggested_doi: P }, J, P],
    [{ doi: J, url: `https://doi.org/${P2}` }, J, ''],
    [{ suggested_doi: 'n/a' }, '', ''],
    [{ url: 'https://arxiv.org/abs/1' }, '', ''],
  ])('%j -> author %j, suggested %j', (ref, author, suggested) => {
    expect(preprint.preprintDois({ id: 'r', raw_text: 'x', ...ref } as any)).toEqual({ authorDoi: author, suggestedDoi: suggested });
  });
});
