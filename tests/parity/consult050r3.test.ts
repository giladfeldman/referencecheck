/**
 * 0.5.0 review round 3 (consult 2026-12-09, Sonnet and Sol seats), on the round-2 fixes. Same
 * classes: (A) no answer read as clean, and an unreadable entry erasing a readable finding, (B)
 * another work's answer read as this one's, (C) folding, (D) dates, (E) a verdict that drops
 * evidence. Each was run against 556c19c and watched failing before the fix (controls excepted).
 * Round 4 (same day) reviewed the round-3 fixes; its tests, at the end, were run against 7b12257.
 * A zero-width space is a word boundary (round 4), so it left the "does not split" list.
 */
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';

const axiosGetMock: any = jest.fn<any>();
const axiosPostMock: any = jest.fn<any>();
const axiosHeadMock: any = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: axiosGetMock, head: axiosHeadMock, post: axiosPostMock, isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const httpError = (status: number, data?: unknown) =>
  Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status, data, headers: {} } });
const ok = (data: unknown, status = 200) => ({ status, data, headers: {} });
function route(table: Array<[string, (url: string) => any]>) {
  axiosGetMock.mockImplementation(async (url: string) => {
    for (const [part, fn] of table) if (url.includes(part)) return fn(url);
    throw httpError(404);
  });
}
const DOI = '10.1234/request';
const SICI = '10.1002/(SICI)1097-4571(199806)49:8<693::AID-ASI4>3.0.CO;2-O';
const ref = (extra: Record<string, unknown> = { doi: DOI }) => ({ id: 'r1', raw_text: 'Smith, J. (2020). A work.', ...extra });
const crossref = (message: any) => route([['api.crossref.org/works/', () => ok({ message: { DOI, title: ['x'], ...message } })], ['europepmc', () => ok({ resultList: { result: [] } })]]);
const H = { isPredatory: true, confidence: 0.25, indicators: ['rapid_publication'], details: [] };
const H0 = { isPredatory: false, confidence: 0, indicators: [], details: [] };
const SEARCH_REF = 'Alder, J. (2019). Priming effects. Journal of Psychology, 1, 1-2.';
const item = (doi: any, extra: Record<string, unknown> = {}) => ({
  DOI: doi, score: 80, title: ['Priming effects'], author: [{ family: 'Alder', given: 'J.' }],
  published: { 'date-parts': [[2019, 3, 5]] }, 'container-title': ['Journal of Psychology'], ...extra,
});
const search = (items: unknown[]) => route([['api.crossref.org', () => ok({ message: { items } })]]);

beforeEach(() => {
  axiosGetMock.mockReset();
  axiosPostMock.mockReset();
  axiosHeadMock.mockReset();
  axiosHeadMock.mockResolvedValue({ status: 404, headers: {} });
  lib.clearShortDoiCache?.();
  lib.setLogger(null);
});
afterEach(() => lib.setLogger(undefined));

describe('B: OpenCitations reads a DOI whole before splitting a field', () => {
  it('a SICI DOI (with ";") is read as itself', async () => {
    route([['opencitations', () => ok([{ oci: '1', citing: '10.1234/citing', cited: SICI, creation: '2020' }])]]);
    expect(await lib.getCitingWorksDetailed(SICI)).toMatchObject({ complete: true, works: [{ citing: '10.1234/citing' }] });
  });
  it('a DOI that is only the start of the cited DOI is not it', async () => {
    route([['opencitations', () => ok([{ oci: '1', citing: '10.1234/citing', cited: '10.1234/a;b', creation: '2020' }])]]);
    expect((await lib.getCitingWorksDetailed('10.1234/a')).complete).toBe(false);
  });
  it('a list of DOIs separated by "; " still finds this one (control)', async () => {
    route([['opencitations', () => ok([{ oci: '1', citing: '10.1234/citing', cited: `10.1234/x; ${DOI}`, creation: '2020' }])]]);
    expect((await lib.getCitingWorksDetailed(DOI)).complete).toBe(true);
  });
});

describe('A: OpenCitations keeps what it could read', () => {
  it('a good citing row beside a row with no citing work is kept, incompletely', async () => {
    route([['opencitations', () => ok([{ oci: '1', citing: '10.1234/citing', cited: DOI }, { oci: '2', cited: DOI }])]]);
    expect(await lib.getCitingWorksDetailed(DOI)).toMatchObject({ complete: false, works: [{ citing: '10.1234/citing' }], unavailable: { reason: 'malformed_response' } });
  });
  it('a count beside an unreadable record is kept, incompletely', async () => {
    route([['opencitations', () => ok([{ count: '7' }, null])]]);
    expect(await lib.getCitationCountDetailed(DOI)).toMatchObject({ count: 7, complete: false });
  });
});

