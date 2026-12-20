/**
 * A Europe PMC page that holds fewer hits than Europe PMC counted is no answer (d-03e018,
 * consult 2026-12-10 v0.7.0 round 1, Sol 7).
 *
 * Both Europe PMC readers search by DOI and read one page: the expression-of-concern check
 * (pageSize 5) and the abstract source (default page). When `hitCount` says more records exist
 * than were read and none of the read ones answers, the answer may be on the next page, so the
 * check reports it could not tell instead of "clean" / "not found".
 *
 * Constructed shapes: Europe PMC served 503 on 2026-12-20 and no real DOI with more DOI-scoped
 * records than one page was found; the recorded responses (tests/fixtures/europepmc/) carry
 * `hitCount`, which is what this reads. Watched failing first on 1579d3b.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { withIdentity } from '../abstract/_identity.js';

const crossrefGetMock = jest.fn<any>();
const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  return { default: { get: axiosGetMock, isAxiosError }, isAxiosError };
});
jest.unstable_mockModule('../../src/http/crossref.js', () => ({ crossrefGet: crossrefGetMock }));

const { checkReferenceForEOCDetailed } = await import('../../src/expressionOfConcern/expressionOfConcernService.js');
const { fetchAbstract } = await import('../../src/abstract/index.js');

const fixture = (rel: string) => JSON.parse(readFileSync(`tests/fixtures/${rel}`, 'utf8'));
const DOI = '10.1038/nature12373';
const ref = { id: 'r', raw_text: 'x', doi: DOI } as any;
const hit = (extra: Record<string, unknown> = {}) => ({ doi: DOI, pmid: '1', ...extra });
const page = (hitCount: number, result: unknown[]) => ({ hitCount, resultList: { result } });

beforeEach(() => {
  crossrefGetMock.mockReset();
  axiosGetMock.mockReset();
  crossrefGetMock.mockResolvedValue({ status: 200, data: fixture('crossref/not-retracted.json') });
});

const epmc = async (data: unknown) => {
  axiosGetMock.mockResolvedValue({ status: 200, data });
  const r = await checkReferenceForEOCDetailed(ref);
  if (r.issues.some((i: any) => i.metadata?.source === 'PubMed')) return { status: 'issue' };
  if (r.sourcesUnavailable.some((u: any) => u.source === 'PubMed')) return { status: 'unavailable' };
  return r.sourcesChecked.includes('PubMed') ? { status: 'clean' } : { status: 'missing' };
};

describe('expression of concern: Europe PMC page shorter than hitCount', () => {
  it('constructed: hitCount 7, five read, none with a concern -> could not check, not clean', async () => {
    const s = await epmc(page(7, [hit(), hit(), hit(), hit(), hit()]));
    expect(s?.status).toBe('unavailable');
  });
  it('constructed: hitCount 3, empty list -> could not check', async () => {
    const s = await epmc(page(3, []));
    expect(s?.status).toBe('unavailable');
  });
  it('control: hitCount equals the hits read -> clean', async () => {
    const s = await epmc(page(1, [hit()]));
    expect(s?.status).toBe('clean');
  });
  it('control: a concern found on the page is reported even when more hits exist', async () => {
    const s = await epmc(page(9, [hit({ commentCorrectionList: { commentCorrection: [{ type: 'Expression of concern in', id: '2', source: 'MED' }] } })]));
    expect(s?.status).toBe('issue');
  });
});

describe('abstract: Europe PMC page shorter than hitCount', () => {
  const get = (epmcBody: unknown) => (async (url: string) => {
    if (url.includes('ebi.ac.uk')) return withIdentity(url, epmcBody);
    return null;
  }) as any;
  const attempt = async (body: unknown) => {
    const r = await fetchAbstract(DOI, { httpGet: get(body), sources: ['europepmc'] } as any);
    return { r, a: r.attempts.find((x: any) => x.source === 'europepmc') };
  };
  it('constructed: hitCount 30, 25 read, none with an abstract -> source error, not not_found', async () => {
    const { r, a } = await attempt(page(30, Array.from({ length: 25 }, () => ({}))));
    expect(r.status).not.toBe('not_found');
    expect(a?.outcome).toBe('error');
  });
  it('constructed: hitCount 2, empty list -> source error', async () => {
    const { r } = await attempt(page(2, []));
    expect(r.status).not.toBe('not_found');
  });
  it('control: hitCount 0, empty list -> not_found', async () => {
    const { r } = await attempt(page(0, []));
    expect(r.status).toBe('not_found');
  });
});
