/**
 * The owner's three retraction decisions of 2026-12-19, one describe each. Every test was
 * watched failing on v0.10.0 first unless it says it is a control (a case that must keep its
 * answer).
 *
 * "Real" bodies are live answers read on 2026-12-19 (Crossref REST, Crossref Labs, NCBI
 * E-utilities), trimmed to the fields the checker reads. "Constructed" bodies are shapes with
 * no real example found, or a real record with one field changed; each test says which.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const crossrefGetMock = jest.fn<any>();
const axiosGetMock = jest.fn<any>();
const httpError = (status?: number, code?: string) => {
  const e: any = new Error(code === 'ECONNABORTED' ? 'timeout of 10000ms exceeded' : 'request failed');
  e.isAxiosError = true;
  // A 404 is Crossref's own miss, its live body (d-7f4447: any other 404 is no answer).
  if (status !== undefined) e.response = { status, ...(status === 404 ? { data: 'Resource not found.' } : {}) };
  if (code) e.code = code;
  return e;
};
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  return { default: { get: axiosGetMock, head: jest.fn(), isAxiosError }, isAxiosError };
});
jest.unstable_mockModule('../../src/http/crossref.js', () => ({ crossrefGet: crossrefGetMock }));
const mod: any = await import('../../src/retraction/retractionChecker.js');

const LABS = 'https://api.labs.crossref.org/works/';
const WORKS = 'https://api.crossref.org/works/';
const SEARCH = 'https://api.crossref.org/works?';
const ok = (message: any) => ({ status: 200, data: { message } });

/**
 * Route crossrefGet: `works/<doi>` from `bodies[doi]` (lower-case keys), Labs from
 * `bodies['labs:' + doi]`, the title search from `bodies.search` (a list of items). An unknown
 * work 404s; an unknown Labs DOI answers with no block; no `search` answers with no items.
 */
function serve(bodies: Record<string, any>) {
  crossrefGetMock.mockImplementation(async (url: string) => {
    if (url.startsWith(SEARCH)) {
      const s = bodies.search;
      if (s instanceof Error) throw s;
      return ok({ items: s ?? [] });
    }
    const labs = url.startsWith(LABS);
    const doi = decodeURIComponent(url.slice((labs ? LABS : WORKS).length).split('?mailto')[0]);
    const b = bodies[(labs ? 'labs:' : '') + doi.toLowerCase()];
    if (b instanceof Error) throw b;
    if (b === undefined) {
      if (labs) return ok({ DOI: doi });
      throw httpError(404);
    }
    return ok(b);
  });
}

/** PubMed: `esearch` is the id list (or an Error), `efetch` the XML (or an Error). */
function pubmed(p: { esearch?: string[] | Error; efetch?: string | Error } = {}) {
  axiosGetMock.mockImplementation(async (url: string) => {
    if (url.includes('/esearch.fcgi')) {
      if (p.esearch instanceof Error) throw p.esearch;
      if (!p.esearch) throw new Error('unexpected PubMed search');
      return { status: 200, data: { esearchresult: { count: String(p.esearch.length), idlist: p.esearch } } };
    }
    if (url.includes('/efetch.fcgi')) {
      if (p.efetch instanceof Error) throw p.efetch;
      if (p.efetch === undefined) throw new Error('unexpected PubMed fetch');
      return { status: 200, data: p.efetch };
    }
    throw new Error(`unexpected request ${url}`);
  });
}
const article = (pmid: string, doi: string, links: string) =>
  `<PubmedArticle><MedlineCitation Status="MEDLINE" Owner="NLM"><PMID Version="1">${pmid}</PMID>` +
  `<CommentsCorrectionsList>${links}</CommentsCorrectionsList></MedlineCitation>` +
  `<PubmedData><ArticleIdList><ArticleId IdType="pubmed">${pmid}</ArticleId><ArticleId IdType="doi">${doi}</ArticleId></ArticleIdList></PubmedData></PubmedArticle>`;
const articleSet = (...a: string[]) => `<?xml version="1.0" ?><PubmedArticleSet>${a.join('')}</PubmedArticleSet>`;

const searches = () => crossrefGetMock.mock.calls.filter((c: any[]) => String(c[0]).startsWith(SEARCH)).length;
const pubmedCalls = () => axiosGetMock.mock.calls.map((c: any[]) => String(c[0])).filter((u) => u.includes('eutils.ncbi.nlm.nih.gov'));
const workLookups = () =>
  crossrefGetMock.mock.calls.map((c: any[]) => String(c[0])).filter((u) => u.startsWith(WORKS)).map((u) => decodeURIComponent(u.slice(WORKS.length)));

beforeEach(() => {
  crossrefGetMock.mockReset();
  axiosGetMock.mockReset();
  pubmed();
});

const RW = (doi: string, date: [number, number, number], recordId: string) => ({
  DOI: doi, type: 'retraction', label: 'Retraction', source: 'retraction-watch',
  updated: { 'date-parts': [date], 'date-time': `${date[0]}-${String(date[1]).padStart(2, '0')}-${String(date[2]).padStart(2, '0')}T00:00:00Z` },
  'record-id': recordId,
});
const labsRR = (doi: string, notice: string, notes: string) => ({
  DOI: doi,
  'cr-labs-updates': [{
    'asserted-by': 'https://ror.org/005b4k264', 'target-doi': `https://doi.org/${notice}`,
    reasons: ['etract and Replace'], 'update-nature': 'Retraction', notes,
  }],
});