describe('C: folding keeps marks that change the letter, drops every invisible character', () => {
  it.each([
    ['Rohingya tone one dot vs two dots', 'ب\u08EA', 'ب\u08EB'],
    ['Hebrew shin dot vs sin dot', 'ש\u05C1', 'ש\u05C2'],
    ['Arabic wavy hamza below vs none', 'ا\u065F', 'ا'],
  ])('%s stay different', (_n, a, b) => {
    expect(lib.foldForMatch(a)).not.toBe(lib.foldForMatch(b));
  });
  it.each([
['word joiner', '\u2060'], ['zero width no-break space', '\uFEFF'],
    ['left-to-right mark', '\u200E'], ['right-to-left mark', '\u200F'], ['Arabic letter mark', '\u061C'],
    ['an embedding control', '\u202B'], ['an isolate control', '\u2067'], ['Mongolian vowel separator', '\u180E'],
  ])('a %s inside a word does not split it', (_n, ch) => {
    expect(lib.foldForMatch(`inter${ch}national`)).toBe('international');
  });
  it('a vocalisation mark of the extended Arabic block is still dropped (control)', () => {
    expect(lib.foldForMatch('عࣰلي')).toBe(lib.foldForMatch('علي'));
  });
});

describe('D: dates', () => {
  it.each([['an impossible time', '2020-01-02T99:99Z'], ['a bare T', '2020-01-02T']])('noticeDay rejects %s', (_n, dt) => {
    expect(lib.noticeDay({ 'date-time': dt })).toBeUndefined();
  });
  it('noticeDay reads a real date-time (control)', () => {
    expect(lib.noticeDay({ 'date-time': '2020-01-02T10:00:00Z' })).toBe('2020-01-02');
  });
  it('an impossible date-parts falls back to a readable date-time', async () => {
    crossref({ 'updated-by': [{ type: 'retraction', source: 'publisher', updated: { 'date-parts': [[2020, 2, 30]], 'date-time': '2020-03-03T00:00:00Z' } }] });
    const r = await lib.checkRetraction(DOI, { sources: ['crossref'] });
    expect(r.retractionDate).toBe('2020-03-03');
  });
  it('an impossible updated date-time falls back to a readable date date-time', async () => {
    crossref({ 'updated-by': [{ type: 'retraction', source: 'publisher', updated: { 'date-time': '2020-02-30T00:00:00Z' }, date: { 'date-time': '2020-03-03T00:00:00Z' } }] });
    expect((await lib.checkRetraction(DOI, { sources: ['crossref'] })).retractionDate).toBe('2020-03-03');
  });
  it('an impossible deposit with no fallback is still shown as deposited (control)', async () => {
    crossref({ 'updated-by': [{ type: 'retraction', source: 'publisher', updated: { 'date-parts': [[2022, 13]] } }] });
    expect((await lib.checkRetraction(DOI, { sources: ['crossref'] })).retractionDate).toBe('2022-13');
  });
  it.each([['negative', [-5]], ['fractional', [2020, 1.5]]])('formatRawDateParts: a %s part is no date', (_n, parts) => {
    expect(lib.formatRawDateParts(parts)).toBeUndefined();
  });
});

describe('A: DOI search candidates', () => {
  it('an unreadable candidate is recorded even when a later one is found', async () => {
    search([{ score: 90 }, item('10.1000/ok')]);
    const r = await lib.findDOIFromReferenceDetailed(SEARCH_REF);
    expect(r.status).toBe('found');
    expect(r.errors.join(' ')).toMatch(/unreadable candidate/);
  });
  it('an unreadable candidate beside only rejected ones is no answer, not "no match"', async () => {
    search([{ score: 90 }, item('10.1000/wrong', { author: [{ family: 'Zhang', given: 'Q.' }] })]);
    expect((await lib.findDOIFromReferenceDetailed(SEARCH_REF)).status).toBe('lookup_failed');
  });
  it('a candidate whose author is not a list is skipped, not the end of the search', async () => {
    search([item('10.1000/bad', { author: {} }), item('10.1000/ok')]);
    const r = await lib.findDOIFromReferenceDetailed(SEARCH_REF);
    expect(r.result?.doi).toBe('10.1000/ok');
  });
  it('a DOI whose prefix is not numeric is unreadable', async () => {
    search([item('10.nonnumeric/x')]);
    expect((await lib.findDOIFromReferenceDetailed(SEARCH_REF)).status).not.toBe('found');
  });
  it('a year that is not a number is not a year match', async () => {
    search([item('10.1000/ok', { published: { 'date-parts': [['garbage']] } })]);
    const r = await lib.findDOIFromReferenceDetailed(SEARCH_REF);
    expect(r.result?.yearCheck ?? r.rejected[0]?.yearCheck).not.toBe('matched');
  });
});

