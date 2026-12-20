/**
 * v0.10.0 consult round 8 (2026-12-18, Sol seat), real-world findings.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const date = (...p: number[]) => ({ 'date-parts': [p] });
const look = async (ref: string, item: any) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [item] } } });
  const o = await lib.findDOIFromReferenceDetailed(ref);
  return o.result ?? o.rejected[0];
};

describe('a four-capital word after a comma is not read as initials (round 9 withdrew the round-8 rule)', () => {
  // Real: "Bibbins-Domingo, NEJM 2010;362:590" (slide citation) for 10.1056/NEJMoa0907355. The round-8
  // rule read NEJM as initials and rejected the right paper. From 0.12.0 (d-1f0c75) "Kerr, AAFS"
  // is read again, except where the four capitals spell the record's journal: fourInitialsComma.test.ts.
  const nejm = { score: 90, type: 'journal-article', DOI: '10.1056/NEJMoa0907355', title: ['Projected Effect of Dietary Salt Reductions on Future Cardiovascular Disease'], 'container-title': ['New England Journal of Medicine'], 'short-container-title': ['N Engl J Med'], volume: '362', issue: '7', page: '590-599', issued: date(2010, 2, 18), published: date(2010, 2, 18), author: [{ family: 'Bibbins-Domingo', given: 'Kirsten' }, { family: 'Chertow', given: 'Glenn M.' }] };
  it('real: "Bibbins-Domingo, NEJM 2010;362:590" has no initial conflict', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [nejm] } } });
    const o = await lib.findDOIFromReferenceDetailed('Bibbins-Domingo, NEJM 2010;362:590');
    const c = o.result ?? o.rejected[0];
    expect(c?.authorCheck).toBe('matched');
    expect((o.flags ?? []).map((f: any) => f.code)).not.toContain('author_initial_conflict');
  });
});

describe('the surname Al is read for the initial check', () => {
  // Real: Taşkın & Al 2019 (10.1108/OIR-07-2018-0217, Umut Al) cited; 10.14782/ipsus.623254 by Arzu AL & Nur ASLAN returned.
  const other = { score: 90, type: 'journal-article', DOI: '10.14782/ipsus.623254', title: ['Transformation of Turkish Security Approach: Turkish – Iraqi Relations'], 'container-title': ['International Journal of Political Science and Urban Studies'], issued: date(2019, 9, 29), published: date(2019, 9, 29), author: [{ family: 'AL', given: 'Arzu' }, { family: 'ASLAN', given: 'Nur' }] };
  it('real: "Taşkın, Z. & Al, U. (2019). Natural language processing ..." against Arzu Al: author not matched', async () => {
    const c = await look('Taşkın, Z. & Al, U. (2019). Natural language processing applications in library and information science. Online Information Review, 43(4), 676-690.', other);
    expect(c?.authorCheck).not.toBe('matched');
  });
  it('control: "Smith, J., et al. (2019)" still drops "al"', () => {
    expect(lib.splitAuthorList('Smith, J., et al.')).toEqual(['Smith, J.']);
  });
});

describe('two organisation acronyms after one comma are two authors', () => {
  it('real (PMC7677351 ref 5, UNICEF-WHO Low Birthweight Estimates 2019): "UNICEF, WHO" is two', () => {
    expect(lib.splitAuthorList('UNICEF, WHO')).toEqual(['UNICEF', 'WHO']);
  });
  it('control: "UN, K." is one', () => {
    expect(lib.splitAuthorList('UN, K.')).toEqual(['UN, K.']);
  });
});