// ------------------------------------------------------------------ decision 1
describe('decision 1: title markers', () => {
  const plain = (title: string) => ({ DOI: '10.1111/a', title: [title] });

  it.each([
    'Retracted and republished - how often?',
    'Retracted and republished-how often?',
    'RETRACTED AND REPUBLISHED - HOW OFTEN?',
  ])('constructed: "%s" (a title ABOUT retraction, no update) reads clean', async (title) => {
    serve({ '10.1111/a': plain(title) });
    expect((await mod.checkRetraction('10.1111/a', { checkReplacement: false })).verdict).toBe('clean');
  });

  it('constructed: capitals with no separator ("RETRACTED AND REPLACED microRNA ...") is no marker (0 of 23 capitals markers lacked one)', async () => {
    serve({ '10.1111/a': plain('RETRACTED AND REPLACED microRNA involvement in human cancer') });
    expect((await mod.checkRetraction('10.1111/a', { checkReplacement: false })).verdict).toBe('clean');
  });

  it('constructed: a notice titled in capitals with no separator is no "retraction and replacement" notice', async () => {
    serve({
      // A publisher deposit (no Retraction Watch source), so Labs' empty answer is an answer.
      '10.1111/a': { DOI: '10.1111/a', title: ['Ordinary article'], 'updated-by': [{ ...RW('10.1111/n', [2024, 1, 1], '1'), source: 'publisher' }] },
      '10.1111/n': { DOI: '10.1111/n', title: ['RETRACTION AND REPLACEMENT POLICY OF THE JOURNAL'], 'update-to': [{ ...RW('10.1111/a', [2024, 1, 1], '1'), source: 'publisher' }] },
      'labs:10.1111/a': { DOI: '10.1111/a', 'cr-labs-updates': [] },
    });
    const r = await mod.checkRetraction('10.1111/a');
    expect(r.verdict).toBe('flagged');
    expect(r.replacement.status).toBe('not_recorded');
  });

  it.each([
    ['real 10.1093/carcin/bgs140 (updated-by removed)', 'RETRACTED AND REPLACED: microRNA involvement in human cancer'],
    ['real 10.1016/j.ijrobp.2026.04.040, the spaced hyphen any case', 'Retracted - not presented'],
    ['real 10.1051/epjconf/20100619008 form', 'Withdrawn article - not presented'],
  ])('control (the rule as at HEAD, kept; the spaced hyphen is new since v0.10.0): %s still flags by its title', async (_l, title) => {
    serve({ '10.1111/a': plain(title) });
    expect((await mod.checkRetraction('10.1111/a', { checkReplacement: false })).verdict).toBe('flagged');
  });
});

// ------------------------------------------------------------------ decision 3
describe('decision 3: note DOIs lose their link tails; an unresolved cued DOI gives no replacement DOI', () => {
  // The JAMA-shaped record every case below uses: constructed DOIs, a Retract and Replace record.
  const ORIG = '10.1111/orig';
  const NOTICE = '10.1111/notice';
  const base = (notes: string, works: Record<string, any>) => ({
    [ORIG]: { DOI: ORIG, title: ['A study'], 'updated-by': [RW(NOTICE, [2024, 1, 1], '1')] },
    [NOTICE]: { DOI: NOTICE, title: ['Retraction of: A study'], 'update-to': [RW(ORIG, [2024, 1, 1], '1')] },
    ['labs:' + ORIG]: labsRR(ORIG, NOTICE, notes),
    ...works,
  });
  const work = (doi: string) => ({ DOI: doi, title: ['A study, corrected'] });

  it.each([
    // The tail of the real record 60623 note, with a cue in front (constructed cue).
    ['"?redirectedFrom=fulltext" after a publisher article id (real tail, RW 60623)',
      'Replaced by: https://academic.oup.com/jcem/advance-article-abstract/doi/10.1210/clinem/dgae847/7953127?redirectedFrom=fulltext', '10.1210/clinem/dgae847'],
    ['constructed DOI: "#ref-CR1" (real tail, RW 74758)', 'replaced by https://link.springer.com/article/10.1007/s00000-026-00001-1#ref-CR1', '10.1007/s00000-026-00001-1'],
    ['constructed DOI: "/full" (Frontiers link form)', 'replacement article: https://www.frontiersin.org/articles/10.3389/fpsyg.2024.1234567/full', '10.3389/fpsyg.2024.1234567'],
    ['constructed DOI: bioRxiv "v2"', 'see instead: https://www.biorxiv.org/content/10.1101/2024.01.02.573901v2', '10.1101/2024.01.02.573901'],
  ])('a cued DOI with %s resolves without the tail', async (_l, notes, expected) => {
    serve(base(notes, { [expected]: work(expected) }));
    const r = await mod.checkRetraction(ORIG);
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI).toBe(expected);
    expect(searches()).toBe(0);
  });

  it.each([
    ['a real DOI ending "/full" (10.82364/144/ssu/ref/meta/full, registered)', '10.82364/144/ssu/ref/meta/full'],
    ['constructed: a DOI ending "v2" registered as written', '10.1101/2024.01.02.573901v2'],
  ])('control: %s is found as written, before any shorter form', async (_l, doi) => {
    serve(base(`replaced by https://doi.org/${doi}`, { [doi]: work(doi) }));
    const r = await mod.checkRetraction(ORIG);
    expect(r.replacement.replacementDOI).toBe(doi);
    expect(workLookups().filter((d) => d !== ORIG && d !== NOTICE)).toEqual([doi]);
  });

  it('a cued DOI Crossref 404s for, next to a cued work: no replacement DOI, status stays replaced, detail says why (was: the work)', async () => {
    const A = '10.9999/missing';
    const B = '10.9999/newver';
    serve(base(`replaced by ${A}; replaced by ${B}`, { [B]: work(B) }));
    const r = await mod.checkRetraction(ORIG);
    expect(r.verdict).toBe('flagged');
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI).toBeUndefined();
    expect(r.replacement.detail).toMatch(/10\.9999\/missing.*not_indexed/);
    // No registration-agency call and no discovery while a cue is unresolved.
    expect(searches()).toBe(0);
    expect(pubmedCalls()).toHaveLength(0);
  });

  it('real DataCite DOI 10.5281/zenodo.15984134 (Crossref 404, measured) cued next to a cued work: no replacement DOI', async () => {
    const B = '10.9999/newver';
    serve(base(`replaced by https://doi.org/10.5281/zenodo.15984134 and see instead ${B}`, { [B]: work(B) }));
    const r = await mod.checkRetraction(ORIG);
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI).toBeUndefined();
  });

  it('a lone cued DOI that never resolves: one lookup per form, then no replacement DOI', async () => {
    serve(base('replaced by 10.9999/typo', {}));
    const r = await mod.checkRetraction(ORIG);
    expect(r.replacement.replacementDOI).toBeUndefined();
    expect(workLookups().filter((d) => d === '10.9999/typo')).toHaveLength(1);
    expect(r.replacement.detail).toMatch(/cued note DOI/);
  });
});