describe('A: an unreadable relation does not erase other evidence', () => {
  it('preprint: a posted-content record with has-preprint [null] is incomplete', async () => {
    crossref({ type: 'posted-content', relation: { 'has-preprint': [null] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues.map((i: any) => i.code)).toEqual(['IS_PREPRINT']);
    expect(r.complete).toBe(false);
  });
  it('preprint: a relation that is not an object keeps the record type finding', async () => {
    crossref({ type: 'posted-content', relation: 5 });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues.map((i: any) => i.code)).toEqual(['IS_PREPRINT']);
    expect(r.complete).toBe(false);
  });
  it('replies: a relation that is not an object keeps the correction', async () => {
    crossref({ 'updated-by': [{ type: 'correction', DOI: '10.1234/notice' }], relation: [] });
    const r = await lib.checkReferenceForRepliesDetailed(ref());
    expect(r.issues.map((i: any) => i.code)).toContain('HAS_ERRATA');
    expect(r.complete).toBe(false);
  });
});

describe('A: retraction reads an entry that says nothing as unread', () => {
  it.each([['an empty entry', [{}]], ['a numeric type', [{ type: 5 }]], ['a DOI only', [{ DOI: '10.1234/n' }]]])('updated-by with %s is could_not_check', async (_n, updatedBy) => {
    crossref({ 'updated-by': updatedBy });
    expect((await lib.checkRetractionDetailed(DOI, { sources: ['crossref'] })).retraction.verdict).toBe('could_not_check');
  });
  it('an entry recognised by its label is read (control)', async () => {
    crossref({ 'updated-by': [{ label: 'Retraction', DOI: '10.1234/n', source: 'publisher' }] });
    expect((await lib.checkRetraction(DOI, { sources: ['crossref'] })).isRetracted).toBe(true);
  });
  it('a title marker is still read when updated-by is not a list', async () => {
    crossref({ title: ['RETRACTED: Effects of framing'], 'updated-by': {} });
    expect((await lib.checkRetraction(DOI, { sources: ['crossref'] })).isRetracted).toBe(true);
  });
  it('OpenRetractions: a shortDOI answer is not bound to a work', async () => {
    route([['openretractions', () => ok({ retracted: true })]]);
    expect((await lib.checkRetractionDetailed('10/gt3vmw', { sources: ['openretractions'] })).retraction.verdict).toBe('could_not_check');
  });
});

describe('A: Europe PMC expression of concern', () => {
  it('a commentCorrectionList that is not an object is unreadable', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI } })], ['europepmc', () => ok({ resultList: { result: [{ doi: DOI, commentCorrectionList: 42 }] } })]]);
    const r = await lib.checkReferenceForEOCDetailed(ref());
    expect(r.complete).toBe(false);
  });
  it('a concern on a second hit of the same DOI is read', async () => {
    route([['api.crossref.org', () => ok({ message: { DOI } })],
      ['europepmc', () => ok({ resultList: { result: [{ doi: DOI }, { doi: DOI, commentCorrectionList: { commentCorrection: [{ type: 'Expression of concern in' }] } }] } })]]);
    const r = await lib.checkReferenceForEOCDetailed(ref());
    expect(r.issues.map((i: any) => i.code)).toContain('EOC_PUBMED');
  });
});

describe('A/B: OpenAlex', () => {
  it('journal search: an exact match beside an unreadable entry is found', async () => {
    route([['api.openalex.org', () => ok({ results: [null, { display_name: 'Example Journal', type: 'journal', id: 'https://openalex.org/S1' }] })]]);
    expect(await lib.searchOpenAlexByJournalName('Example Journal')).toMatchObject({ found: true, journalTitle: 'Example Journal' });
  });
  it('DOI lookup: a 404 that only mentions the DOI inside another message is unavailable', async () => {
    route([['api.openalex.org', () => { throw httpError(404, { message: `Proxy route for doi:${DOI} not found` }); }]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: false, unavailable: true });
  });
  it('DOI lookup: a source with no name is not a found journal', async () => {
    route([['api.openalex.org', () => ok({ doi: `https://doi.org/${DOI}`, primary_location: { source: {} } })]]);
    expect((await lib.resolveOpenAlexByDOI(DOI)).found).toBe(false);
  });
});

