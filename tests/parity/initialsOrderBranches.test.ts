/**
 * d-4bf584 (v0.10.0 /release review): each place initialConflicts stops for an entry whose order
 * it cannot read is reached end to end, and counted in initialsNotRead.order. Probing them found a
 * real gap: "et" (of "et al.") and "and" were read as a written-out word running the entry on, so
 * "Smith J et al." and "J. Smith and K. Lee" were never compared and a record by Karen Smith was
 * accepted (owner decision 2026-12-18: reject any initial conflict). Shapes are CONSTRUCTED except
 * the Nosek reference, a real pair (reference 14 of 10.1098/rsos.250908 against 10.1146/annurev-
 * psych-020821-114157, whose first author is Brian A. Nosek).
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const TAIL = ' (2019). Sleep deprivation affects working memory in adults. J Sleep Res, 1, 1-2.';
const KAREN = [{ family: 'Smith', given: 'Karen' }, { family: 'Lee', given: 'Kate' }];
const look = async (text: string, author: any[], title = 'Sleep deprivation affects working memory in adults', year = 2019, extra: any = { 'container-title': ['J Sleep Res'] }) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [{ score: 90, DOI: '10.5555/x', type: 'journal-article', title: [title], issued: { 'date-parts': [[year]] }, published: { 'date-parts': [[year]] }, author, ...extra }] } } });
  const o = await lib.findDOIFromReferenceDetailed(text);
  return { accepted: o.result !== null, order: o.initialsNotRead?.order ?? 0, codes: (o.flags ?? []).map((f: any) => f.code) };
};

describe('"et al." and "and" end an author entry', () => {
  it.each([
    ['Smith J et al.' + TAIL],
    ['J. Smith et al.' + TAIL],
    ['J. Smith and K. Lee' + TAIL],
    ['Lee K and Smith J' + TAIL],
  ])('%s against Karen Smith: rejected and flagged', async (text) => {
    const r = await look(text, KAREN);
    expect(r.accepted).toBe(false);
    expect(r.codes).toContain('author_initial_conflict');
    expect(r.order).toBe(0);
  });
  it('real: "Nosek BA et al. 2022 ..." against Brian A. Nosek: compared, agrees, accepted', async () => {
    const r = await look('Nosek BA et al. 2022 Replicability, robustness, and reproducibility in psychological science. Annu. Rev. Psychol. 73, 719–748.', [
      { family: 'Nosek', given: 'Brian A.' }, { family: 'Hardwicke', given: 'Tom E.' }, { family: 'Moshontz', given: 'Hannah' },
    ], 'Replicability, Robustness, and Reproducibility in Psychological Science', 2022, { 'container-title': ['Annual Review of Psychology'], volume: '73', page: '719-748' });
    expect(r.accepted).toBe(true);
    expect(r.order).toBe(0);
  });
});

describe('each order stop is reached and counted', () => {
  it('given first, a written-out word before the initials ("J. Michael Smith"): not compared, counted', async () => {
    const r = await look('J. Michael Smith and K. Jones' + TAIL, [{ family: 'Smith', given: 'J. Michael' }, { family: 'Jones', given: 'Kate' }]);
    expect(r.accepted).toBe(true);
    expect(r.order).toBeGreaterThan(0);
  });
  it('family first, a written-out word after the initials ("Smith J Sleep"): not compared, counted', async () => {
    const r = await look('Lee K, Smith J Sleep' + TAIL, KAREN);
    expect(r.accepted).toBe(true);
    expect(r.order).toBe(1);
  });
  it('family first, a word before the surname in the entry ("Van Smith J"): counted', async () => {
    const r = await look('Van Smith J, Lee K' + TAIL, KAREN);
    expect(r.order).toBe(1);
  });
});
