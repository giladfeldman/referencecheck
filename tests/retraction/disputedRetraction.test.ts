/**
 * d-968010 (0.13.0, owner decision 2026-12-22): when Crossref's only retraction entry is a withdrawn
 * CORRECTION of the work and PubMed marks the work itself retracted, the sources disagree, and the
 * verdict is `disputed`. Real records, read 2026-12-22 and trimmed to the fields read:
 * 10.1016/j.jhazmat.2023.133313 (PMID 38147745), 10.1016/j.jtbi.2012.01.003 (not marked).
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const crossrefGetMock = jest.fn<any>();
const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  return { default: { get: axiosGetMock, head: jest.fn(), isAxiosError }, isAxiosError };
});
jest.unstable_mockModule('../../src/http/crossref.js', () => ({ crossrefGet: crossrefGetMock }));
const { checkRetraction, checkRetractionDetailed } = await import('../../src/retraction/retractionChecker.js');

const WORK = '10.1016/j.jhazmat.2023.133313';
const NOTICE = '10.1016/j.jhazmat.2026.143587';
const PLAIN = '10.1016/j.jtbi.2012.01.003';
const PLAIN_NOTICE = '10.1016/j.jtbi.2012.02.001';
const TITLE = 'Ambient fine particulate matter constituents and semen quality among adult men in China';
const entry = (DOI: string) => ({ DOI, type: 'retraction', source: 'publisher', label: 'Retraction', updated: { 'date-parts': [[2026, 11, 1]] } });
let records: Record<string, any>;
let pubmed: Record<string, string>;
let failAt: string | undefined;

const article = (pmid: string, doi: string, types: string, links = '') =>
  `<PubmedArticle><MedlineCitation Status="MEDLINE"><PMID Version="1">${pmid}</PMID><Article><PublicationTypeList>${types}</PublicationTypeList></Article>` +
  `<CommentsCorrectionsList>${links}</CommentsCorrectionsList></MedlineCitation>` +
  `<PubmedData><ArticleIdList><ArticleId IdType="doi">${doi}</ArticleId></ArticleIdList></PubmedData></PubmedArticle>`;
const JOURNAL = '<PublicationType UI="D016428">Journal Article</PublicationType>';
const RETRACTED = '<PublicationType UI="D016441">Retracted Publication</PublicationType>';
const LINKS =
  '<CommentsCorrections RefType="ErratumIn"><RefSource>J Hazard Mater. 2026 Feb 15;504:141406. doi: 10.1016/j.jhazmat.2026.141406.</RefSource><PMID Version="1">41680034</PMID></CommentsCorrections>' +
  '<CommentsCorrections RefType="RetractionIn"><RefSource>J Hazard Mater. 2026 Nov 1;518:143587. doi: 10.1016/j.jhazmat.2026.143587.</RefSource><PMID Version="1">42772980</PMID></CommentsCorrections>';

beforeEach(() => {
  failAt = undefined;
  records = {
    [WORK]: { DOI: WORK, title: [TITLE], issued: { 'date-parts': [[2024, 3]] }, 'updated-by': [entry(NOTICE)] },
    [NOTICE]: { DOI: NOTICE, title: [`WITHDRAWN: Corrigendum to “${TITLE}” [J. Hazard. Mater. 465 (2024) 133313]`] },
    [PLAIN]: { DOI: PLAIN, title: ['Improved haplotype assembly using Xor genotypes'], 'updated-by': [entry(PLAIN_NOTICE)] },
    [PLAIN_NOTICE]: { DOI: PLAIN_NOTICE, title: ['RETRACTED: Corrigendum to “Improved haplotype assembly using Xor genotypes” [J. Theor. Biol. 298 (2012) 122–130]'] },
  };
  pubmed = { '38147745': article('38147745', WORK, JOURNAL + RETRACTED, LINKS), '22265900': article('22265900', PLAIN, JOURNAL) };
  crossrefGetMock.mockReset();
  crossrefGetMock.mockImplementation(async (url: string) => {
    const message = records[decodeURIComponent(url.split('/works/')[1])];
    if (!message) throw Object.assign(new Error('404'), { response: { status: 404, data: 'Resource not found.' } });
    return { status: 200, data: { message: JSON.parse(JSON.stringify(message)) } };
  });
  axiosGetMock.mockReset();
  axiosGetMock.mockImplementation(async (url: string) => {
    if (failAt && url.includes(failAt)) throw Object.assign(new Error('429'), { response: { status: 429 } });
    if (url.includes('esearch.fcgi')) {
      const term = decodeURIComponent(url).toLowerCase();
      return { status: 200, data: { esearchresult: { idlist: Object.keys(pubmed).filter((p) => term.includes(`"${/IdType="doi">([^<]*)</.exec(pubmed[p])![1]}"`)) } } };
    }
    if (url.includes('efetch.fcgi')) {
      const ids = /[?&]id=([^&]*)/.exec(url)![1].split(',');
      return { status: 200, data: `<PubmedArticleSet>${ids.map((i) => pubmed[i]).join('')}</PubmedArticleSet>` };
    }
    throw new Error(`unexpected ${url}`);
  });
});
const pubmedCalls = () => axiosGetMock.mock.calls.filter((c: any[]) => String(c[0]).includes('eutils'));

describe('disputed: Crossref lists only a withdrawn correction, PubMed marks the work retracted', () => {
  it('10.1016/j.jhazmat.2023.133313 is disputed, not clean, and not flagged', async () => {
    const r = await checkRetraction(WORK);
    expect(r).toMatchObject({ verdict: 'disputed', isRetracted: false, checked: true, source: 'crossref' });
    expect(r.pubmedCheck).toEqual({ status: 'marked_retracted', pmid: '38147745', noticeDOI: NOTICE, noticePMID: '42772980' });
    expect(r.withdrawnCorrections).toHaveLength(1);
    expect(r.timing).toBeUndefined();
    expect(r.retractionType).toBeUndefined();
    expect(pubmedCalls()).toHaveLength(2);
  });
  it('the RetractionIn link alone also marks it (constructed: the type removed)', async () => {
    pubmed['38147745'] = article('38147745', WORK, JOURNAL, LINKS);
    expect((await checkRetraction(WORK)).verdict).toBe('disputed');
  });
  it('control: PubMed holds the work and does not mark it (10.1016/j.jtbi.2012.01.003)', async () => {
    const r = await checkRetraction(PLAIN);
    expect(r.verdict).toBe('clean');
    expect(r.pubmedCheck).toEqual({ status: 'not_marked', pmid: '22265900' });
  });
  it('PubMed holds no record of the work', async () => {
    pubmed = {};
    const r = await checkRetraction(WORK);
    expect(r.verdict).toBe('clean');
    expect(r.pubmedCheck).toEqual({ status: 'no_record' });
  });
  it('a PubMed record of another DOI says nothing (constructed)', async () => {
    axiosGetMock.mockImplementation(async (url: string) => url.includes('esearch')
      ? { status: 200, data: { esearchresult: { idlist: ['1'] } } }
      : { status: 200, data: `<PubmedArticleSet>${article('1', '10.1016/j.other.2020.1', RETRACTED)}</PubmedArticleSet>` });
    expect((await checkRetraction(WORK)).pubmedCheck).toEqual({ status: 'no_record' });
  });
  for (const step of ['esearch', 'efetch']) {
    it(`PubMed gives no answer at ${step}: said so, never read as "not marked"`, async () => {
      failAt = step;
      const { retraction: r, complete } = await checkRetractionDetailed(WORK);
      expect(r.pubmedCheck).toEqual({ status: 'could_not_check', detail: `pubmed ${step}: HTTP 429` });
      expect(r).toMatchObject({ verdict: 'could_not_check', checked: false, isRetracted: false });
      expect(r.sourcesUnavailable).toEqual([{ source: 'pubmed', reason: 'rate_limited', detail: `pubmed ${step}: HTTP 429` }]);
      expect(complete).toBe(false);
    });
  }
  it('an unreadable PubMed answer is no answer (constructed)', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: '<html>' });
    expect((await checkRetraction(WORK)).pubmedCheck?.status).toBe('could_not_check');
  });
  it('PubMed finds the work but returns no readable record: no answer (constructed)', async () => {
    axiosGetMock.mockImplementation(async (url: string) => url.includes('esearch')
      ? { status: 200, data: { esearchresult: { idlist: ['38147745'] } } }
      : { status: 200, data: '<PubmedArticleSet></PubmedArticleSet>' });
    expect(await checkRetraction(WORK)).toMatchObject({ verdict: 'could_not_check', pubmedCheck: { status: 'could_not_check', detail: 'pubmed efetch: malformed_response' } });
  });
  it('control: a work with no withdrawn correction costs no PubMed request', async () => {
    delete records[WORK]['updated-by'];
    const r = await checkRetraction(WORK);
    expect(r.verdict).toBe('clean');
    expect(r.pubmedCheck).toBeUndefined();
    expect(pubmedCalls()).toHaveLength(0);
  });
  it('control: a real retraction notice beside the withdrawn correction flags the work, with no PubMed question (constructed)', async () => {
    records[WORK]['updated-by'].push(entry('10.1016/j.real.2026.1'));
    records['10.1016/j.real.2026.1'] = { DOI: '10.1016/j.real.2026.1', title: [`Retraction notice to “${TITLE}”`] };
    const r = await checkRetraction(WORK, { checkReplacement: false });
    expect(r.verdict).toBe('flagged');
    expect(r.pubmedCheck).toBeUndefined();
  });
});