describe('B: abstracts', () => {
  it.each([
    ['Semantic Scholar naming another DOI', 'semanticscholar', { error: 'Paper with id DOI:10.1234/other not found' }],
    ['OpenAlex naming another DOI', 'openalex', { error: 'Not Found', message: 'Work doi:10.1234/other not found' }],
    ['a gateway JSON 404', 'openalex', { message: 'Route not found' }],
  ])('a 404 from %s is an error, not "no record"', async (_n, source, body) => {
    route([['api.', () => { throw httpError(404, body); }]]);
    const r = await lib.fetchAbstract('10.1234/abs-r3', { sources: [source], cache: new lib.MemoryAbstractCache(), credentials: { semanticScholarApiKey: 'k' } });
    expect(r.status).toBe('error');
  });
  it('OpenAlex measured miss naming this DOI is "not found" (control)', async () => {
    route([['api.openalex.org', () => { throw httpError(404, { error: 'Not Found', message: 'Work doi:10.1234/abs-r3b not found' }); }]]);
    const r = await lib.fetchAbstract('10.1234/abs-r3b', { sources: ['openalex'], cache: new lib.MemoryAbstractCache() });
    expect(r.status).toBe('not_found');
  });
});

describe('E: the predatory verdict names every contributor', () => {
  it('allowlist: the source is the allowlist, and a DOAJ hit and heuristics are listed', () => {
    const v = lib.determineVerdict(false, { found: true }, H, 'Elsevier');
    expect(v.status).toBe('legitimate');
    expect(v.source).toBe('known_legitimate');
    expect(v.sources).toEqual(expect.arrayContaining(['known_legitimate', 'doaj', 'heuristics']));
  });
  it("three-way conflict: the reasoning names the allowlist too", () => {
    const v = lib.determineVerdict(true, { found: true }, H0, 'Elsevier');
    expect(v.status).toBe('unknown');
    expect(v.reasoning).toMatch(/known legitimate/);
    expect(v.reasoning).toMatch(/DOAJ/);
  });
  it('heuristics alone with DOAJ unavailable say DOAJ was not checked', () => {
    const v = lib.determineVerdict(false, { found: false, unavailable: true, reason: 'rate_limited' }, H);
    expect(v.status).toBe('predatory');
    expect(v.reasoning).toMatch(/DOAJ could not be checked/);
  });
  it("Beall's and allowlist conflict with DOAJ unavailable say DOAJ was not checked", () => {
    const v = lib.determineVerdict(true, { found: false, unavailable: true, reason: 'timeout' }, H0, 'Elsevier');
    expect(v.reasoning).toMatch(/DOAJ could not be checked/);
  });
});

describe('round 4 (consult 2026-12-09): regressions of the round-3 fixes', () => {
  it.each([
    ['a DOI ending in #', '10.1002/(SICI)1099-0992(199711/12)27:6<635::AID-EJSP835>3.0.CO;2-#'],
    ['a DOI holding ?', '10.4125/pd00??th'],
  ])('abstract: OpenAlex own miss for %s is "not found"', async (_n, doi) => {
    route([['api.openalex.org', () => { throw httpError(404, { error: 'Not Found', message: `Work doi:${doi} not found` }); }]]);
    const r = await lib.fetchAbstract(doi, { sources: ['openalex'], cache: new lib.MemoryAbstractCache() });
    expect(r.status).toBe('not_found');
  });
  it('a zero-width space is a word boundary, not glue', () => {
    expect(lib.foldForMatch('Priming\u200Beffects')).toBe('priming effects');
  });
  it('DOI search: a nameless candidate under the score threshold is below threshold, not a failed lookup', async () => {
    search([{ score: 49 }, item('10.1000/example', { score: 48 })]);
    const r = await lib.findDOIFromReferenceDetailed(SEARCH_REF);
    expect(r.status).toBe('no_match');
    expect(r.belowScoreThreshold).toBe(2);
  });
  it('retraction: a date-time from another field does not reorder a notice dated by its parts', async () => {
    crossref({ 'updated-by': [
      { type: 'retraction', DOI: '10.1234/january', source: 'publisher', updated: { 'date-parts': [[2020, 1, 1]], 'date-time': '2020-02-30T00:00:00Z' }, date: { 'date-time': '2020-03-01T00:00:00Z' } },
      { type: 'retraction', DOI: '10.1234/february', source: 'publisher', updated: { 'date-time': '2020-02-01T00:00:00Z' } },
    ] });
    const r = await lib.checkRetraction(DOI, { sources: ['crossref'], checkReplacement: false });
    expect(r.retractionDate).toBe('2020-01-01');
    expect(r.retractionNoticeUrl).toBe('https://doi.org/10.1234/january');
  });
  it('OpenAlex journal search: a partial match beside an unreadable entry is unavailable', async () => {
    route([['api.openalex.org', () => ok({ results: [null, { display_name: 'Example Journal Reports', type: 'journal', id: 'https://openalex.org/S1', issn_l: '1932-6203' }] })]]);
    expect(await lib.searchOpenAlexByJournalName('Example Journal')).toMatchObject({ found: false, unavailable: true });
  });
  it('OpenAlex DOI lookup: a source with an ISSN but no name is still read', async () => {
    route([['api.openalex.org', () => ok({ doi: `https://doi.org/${DOI}`, primary_location: { source: { id: 'https://openalex.org/S1', issn_l: '1932-6203', host_organization_name: 'Elsevier' } } })]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: true, issn: '1932-6203', publisher: 'Elsevier' });
  });
  it('expression of concern: one notice on two Europe PMC hits is named once', async () => {
    const link = { type: 'Expression of concern in', source: 'MED', id: '36630355' };
    route([['api.crossref.org', () => ok({ message: { DOI } })],
      ['europepmc', () => ok({ resultList: { result: [{ doi: DOI, pmid: '1', commentCorrectionList: { commentCorrection: [link] } }, { doi: DOI, id: 'PMC1', commentCorrectionList: { commentCorrection: [link] } }] } })]]);
    const r = await lib.checkReferenceForEOCDetailed(ref());
    const issue = r.issues.find((i: any) => i.code === 'EOC_PUBMED');
    expect(String(issue?.metadata?.details).match(/36630355/g)).toHaveLength(1);
  });
  it('OpenCitations: a semicolon list without a space still names this DOI', async () => {
    route([['opencitations', () => ok([{ oci: '1', citing: '10.1234/citing', cited: `10.1234/other;${DOI}` }])]]);
    expect((await lib.getCitingWorksDetailed(DOI)).complete).toBe(true);
  });
  it('OpenCitations: an overflowing count is no count', async () => {
    route([['opencitations', () => ok([{ count: '9'.repeat(309) }, null])]]);
    expect((await lib.getCitationCountDetailed(DOI)).count).toBeNull();
  });
});