// ------------------------------------------------------------------ decision 2
describe('decision 2: a replacement DOI that only discovery finds is taken only on a PubMed reverse link', () => {
  // Real, read 2026-12-19: 10.1093/carcin/bgs140 (Retraction Watch 71247; Labs `{}`; RW notes empty).
  const SEED = '10.1093/carcin/bgs140';
  const seed = {
    [SEED]: {
      DOI: SEED, title: ['RETRACTED AND REPLACED: microRNA involvement in human cancer'], 'container-title': ['Carcinogenesis'],
      ISSN: ['1460-2180', '0143-3334'], issued: { 'date-parts': [[2012, 4, 3]] }, relation: {},
      'updated-by': [RW('10.1093/carcin/bgaf065', [2026, 2, 11], '71247')],
    },
    '10.1093/carcin/bgaf065': {
      DOI: '10.1093/carcin/bgaf065', title: ['Retraction and replacement of: microRNA involvement in human cancer'],
      'update-to': [RW(SEED, [2026, 2, 11], '71247')],
    },
    ['labs:' + SEED]: { DOI: SEED, 'cr-labs-updates': {} },
    // query.bibliographic "microRNA involvement in human cancer", rows 5, recorded without the ISSN
    // filter (the filtered answer, read the same day, has the same first three works).
    search: [
      { DOI: '10.1093/carcin/bgaf065', title: ['Retraction and replacement of: microRNA involvement in human cancer'], 'container-title': ['Carcinogenesis'], ISSN: ['0143-3334', '1460-2180'], issued: { 'date-parts': [[2025, 12, 26]] }, type: 'journal-article', 'update-to': [RW(SEED, [2026, 2, 11], '71247')] },
      { DOI: '10.1093/carcin/bgaf066', title: ['microRNA involvement in human cancer'], 'container-title': ['Carcinogenesis'], ISSN: ['0143-3334', '1460-2180'], issued: { 'date-parts': [[2025, 12, 26]] }, type: 'journal-article' },
      { DOI: SEED, title: ['RETRACTED AND REPLACED: microRNA involvement in human cancer'], 'container-title': ['Carcinogenesis'], ISSN: ['1460-2180', '0143-3334'], issued: { 'date-parts': [[2012, 4, 3]] }, type: 'journal-article' },
      { DOI: '10.5732/cjc.011.10243', title: ['Principles of microRNA involvement in human cancers'], 'container-title': ['Chinese Journal of Cancer'], ISSN: ['1000-467X', '1944-446X'], issued: { 'date-parts': [[2011, 11, 5]] }, type: 'journal-article' },
      { DOI: '10.1016/b978-0-12-822287-4.00005-0', title: ['MicroRNA involvement in invasion and metastasis'], 'container-title': ['MicroRNA in Human Malignancies'], issued: { 'date-parts': [[2022]] }, type: 'book-chapter' },
    ],
  };
  // PubMed esearch for both DOIs gave [41670044, 22491715]; efetch, trimmed to ids and links.
  const seedPubmed = {
    esearch: ['41670044', '22491715'],
    efetch: articleSet(
      article('41670044', '10.1093/carcin/bgaf066', '<CommentsCorrections RefType="UpdateOf"><RefSource>doi: 10.1093/carcin/bgs140</RefSource></CommentsCorrections>'),
      article('22491715', SEED, '<CommentsCorrections RefType="RetractionIn"><RefSource>Carcinogenesis. 2025 Dec 26;47(1):bgaf065. doi: 10.1093/carcin/bgaf065.</RefSource><PMID Version="1">41670045</PMID></CommentsCorrections>'),
    ),
  };

  it('real seed: 10.1093/carcin/bgs140 -> 10.1093/carcin/bgaf066, confirmed by PubMed UpdateOf (one search, two PubMed requests)', async () => {
    serve(seed);
    pubmed(seedPubmed);
    const r = await mod.checkRetraction(SEED);
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI).toBe('10.1093/carcin/bgaf066');
    expect(r.replacement.evidence).toContain('pubmed_reverse_link');
    expect(searches()).toBe(1);
    expect(pubmedCalls()).toHaveLength(2);
    expect(pubmedCalls()[0]).toContain(encodeURIComponent('"10.1093/carcin/bgaf066"[doi]'));
    // The search stays within the original's journal (its ISSNs).
    const searchUrl = String(crossrefGetMock.mock.calls.find((c: any[]) => String(c[0]).startsWith(SEARCH))?.[0]);
    expect(decodeURIComponent(searchUrl)).toContain('filter=issn:1460-2180,issn:0143-3334');
  });

  // 0.12.0 (d-c9290d; owner decision 2026-12-22): PubMed links the republished item to the retraction
  // NOTICE. Real records, Crossref and PubMed, read 2026-12-22 (Labs served 503 that day).
  const LANCET = '10.1016/s0140-6736(17)32752-6';
  const NEW = '10.1016/s0140-6736(17)32908-2';
  const NOTICE = '10.1016/s0140-6736(17)32907-0';
  const lancet = (o: { title?: string; by?: any[] } = {}) => ({
    [LANCET]: {
      DOI: LANCET, title: [o.title ?? 'RETRACTED: Misoprostol drug to be withdrawn from French market'], 'container-title': ['The Lancet'], ISSN: ['0140-6736'],
      issued: { 'date-parts': [[2017, 10]] }, 'updated-by': o.by ?? [RW(NOTICE, [2017, 11, 16], '1')],
    },
    [NOTICE]: { DOI: NOTICE, title: ['Retraction and republication—Misoprostol drug to be withdrawn from French market'], 'update-to': [RW(LANCET, [2017, 11, 16], '1')] },
    ['labs:' + LANCET]: { DOI: LANCET, 'cr-labs-updates': {} },
    search: [{ DOI: NEW, title: ['Misoprostol drug to be withdrawn from French market'], 'container-title': ['The Lancet'], ISSN: ['0140-6736'], issued: { 'date-parts': [[2017, 11]] }, type: 'journal-article' }],
  });
  const lancetPubmed = (link: string) => ({
    esearch: ['29153318', '29115228'],
    efetch: articleSet(
      article('29153318', NEW, `<CommentsCorrections RefType="RepublishedFrom">${link}</CommentsCorrections>`),
      article('29115228', LANCET, `<CommentsCorrections RefType="RetractionIn"><RefSource>Lancet. 2017 Nov 25;390(10110):e41. doi: ${NOTICE}.</RefSource><PMID Version="1">29153317</PMID></CommentsCorrections>`),
    ),
  });
  const byDoi = `<RefSource>Lancet. 2017 Nov 25;390(10110):e41. doi: ${NOTICE}.</RefSource><PMID Version="1">29153317</PMID>`;
  it.each([['its DOI', byDoi], ['its PMID alone (constructed)', '<RefSource>Lancet. 2017</RefSource><PMID Version="1">29153317</PMID>']])(
    'a republished item PubMed links to the retraction notice, by %s, is the replacement', async (_n, link) => {
      serve(lancet());
      pubmed(lancetPubmed(link));
      const r = await mod.checkRetraction(LANCET);
      expect(r.replacement).toMatchObject({ status: 'replaced', replacementDOI: NEW });
      expect(r.replacement.evidence).toContain('pubmed_reverse_link');
    });
  it.each([
    ['Crossref names another notice for this work', { by: [RW('10.1016/s0140-6736(17)99999-9', [2017, 11, 16], '1')] }],
    ['the work is itself a correction', { title: 'Correction: Misoprostol drug to be withdrawn from French market' }],
  ])('constructed (real records): not taken when %s', async (_n, o) => {
    serve({ ...lancet(o as any), '10.1016/s0140-6736(17)99999-9': { DOI: '10.1016/s0140-6736(17)99999-9', title: ['Retraction and republication—Another item'] } });
    pubmed(lancetPubmed(byDoi));
    const r = await mod.checkRetraction(LANCET);
    expect(r.verdict).toBe('flagged');
    expect(r.replacement.replacementDOI).toBeUndefined();
  });

  // Cross-model consult, 2026-12-22. CONSTRUCTED on the real records above.
  it('constructed: a withdrawn correction confirms no replacement', async () => {
    const W = '10.1016/s0140-6736(17)88888-8';
    serve({
      ...lancet({ by: [RW(NOTICE, [2017, 11, 16], '1'), { ...RW(W, [2018, 1, 1], '2'), source: 'publisher' }] }),
      [W]: { DOI: W, title: ['WITHDRAWN: Corrigendum to “Misoprostol drug to be withdrawn from French market”'], 'update-to': [RW(LANCET, [2018, 1, 1], '2')] },
    });
    pubmed(lancetPubmed(`<RefSource>Lancet. 2018. doi: ${W}.</RefSource><PMID Version="1">29159999</PMID>`));
    const r = await mod.checkRetraction(LANCET);
    expect(r.withdrawnCorrections).toHaveLength(1);
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI).toBeUndefined();
  });
  it('constructed: a notice may retract several works, so a note DOI with no title match is not taken through the notice', async () => {
    serve({ ...lancet(), search: [], ['labs:' + LANCET]: labsRR(LANCET, NOTICE, `see https://doi.org/${NEW}`) });
    pubmed(lancetPubmed(byDoi));
    const r = await mod.checkRetraction(LANCET);
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI).toBeUndefined();
  });

  it('control, constructed (real seed, PubMed without the UpdateOf link): the same-title candidate alone is not taken', async () => {
    serve(seed);
    pubmed({ esearch: ['41670044', '22491715'], efetch: articleSet(article('41670044', '10.1093/carcin/bgaf066', ''), article('22491715', SEED, '')) });
    const r = await mod.checkRetraction(SEED);
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI).toBeUndefined();
  });

  it.each([
    ['esearch times out', { esearch: httpError(undefined, 'ECONNABORTED') }, /pubmed esearch: timeout/],
    ['efetch answers 503', { esearch: ['41670044', '22491715'], efetch: httpError(503) }, /pubmed efetch: HTTP 503/],
    ['efetch answers a body that is not PubMed XML', { esearch: ['41670044'], efetch: '<html>busy</html>' }, /pubmed efetch: malformed_response/],
  ])('constructed (real seed): PubMed %s -> no replacement DOI, and detail records the failure', async (_l, p, re) => {
    serve(seed);
    pubmed(p as any);
    const r = await mod.checkRetraction(SEED);
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI).toBeUndefined();
    expect(r.replacement.detail).toMatch(re);
  });

  it('constructed (real seed): the Crossref title search fails -> PubMed is asked for the original alone (consult 2026-12-20), detail records the failure', async () => {
    serve({ ...seed, search: httpError(503) });
    pubmed({ esearch: [] });
    const r = await mod.checkRetraction(SEED);
    expect(r.replacement.replacementDOI).toBeUndefined();
    expect(r.replacement.detail).toMatch(/crossref title search: server_error/);
    expect(pubmedCalls()).toHaveLength(1);
    expect(pubmedCalls()[0]).toContain(encodeURIComponent(`"${SEED}"[doi]`));
  });

  it('real RW 60623: the uncued note "see <link>/dgae847/7953127?redirectedFrom=fulltext" and the title search propose dgae847; PubMed RepublishedFrom confirms it', async () => {
    const O = '10.1210/clinem/dgad397';
    const T = 'Comparison of Cumulative Live Birth Rates Between Progestin and GnRH Analogues in Preimplantation Genetic Testing Cycles';
    const J = { 'container-title': ['The Journal of Clinical Endocrinology &amp; Metabolism'], ISSN: ['0021-972X', '1945-7197'] };
    serve({
      [O]: { DOI: O, title: [`RETRACTED AND REPLACED: ${T}`], ...J, issued: { 'date-parts': [[2023, 7, 14]] }, relation: {}, 'updated-by': [RW('10.1210/clinem/dgae853', [2025, 1, 15], '60623')] },
      '10.1210/clinem/dgae853': { DOI: '10.1210/clinem/dgae853', title: [`Retraction and replacement of: ${T}`], 'update-to': [RW(O, [2025, 1, 15], '60623')] },
      ['labs:' + O]: labsRR(O, '10.1210/clinem/dgae853', 'see https://academic.oup.com/jcem/advance-article-abstract/doi/10.1210/clinem/dgae847/7953127?redirectedFrom=fulltext'),
      search: [
        { DOI: '10.1210/clinem/dgae853', title: [`Retraction and replacement of: ${T}`], ...J, issued: { 'date-parts': [[2025, 1, 15]] }, type: 'journal-article', 'update-to': [RW(O, [2025, 1, 15], '60623')] },
        { DOI: '10.1210/clinem/dgae847', title: [T], ...J, issued: { 'date-parts': [[2025, 1, 15]] }, type: 'journal-article' },
        { DOI: '10.1210/clinem/dgaf147', title: ['Letter to the Editor from Giles et al: “Comparison of Cumulative Live Birth Rates After Progestin or GnRH Analogues in Preimplantation Genetic Testing Cycles”'], ...J, issued: { 'date-parts': [[2025, 4, 11]] }, type: 'journal-article' },
      ],
    });
    pubmed({
      esearch: ['39809304', '37450562'],
      efetch: articleSet(
        article('39809304', '10.1210/clinem/dgae847', '<CommentsCorrections RefType="RepublishedFrom"><RefSource>J Clin Endocrinol Metab. 2023 Dec 21;109(1):217-226. doi: 10.1210/clinem/dgad397.</RefSource><PMID Version="1">37450562</PMID></CommentsCorrections>'),
        article('37450562', O, '<CommentsCorrections RefType="RepublishedIn"><RefSource>J Clin Endocrinol Metab. 2025 Feb 18;110(3):611-623. doi: 10.1210/clinem/dgae847.</RefSource><PMID Version="1">39809304</PMID></CommentsCorrections>'),
      ),
    });
    const r = await mod.checkRetraction(O);
    expect(r.replacement.replacementDOI).toBe('10.1210/clinem/dgae847');
    expect(r.replacement.evidence).toEqual(['title_marker', 'notice_title', 'retraction_watch_reason', 'pubmed_reverse_link']);
    expect(searches()).toBe(1);
    expect(pubmedCalls()).toHaveLength(2);
  });

  it('real RW 73875 (Labs block constructed from the RW CSV note, Labs served `{}` on 2026-12-19): the uncued "see <link>" DOI is confirmed by PubMed RetractedandRepublishedFrom', async () => {
    const O = '10.7326/annals-25-03959';
    const J = { 'container-title': ['Annals of Internal Medicine'], ISSN: ['0003-4819', '1539-3704'] };
    serve({
      [O]: { DOI: O, title: ['The Effect of Fluvoxamine and Metformin for Fatigue in Patients With Long COVID'], ...J, issued: { 'date-parts': [[2026, 5]] }, relation: {}, 'updated-by': [RW('10.7326/annals-26-03050', [2026, 10, 6], '73875')] },
      '10.7326/annals-26-03050': { DOI: '10.7326/annals-26-03050', title: ['Notice of Retraction and Republication: The Effect of Fluvoxamine and Metformin for Fatigue in Patients With Long COVID: An Adaptive Randomized Trial'], 'update-to': [RW(O, [2026, 10, 6], '73875')] },
      ['labs:' + O]: labsRR(O, '10.7326/annals-26-03050', 'see https://www.acpjournals.org/doi/10.7326/ANNALS-26-02144'),
      // The real search (rows 5) found the patient summaries and their notice, no same-title work.
      search: [
        { DOI: '10.7326/annals-26-02144-ps', title: ['Summary for Patients: Fluvoxamine and Metformin for Fatigue in Patients With Long COVID'], ...J, issued: { 'date-parts': [[2026, 11]] }, type: 'journal-article' },
        { DOI: '10.7326/annals-26-03295', title: ['Notice of Retraction and Republication: Summary for Patients: Fluvoxamine and Metformin for Fatigue in Patients with Long COVID'], ...J, issued: { 'date-parts': [[2026, 11]] }, type: 'journal-article' },
      ],
    });
    pubmed({
      esearch: ['42832803', '41911553'],
      efetch: articleSet(
        article('42832803', '10.7326/ANNALS-26-02144', '<CommentsCorrections RefType="RetractedandRepublishedFrom"><RefSource>Ann Intern Med. 2026 May;179(5):621-628. doi: 10.7326/ANNALS-25-03959.</RefSource><PMID Version="1">41911553</PMID></CommentsCorrections>'),
        article('41911553', '10.7326/ANNALS-25-03959', '<CommentsCorrections RefType="RetractedandRepublishedIn"><RefSource>Ann Intern Med. 2026 Nov;179(11):e2602144. doi: 10.7326/ANNALS-26-02144.</RefSource><PMID Version="1">42832803</PMID></CommentsCorrections>'),
      ),
    });
    const r = await mod.checkRetraction(O);
    expect(r.replacement.replacementDOI).toBe('10.7326/ANNALS-26-02144');
    expect(r.replacement.evidence).toContain('pubmed_reverse_link');
    expect(pubmedCalls()).toHaveLength(2);
  });

  it('real trap RW 68153: same-title later work 10.1210/endrev/bnaf034, but PubMed links it only by CommentIn -> no replacement DOI', async () => {
    const O = '10.1210/endrev/bnaf001';
    const T = 'Effects of Maternal Vitamin D Supplementation on Childhood Health';
    const J = { 'container-title': ['Endocrine Reviews'], ISSN: ['0163-769X', '1945-7189'] };
    serve({
      [O]: { DOI: O, title: [T], ...J, issued: { 'date-parts': [[2025, 1, 21]] }, relation: {}, 'updated-by': [RW('10.1210/endrev/bnaf031', [2025, 10, 23], '68153')] },
      '10.1210/endrev/bnaf031': { DOI: '10.1210/endrev/bnaf031', title: [`Retraction and Replacement of: “${T}”`], 'update-to': [RW(O, [2025, 10, 23], '68153')] },
      ['labs:' + O]: labsRR(O, '10.1210/endrev/bnaf031', ''),
      search: [
        { DOI: '10.1210/endrev/bnaf034', title: [T], ...J, issued: { 'date-parts': [[2025, 10, 23]] }, type: 'journal-article' },
        { DOI: O, title: [T], ...J, issued: { 'date-parts': [[2025, 1, 21]] }, type: 'journal-article' },
      ],
    });
    pubmed({
      esearch: ['41129483', '39834161'],
      efetch: articleSet(
        article('41129483', '10.1210/endrev/bnaf034', '<CommentsCorrections RefType="CommentIn"><RefSource>doi: 10.1210/endrev/bnaf001</RefSource></CommentsCorrections>'),
        article('39834161', O, '<CommentsCorrections RefType="RetractionIn"><RefSource>Endocr Rev. 2025 Nov 24;46(6):955. doi: 10.1210/endrev/bnaf031.</RefSource><PMID Version="1">41129464</PMID></CommentsCorrections>'),
      ),
    });
    const r = await mod.checkRetraction(O);
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI).toBeUndefined();
    expect(pubmedCalls()).toHaveLength(2);
  });

  it('real RW 55567 with its notes left out (constructed): the retitled replacement is no same-title work, so no candidate; PubMed is asked for the original alone', async () => {
    const O = '10.1093/infdis/jiae178';
    const T = 'Commentary: Mendelian Randomization for Causal Inference';
    const J = { 'container-title': ['The Journal of Infectious Diseases'], ISSN: ['0022-1899', '1537-6613'] };
    serve({
      [O]: { DOI: O, title: [T], ...J, issued: { 'date-parts': [[2024, 4, 8]] }, relation: {}, 'updated-by': [RW('10.1093/infdis/jiae358', [2024, 8, 6], '55567')] },
      '10.1093/infdis/jiae358': { DOI: '10.1093/infdis/jiae358', title: [`Retraction and replacement of: ${T}`], 'update-to': [RW(O, [2024, 8, 6], '55567')] },
      ['labs:' + O]: labsRR(O, '10.1093/infdis/jiae358', ''),
      search: [
        { DOI: '10.1093/infdis/jiae358', title: [`Retraction and replacement of: ${T}`], ...J, issued: { 'date-parts': [[2024, 8, 6]] }, type: 'journal-article', 'update-to': [RW(O, [2024, 8, 6], '55567')] },
        { DOI: '10.1201/b18084-8', title: ['Assumptions for causal inference'], 'container-title': ['Mendelian Randomization'], issued: { 'date-parts': [[2015, 3, 6]] }, type: 'book-chapter' },
        { DOI: O, title: [T], ...J, issued: { 'date-parts': [[2024, 4, 8]] }, type: 'journal-article' },
        { DOI: '10.1093/ije/dyw327', title: ['Commentary: Mendelian randomization-inspired causal inference in the absence of genetic data'], 'container-title': ['International Journal of Epidemiology'], ISSN: ['0300-5771', '1464-3685'], issued: { 'date-parts': [[2016, 12, 26]] }, type: 'journal-article' },
      ],
    });
    pubmed({ esearch: [] }); // PubMed holding none of it: an answer, so no detail
    const r = await mod.checkRetraction(O);
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI).toBeUndefined();
    expect(r.replacement.detail).toBeUndefined();
    expect(searches()).toBe(1);
    // Since consult 2026-12-20 the original alone is looked up (its record may name the replacement).
    expect(pubmedCalls()).toHaveLength(1);
  });

  it('control, real RW 53169: the cued note "Replaced: .../10.1128/mbio.00175-24" names it; no search and no PubMed request', async () => {
    const O = '10.1128/mbio.01273-23';
    serve({
      [O]: { DOI: O, title: ['The current state of research on influenza antiviral drug development: drugs in clinical trial and licensed drugs'], relation: {}, 'updated-by': [RW('10.1128/mbio.00106-24', [2024, 3, 22], '53169')] },
      '10.1128/mbio.00106-24': { DOI: '10.1128/mbio.00106-24', title: ['Retraction for Li et al.'], 'update-to': [RW(O, [2024, 3, 22], '53169')] },
      ['labs:' + O]: labsRR(O, '10.1128/mbio.00106-24', 'Replaced: https://journals.asm.org/doi/10.1128/mbio.00175-24'),
      '10.1128/mbio.00175-24': { DOI: '10.1128/mbio.00175-24', title: ['Retracted and republished from: “The current state of research on influenza antiviral drug development”'] },
    });
    const r = await mod.checkRetraction(O);
    expect(r.replacement.replacementDOI).toBe('10.1128/mbio.00175-24');
    expect(searches()).toBe(0);
    expect(pubmedCalls()).toHaveLength(0);
  });

  it('constructed: two same-title later works both linked by PubMed -> none is taken', async () => {
    const extra = { DOI: '10.1093/carcin/bgaf067', title: ['microRNA involvement in human cancer'], 'container-title': ['Carcinogenesis'], ISSN: ['0143-3334'], issued: { 'date-parts': [[2026, 1, 2]] }, type: 'journal-article' };
    serve({ ...seed, search: [...(seed.search as any[]), extra] });
    pubmed({
      esearch: ['41670044', '22491715', '1'],
      efetch: articleSet(
        article('41670044', '10.1093/carcin/bgaf066', '<CommentsCorrections RefType="UpdateOf"><RefSource>doi: 10.1093/carcin/bgs140</RefSource></CommentsCorrections>'),
        article('1', '10.1093/carcin/bgaf067', '<CommentsCorrections RefType="UpdateOf"><RefSource>doi: 10.1093/carcin/bgs140</RefSource></CommentsCorrections>'),
        article('22491715', SEED, ''),
      ),
    });
    const r = await mod.checkRetraction(SEED);
    expect(r.replacement.replacementDOI).toBeUndefined();
    expect(r.replacement.detail).toMatch(/more than one candidate/);
  });

  it('control: checkReplacement false makes no search and no PubMed request', async () => {
    serve(seed);
    await mod.checkRetraction(SEED, { checkReplacement: false });
    expect(searches()).toBe(0);
    expect(pubmedCalls()).toHaveLength(0);
  });
});

