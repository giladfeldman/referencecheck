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

describe('four initials after a comma are read for the initial check', () => {
  // Real: "Kerr, AAFS (1998)" in the US EPA HERO database (reference 1712150); record 10.1207/s15327957pspr0203_4 by Norbert L. Kerr.
  const kerr = { score: 90, type: 'journal-article', DOI: '10.1207/s15327957pspr0203_4', title: ['HARKing: Hypothesizing After the Results are Known'], 'container-title': ['Personality and Social Psychology Review'], issued: date(1998, 8), published: date(1998, 8), author: [{ family: 'Kerr', given: 'Norbert L.' }] };
  it('real: "Kerr, AAFS (1998). Sources of atmospheric aerosol ..." against Norbert L. Kerr: author not matched', async () => {
    const c = await look('Kerr, AAFS (1998). Sources of atmospheric aerosol impacting the Serra do Mar sierra, in Cubatao, Brazil.', kerr);
    expect(c?.authorCheck).not.toBe('matched');
  });
  it('control: "Kerr, NL (1998). HARKing ..." is accepted', async () => {
    const c = await look('Kerr, NL (1998). HARKing: Hypothesizing after the results are known. Personality and Social Psychology Review, 2(3), 196-217.', kerr);
    expect(c?.accepted ?? c?.doi).toBeTruthy();
    expect(c?.authorCheck).toBe('matched');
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