describe('round 5 (consult 2026-12-09): regressions of the round-4 fixes', () => {
  it.each([
    ['a null row', [null]],
    ['a row with no score', [{ DOI: '10.1000/x' }]],
  ])('DOI search: %s is unreadable, not below threshold', async (_n, items) => {
    search(items as unknown[]);
    const r = await lib.findDOIFromReferenceDetailed(SEARCH_REF);
    expect(r.status).toBe('lookup_failed');
    expect(r.belowScoreThreshold).toBe(0);
  });
  it.each([
    ['10.1234/a;10.5678/b', 1],
    ['10.1234/a', 0],
    ['10.5678/b', 0],
  ])('OpenCitations: a doi:-tagged token is one DOI (query %s)', async (doi, n) => {
    route([['opencitations', () => ok([{ oci: '1', citing: '10.1234/citing', cited: 'omid:br/0601 doi:10.1234/a;10.5678/b' }])]]);
    expect((await lib.getCitingWorksDetailed(doi)).works).toHaveLength(n);
  });

  it('OpenAlex DOI lookup: an empty ISSN is no journal', async () => {
    route([['api.openalex.org', () => ok({ doi: `https://doi.org/${DOI}`, primary_location: { source: { issn: [''] } } })]]);
    expect(await lib.resolveOpenAlexByDOI(DOI)).toMatchObject({ found: false });
  });
});

