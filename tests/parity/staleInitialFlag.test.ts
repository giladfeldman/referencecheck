/**
 * d-125539 (consult v0.10.0 round 2, Sonnet): an author_initial_conflict flag describes a rejected
 * candidate. When a later candidate is accepted, its authors agree with the reference, so a "the
 * initial may be a typo" sentence no longer describes the result; the rejected candidate and its
 * reason stay in `rejected`. CONSTRUCTED (the real pair corpus offers one candidate per reference).
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const date = (...p: number[]) => ({ 'date-parts': [p] });
const TEXT = 'Smith, J. A. (2019). Sleep deprivation affects working memory in adults. J Sleep Res, 1, 1-2.';
const record = (doi: string, given: string) => ({
  score: 90, DOI: doi, type: 'journal-article', title: ['Sleep deprivation affects working memory in adults'], 'container-title': ['J Sleep Res'],
  issued: date(2019), published: date(2019), author: [{ family: 'Smith', given }],
});

describe('an initial-conflict flag is kept only while no candidate is accepted', () => {
  it('a rejected Karen Smith, then an accepted John A. Smith: no flag, the rejection kept', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [record('10.5555/karen', 'Karen'), record('10.5555/john', 'John A.')] } } });
    const o = await lib.findDOIFromReferenceDetailed(TEXT);
    expect(o.result?.doi).toBe('10.5555/john');
    expect((o.flags ?? []).map((f: any) => f.code)).not.toContain('author_initial_conflict');
    expect(o.rejected.map((r: any) => r.doi)).toContain('10.5555/karen');
    expect(o.rejected.find((r: any) => r.doi === '10.5555/karen')?.reason).toMatch(/^Initial mismatch: /);
  });
  it('control: only the Karen Smith candidate: rejected and flagged', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [record('10.5555/karen', 'Karen')] } } });
    const o = await lib.findDOIFromReferenceDetailed(TEXT);
    expect(o.result).toBeNull();
    expect((o.flags ?? []).map((f: any) => f.code)).toContain('author_initial_conflict');
  });
});