// ------------------------------------------------------------------ consult 2026-12-20 round 3
describe('PubMed names the replacement on the original itself; a stale source is not dropped', () => {
  // Real, read live 2026-12-20: Retraction Watch 73875. Crossref names the notice; Labs serves `{}`
  // (stale); the replacement's title differs ("Effect of ..." for "The Effect of ..."), so the title
  // search proposes nothing; PubMed's original (41911553) carries RetractedandRepublishedIn.
  const ORIG = '10.7326/annals-25-03959';
  const NOTICE = '10.7326/annals-26-03050';
  const REPL = '10.7326/ANNALS-26-02144';
  const rw = { DOI: NOTICE, type: 'retraction', label: 'Retraction', source: 'retraction-watch',
    updated: { 'date-parts': [[2026, 10, 6]], 'date-time': '2026-10-06T00:00:00Z' }, 'record-id': '73875' };
  const bodies = {
    [ORIG]: { DOI: ORIG, type: 'journal-article', title: ['The Effect of Fluvoxamine and Metformin for Fatigue in Patients With Long COVID'],
      'container-title': ['Annals of Internal Medicine'], ISSN: ['0003-4819', '1539-3704'], issued: { 'date-parts': [[2026, 5]] }, 'updated-by': [rw], relation: {} },
    [NOTICE]: { DOI: NOTICE, type: 'journal-article', title: ['Notice of Retraction and Republication: The Effect of Fluvoxamine and Metformin for Fatigue in Patients With Long COVID: An Adaptive Randomized Trial'],
      'container-title': ['Annals of Internal Medicine'], ISSN: ['0003-4819', '1539-3704'], issued: { 'date-parts': [[2026, 11]] },
      'update-to': [{ ...rw, DOI: ORIG }], relation: {} },
    ['labs:' + ORIG]: { DOI: ORIG, 'cr-labs-updates': {} },
    search: [{ DOI: REPL.toLowerCase(), title: ['Effect of Fluvoxamine and Metformin for Fatigue in Patients With Long COVID'],
      'container-title': ['Annals of Internal Medicine'], ISSN: ['0003-4819', '1539-3704'], issued: { 'date-parts': [[2026, 11]] }, type: 'journal-article' }],
  };
  const link = (type: string, doi: string, pmid: string) =>
    `<CommentsCorrections RefType="${type}"><RefSource>Ann Intern Med. 2026 Nov;179(11):e2602144. doi: ${doi}.</RefSource><PMID Version="1">${pmid}</PMID></CommentsCorrections>`;

  it('real RW 73875: the original\'s RetractedandRepublishedIn names the replacement (was: replaced, no DOI, no detail)', async () => {
    serve(bodies);
    pubmed({ esearch: ['41911553'], efetch: articleSet(article('41911553', '10.7326/ANNALS-25-03959', link('RetractedandRepublishedIn', REPL, '42832803'))) });
    const r = await mod.checkRetraction(ORIG);
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI?.toLowerCase()).toBe(REPL.toLowerCase());
    expect(r.replacement.evidence).toContain('pubmed_reverse_link');
  });

  it('constructed (real 73875, PubMed holds nothing): no DOI, and detail keeps the stale Labs answer', async () => {
    serve(bodies);
    pubmed({ esearch: [] });
    const r = await mod.checkRetraction(ORIG);
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI).toBeUndefined();
    expect(r.replacement.detail).toMatch(/crossref-labs holds no Retraction Watch record/);
  });

  it('constructed: the original\'s link names only the notice -> no replacement (the notice is never it)', async () => {
    serve(bodies);
    pubmed({ esearch: ['41911553'], efetch: articleSet(article('41911553', ORIG, link('RetractedandRepublishedIn', NOTICE, '42832813'))) });
    const r = await mod.checkRetraction(ORIG);
    expect(r.replacement.replacementDOI).toBeUndefined();
  });

  it('constructed: two different republished DOIs on the original -> none, detail says so', async () => {
    serve(bodies);
    pubmed({ esearch: ['41911553'], efetch: articleSet(article('41911553', ORIG,
      link('RetractedandRepublishedIn', REPL, '42832803') + link('RepublishedIn', '10.7326/annals-26-09999', '42832899'))) });
    const r = await mod.checkRetraction(ORIG);
    expect(r.replacement.replacementDOI).toBeUndefined();
    expect(r.replacement.detail).toMatch(/more than one/);
  });
});