describe('round 6 (consult 2026-12-09): regressions of the round-5 fixes', () => {
  const N = (id: string, updated: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    ({ type: 'retraction', source: 'publisher', DOI: `10.1234/${id}`, updated, ...extra });
  const pick = async (entries: unknown[], message: Record<string, unknown> = {}) => {
    crossref({ 'updated-by': entries, ...message });
    const r = await lib.checkRetraction(DOI, { sources: ['crossref'], checkReplacement: false });
    return `${r.retractionNoticeUrl} ${r.retractionDate}`;
  };
  // Round 5 let a month-dated notice carry an exact time; the order then had a cycle
  // (a < b by time, b < c by day, c < a by precision), so the deposit order chose the notice.
  it('the earliest notice does not depend on deposit order', async () => {
    const a = N('a', { 'date-parts': [[2020, 1]], 'date-time': '2020-01-01T12:00:00Z' });
    const b = N('b', { 'date-time': '2020-01-02T12:00:00Z' });
    const c = N('c', { 'date-parts': [[2020, 1, 3]] });
    const orders = [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]];
    const got = new Set<string>();
    for (const o of orders) got.add(await pick(o));
    expect(got.size).toBe(1);
  });
  it.each([
    ['one day, with and without times', [
      N('late', { 'date-parts': [[2020, 1, 1]], 'date-time': '2020-01-01T23:00:00Z' }),
      N('untimed', { 'date-parts': [[2020, 1, 1]] }),
      N('early', { 'date-parts': [[2020, 1, 1]], 'date-time': '2020-01-01T01:00:00Z' })]],
    ['year, month, days and an undated notice', [
      N('year', { 'date-parts': [[2020]] }), N('feb', { 'date-parts': [[2020, 2]] }),
      N('feb10', { 'date-parts': [[2020, 2, 10]], 'date-time': '2020-02-10T08:00:00Z' }),
      N('mar1', { 'date-parts': [[2020, 3, 1]] }), N('none', {})]],
  ])('the earliest notice does not depend on deposit order: %s', async (_n, set) => {
    const perms = (xs: unknown[]): unknown[][] => (xs.length <= 1 ? [xs]
      : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p])));
    const got = new Set<string>();
    for (const o of perms(set as unknown[])) got.add(await pick(o));
    expect(got.size).toBe(1);
  });
  it('a year-dated notice is not ordered by a date-time from another field', async () => {
    const got = await pick([N('coarse', { 'date-parts': [[2020]] }, { date: { 'date-time': '2020-01-01T00:00:00Z' } }), N('b', { 'date-time': '2020-01-02T12:00:00Z' })],
      { published: { 'date-parts': [[2020, 1, 1]] } });
    expect(got).toBe('https://doi.org/10.1234/b 2020-01-02');
  });
  it('a date-only string is not an instant', async () => {
    const got = await pick([N('coarse', { 'date-parts': [[2020, 1]], 'date-time': '2020-01-01' }), N('b', { 'date-time': '2020-01-01T12:00:00Z' })]);
    expect(got).toBe('https://doi.org/10.1234/b 2020-01-01');
  });
  it.each([
    ['an empty ISSN beside a real one', { issn: ['', '1932-6203'] }],
    ['one ISSN and no issn_l', { display_name: 'J', issn: ['1932-6203'] }],
  ])('OpenAlex DOI lookup: %s is the ISSN, not also the eISSN', async (_n, source) => {
    route([['api.openalex.org', () => ok({ doi: `https://doi.org/${DOI}`, primary_location: { source } })]]);
    const r = await lib.resolveOpenAlexByDOI(DOI);
    expect(r).toMatchObject({ found: true, issn: '1932-6203' });
    expect(r.eissn).toBeUndefined();
  });
  it('DOI search: a row with a DOI but no score is not called DOI-less', async () => {
    search([{ DOI: '10.1234/request' }]);
    const r = await lib.findDOIFromReferenceDetailed(SEARCH_REF);
    expect(r.status).toBe('lookup_failed');
    expect(r.errors.join(' ')).not.toMatch(/without a readable DOI/);
    expect(r.errors.join(' ')).toMatch(/unreadable candidate/);
  });
});

describe('round 7 (consult 2026-12-09): regressions of the round-6 fixes', () => {
  const at = { 'date-parts': [[2020, 1, 2]], 'date-time': '2020-01-02T00:00:00Z' };
  const x = { type: 'retraction', source: 'publisher', DOI: '10.1234/x', updated: at };
  const y = { type: 'retraction', source: 'publisher', DOI: '10.1234/y', updated: at };
  it.each([
    ['naming the work itself', { type: 'retraction', source: 'retraction-watch', DOI: DOI, updated: at }],
    ['with no DOI', { type: 'retraction', source: 'retraction-watch', updated: at }],
  ])('a tied entry %s does not win the tie and lose the notice link', async (_n, own) => {
    for (const order of [[x, y, own], [own, y, x]]) {
      crossref({ 'updated-by': order });
      const r = await lib.checkRetraction(DOI, { sources: ['crossref'], checkReplacement: false });
      expect(r.retractionNoticeUrl).toBe('https://doi.org/10.1234/x');
    }
  });
});

