/**
 * d-0d6bea (consult 2026-12-09 v0.5.0 round 3, Sol), measured on live Crossref 2026-12-20.
 *
 * Crossref files some preprints as journal articles: Copernicus discussion papers and SSRN
 * papers carry `is-preprint-of` naming the published article, and that article's `has-preprint`
 * names them back. Of 200 journal articles with `is-preprint-of` (Crossref filter, 2026-12-20),
 * 192 name themselves, 1 is empty and 7 name another DOI, every one of the 7 confirmed by the
 * target's `has-preprint`. Bodies below keep the real DOIs and relations (other fields trimmed).
 *
 * (A) A record not typed preprint whose is-preprint-of names ANOTHER DOI is a preprint when the
 *     target's has-preprint names it back; a self-reference is nothing.
 * (B) A known-server preprint (SSRN by its prefix) reports the published version its record
 *     names; before, that record was never read.
 * Watched failing first on 1579d3b.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const crossrefGetMock = jest.fn<any>();
const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  return { default: { get: axiosGetMock, head: axiosGetMock, isAxiosError }, isAxiosError };
});
jest.unstable_mockModule('../../src/http/crossref.js', () => ({ crossrefGet: crossrefGetMock }));
const { checkReferenceForPreprintDetailed } = await import('../../src/preprint/preprintDetectionService.js');

const rel = (dois: string[]) => dois.map((id) => ({ 'id-type': 'doi', id, 'asserted-by': 'subject' }));
const RECORDS: Record<string, any> = {
  '10.5194/bg-2018-291': { DOI: '10.5194/bg-2018-291', type: 'journal-article', relation: { 'is-preprint-of': rel(['10.5194/bg-16-1817-2019']) } },
  '10.5194/bg-16-1817-2019': { DOI: '10.5194/bg-16-1817-2019', type: 'journal-article', relation: { 'has-preprint': rel(['10.5194/bg-2018-291']) } },
  '10.2139/ssrn.4259790': { DOI: '10.2139/ssrn.4259790', type: 'journal-article', relation: { 'is-preprint-of': rel(['10.7554/eLife.90943']) } },
  '10.47649/vau.25.v77.i2.05': { DOI: '10.47649/vau.25.v77.i2.05', type: 'journal-article', relation: { 'is-preprint-of': rel(['10.47649/vau.25.v77.i2.05']) } },
  // constructed: the target does not name the source back
  '10.5194/xx-2018-1': { DOI: '10.5194/xx-2018-1', type: 'journal-article', relation: { 'is-preprint-of': rel(['10.5194/xx-1-1-2019']) } },
  '10.5194/xx-1-1-2019': { DOI: '10.5194/xx-1-1-2019', type: 'journal-article', relation: {} },
};
const ref = (doi: string) => ({ id: 'r', raw_text: 'x', doi }) as any;

beforeEach(() => {
  crossrefGetMock.mockReset();
  axiosGetMock.mockReset();
  axiosGetMock.mockRejectedValue(Object.assign(new Error('unrouted'), { isAxiosError: true, response: { status: 503 } }));
  crossrefGetMock.mockImplementation(async (url: string) => {
    const doi = decodeURIComponent(url.split('/works/')[1].split('?')[0]).toLowerCase();
    const body = Object.entries(RECORDS).find(([k]) => k.toLowerCase() === doi)?.[1];
    if (body === 'fail') throw Object.assign(new Error('x'), { isAxiosError: true, response: { status: 503 } });
    if (!body) throw Object.assign(new Error('nf'), { isAxiosError: true, response: { status: 404 } });
    return { status: 200, data: { message: body } };
  });
});

describe('(A) a journal article that is a preprint by its two-sided relation', () => {
  it('real 10.5194/bg-2018-291 (Copernicus discussion paper): IS_PREPRINT, published 10.5194/bg-16-1817-2019', async () => {
    const r = await checkReferenceForPreprintDetailed(ref('10.5194/bg-2018-291'));
    expect(r.issues.map((i: any) => i.code)).toEqual(['IS_PREPRINT']);
    expect(r.issues[0].metadata?.publishedDOI).toBe('10.5194/bg-16-1817-2019');
    expect(r.complete).toBe(true);
  });
  it('real control 10.47649/vau.25.v77.i2.05: is-preprint-of names itself -> nothing', async () => {
    const r = await checkReferenceForPreprintDetailed(ref('10.47649/vau.25.v77.i2.05'));
    expect(r.issues).toEqual([]);
    expect(r.complete).toBe(true);
  });
  it('constructed: the target does not name it back -> nothing reported', async () => {
    const r = await checkReferenceForPreprintDetailed(ref('10.5194/xx-2018-1'));
    expect(r.issues).toEqual([]);
  });
  it('constructed: the target cannot be read -> could not tell, not clean', async () => {
    RECORDS['10.5194/xx-1-1-2019'] = 'fail';
    const r = await checkReferenceForPreprintDetailed(ref('10.5194/xx-2018-1'));
    expect(r.issues).toEqual([]);
    expect(r.complete).toBe(false);
    RECORDS['10.5194/xx-1-1-2019'] = { DOI: '10.5194/xx-1-1-2019', type: 'journal-article', relation: {} };
  });
});

describe('(B) a known-server preprint reports the published version its record names', () => {
  it('real 10.2139/ssrn.4259790 (SSRN): published 10.7554/eLife.90943', async () => {
    const r = await checkReferenceForPreprintDetailed(ref('10.2139/ssrn.4259790'));
    expect(r.issues[0]?.code).toBe('IS_PREPRINT');
    expect(r.issues[0]?.metadata?.preprintServer).toBe('SSRN');
    expect(String(r.issues[0]?.metadata?.publishedDOI).toLowerCase()).toBe('10.7554/elife.90943');
  });
});