describe('round 8 (consult 2026-12-09): the notice link is the cleaned DOI', () => {
  it('a padded copy of the notice DOI gives the same clean link in either order', async () => {
    const at = { 'date-parts': [[2015, 6, 5]], 'date-time': '2015-06-05T00:00:00Z' };
    const bare = { type: 'retraction', source: 'publisher', DOI: '10.1126/science.aac6638', updated: at };
    const padded = { ...bare, DOI: '10.1126/science.aac6638 ' };
    for (const order of [[bare, padded], [padded, bare]]) {
      crossref({ 'updated-by': order });
      const r = await lib.checkRetraction(DOI, { sources: ['crossref'], checkReplacement: false });
      expect(r.retractionNoticeUrl).toBe('https://doi.org/10.1126/science.aac6638');
    }
  });
  it.each([
    ['a padded DOI', [{ 'id-type': 'doi', id: '10.1234/published ' }], '10.1234/published'],
    ['a URL id before a DOI', [{ 'id-type': 'uri', id: 'https://example.org/paper' }, { 'id-type': 'doi', id: '10.1234/published' }], '10.1234/published'],
    ['a URL id only', [{ 'id-type': 'uri', id: 'https://example.org/paper' }], undefined],
  ])('preprint: the published version link is a clean DOI (%s)', async (_n, list, want) => {
    crossref({ type: 'posted-content', relation: { 'is-preprint-of': list } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    const issue = r.issues.find((i: any) => i.code === 'IS_PREPRINT');
    expect(issue.metadata.publishedDOI).toBe(want);
    if (want) expect(issue.suggestion).toBe(`A published version may be available: https://doi.org/${want}`);
  });
  it.each([
    ['has-reply', 'a padded DOI', [{ 'id-type': 'doi', id: '10.1234/reply ' }], '10.1234/reply'],
    ['has-comment', 'a URL id before a DOI', [{ 'id-type': 'uri', id: 'https://example.org/c' }, { 'id-type': 'doi', id: '10.1234/reply' }], '10.1234/reply'],
    ['is-reply-to', 'a URL id only', [{ 'id-type': 'uri', id: 'https://example.org/c' }], undefined],
  ])('replies: the %s DOI is a clean DOI (%s)', async (key, _n, list, want) => {
    crossref({ relation: { [key]: list } });
    const r = await lib.checkReferenceForRepliesDetailed(ref());
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0].metadata.replyDOI).toBe(want);
  });
});

describe('round 9 (consult 2026-12-09): a reported relation DOI is a declared DOI', () => {
  const mixed = [
    { 'id-type': 'uri', id: 'https://hdsr.mitpress.mit.edu/pub/cbvbcp1i' },
    { 'id-type': 'other', id: '10.1234/local-accession' },
    { 'id-type': 'doi', id: '10.5194/hess-2018-380-RC1' },
  ];
  it('preprint: is-preprint-of takes the entry declared a DOI', async () => {
    crossref({ type: 'posted-content', relation: { 'is-preprint-of': mixed } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues[0].metadata.publishedDOI).toBe('10.5194/hess-2018-380-RC1');
  });
  it('preprint: a dotted-prefix DOI is a DOI', async () => {
    crossref({ type: 'posted-content', relation: { 'is-preprint-of': [{ 'id-type': 'doi', id: '10.1234.5/abc' }] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues[0].metadata.publishedDOI).toBe('10.1234.5/abc');
  });
  it('preprint: has-preprint names the declared, cleaned DOI', async () => {
    crossref({ relation: { 'has-preprint': [mixed[0], { 'id-type': 'doi', id: ' 10.31234/osf.io/abcde ' }] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues[0].suggestion).toBe('Check the preprint at 10.31234/osf.io/abcde');
  });
  it.each(['has-reply', 'has-comment', 'is-reply-to'])('replies: %s takes the entry declared a DOI', async (key) => {
    crossref({ relation: { [key]: mixed } });
    const r = await lib.checkReferenceForRepliesDetailed(ref());
    expect(r.issues[0].metadata.replyDOI).toBe('10.5194/hess-2018-380-RC1');
  });
  it('expression of concern: one notice written two ways is listed once, cleaned', async () => {
    crossref({ 'updated-by': [
      { type: 'expression_of_concern', DOI: '10.1234/Notice', source: 'publisher' },
      { type: 'expression_of_concern', DOI: 'https://doi.org/10.1234/notice ', source: 'retraction-watch' },
    ] });
    const r = await lib.checkReferenceForEOCDetailed(ref());
    const issue = r.issues.find((i: any) => i.code === 'EOC_DETECTED');
    expect(issue.metadata.details).toMatch(/^notice: 10\.1234\/Notice;/);
  });
  it.each([
    ['padded', ' 10.1234/v2 ', '10.1234/v2'],
    ['with a dotted prefix', '10.1234.5/v2', '10.1234.5/v2'],
  ])('retraction: an is-replaced-by DOI %s is the replacement, cleaned', async (_n, id, want) => {
    crossref({ relation: { 'is-replaced-by': [{ 'id-type': 'doi', id }] },
      'updated-by': [{ type: 'retraction', source: 'publisher', DOI: '10.1234/notice', updated: { 'date-parts': [[2021, 3, 1]] } }] });
    const r = await lib.checkRetraction(DOI, { sources: ['crossref'] });
    expect(r.replacement?.replacementDOI).toBe(want);
  });
});

describe('round 10 (consult 2026-12-09): a preprint given as a web address', () => {
  it('has-preprint with only a URL names the URL', async () => {
    crossref({ relation: { 'has-preprint': [{ 'id-type': 'uri', id: 'https://zenodo.org/record/10887724', 'asserted-by': 'subject' }] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues[0].suggestion).toBe('Check the preprint at https://zenodo.org/record/10887724');
  });
  it('a uri entry that is a doi.org link is a DOI', async () => {
    crossref({ type: 'posted-content', relation: { 'is-preprint-of': [{ 'id-type': 'uri', id: 'https://doi.org/10.1234/published' }] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues[0].metadata.publishedDOI).toBe('10.1234/published');
  });
  it('has-preprint: a bare resolver address is not the preprint', async () => {
    crossref({ relation: { 'has-preprint': [{ 'id-type': 'uri', id: 'https://doi.org/' }, { 'id-type': 'uri', id: 'https://arxiv.org/abs/1706.03762' }] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues[0].suggestion).toBe('Check the preprint at https://arxiv.org/abs/1706.03762');
  });
  it('a doi.org link whose path leaves the DOI is no DOI', async () => {
    crossref({ type: 'posted-content', relation: { 'is-preprint-of': [{ 'id-type': 'uri', id: 'https://doi.org/10.1234/../help' }] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues[0].metadata.publishedDOI).toBeUndefined();
  });
  it('a doi.org link to a SICI DOI ending in # keeps the #', async () => {
    const sici = '10.1002/(SICI)1099-0992(199711/12)27:6<635::AID-EJSP835>3.0.CO;2-#';
    crossref({ type: 'posted-content', relation: { 'is-preprint-of': [{ 'id-type': 'uri', id: `https://doi.org/${sici}` }] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues[0].metadata.publishedDOI).toBe(sici);
  });
  it.each([
    ['an encoded space', 'https://doi.org/10.1000/a%20b', '10.1000/a%20b'],
    ['a twice-encoded percent', 'https://doi.org/10.1000/a%2525b', '10.1000/a%25b'],
    ['a raw percent', 'https://doi.org/10.1000/50%off', '10.1000/50%off'],
    ['an encoded final ?', 'https://doi.org/10.1234/a%3F', '10.1234/a?'],
    ['an encoded %2F', 'https://doi.org/10.1234/a%252Fb', '10.1234/a%2Fb'],
  ])('a doi.org link with %s reads as the link did before round 11', async (_n, id, want) => {
    crossref({ type: 'posted-content', relation: { 'is-preprint-of': [{ 'id-type': 'uri', id }] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues[0].metadata.publishedDOI).toBe(want);
  });
  it('has-preprint: a shortDOI link is named', async () => {
    crossref({ relation: { 'has-preprint': [{ 'id-type': 'uri', id: 'https://doi.org/10/gt3vmw' }] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues[0].suggestion).toBe('Check the preprint at https://doi.org/10/gt3vmw');
  });
});

describe('round 13 (consult 2026-12-09): link rules', () => {
  it.each([
    ['an encoded .. segment', 'https://doi.org/10.1/%2e%2e/help.html', undefined],
    ['.. in a query', 'https://doi.org/10.5334/dsj-2017-040?next=/..', '10.5334/dsj-2017-040'],
  ])('is-preprint-of uri with %s', async (_n, id, want) => {
    crossref({ type: 'posted-content', relation: { 'is-preprint-of': [{ 'id-type': 'uri', id }] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues[0].metadata.publishedDOI).toBe(want);
  });
  it.each([
    ['a resolver help page', 'https://doi.org/help.html', false],
    ['a resolver fragment', 'https://doi.org/#top', false],
    ['a resolver query', 'https://doi.org/?', false],
    ['a site root', 'https://preprint.example/', true],
    ['dots in a query', 'https://zenodo.org/records/123?next=/./x', true],
    ['a ./ segment off doi.org', 'https://arxiv.org/abs/./1706.03762', true],
  ])('has-preprint web address: %s', async (_n, id, named) => {
    crossref({ relation: { 'has-preprint': [{ 'id-type': 'uri', id }] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues[0].suggestion).toBe(named ? `Check the preprint at ${id}` : 'Check the preprint at ArXiv or bioRxiv');
  });
});

describe('round 14 (consult 2026-12-09): has-preprint address choice', () => {
  it('a record page is named before an archive home page', async () => {
    crossref({ relation: { 'has-preprint': [{ 'id-type': 'uri', id: 'https://arxiv.org/' }, { 'id-type': 'uri', id: 'https://arxiv.org/abs/1706.03762' }] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues[0].suggestion).toBe('Check the preprint at https://arxiv.org/abs/1706.03762');
  });
  it('a link ending in /../ names no DOI as the preprint', async () => {
    crossref({ relation: { 'has-preprint': [{ 'id-type': 'uri', id: 'https://doi.org/10.5334/dsj-2017-040/../' }] } });
    const r = await lib.checkReferenceForPreprintDetailed(ref());
    expect(r.issues[0].suggestion).toBe('Check the preprint at ArXiv or bioRxiv');
  });
});
