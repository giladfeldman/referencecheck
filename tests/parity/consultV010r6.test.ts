/**
 * v0.10.0 consult round 6 (2026-12-18, Sol seat), real-world findings.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const date = (...p: number[]) => ({ 'date-parts': [p] });

describe('a surname that is also a name particle ("Le") is read for the initial check', () => {
  // Real records (Crossref, 2026-12-18): 10.54517/esp.v9i3.2261 by Thanh Thao Le & Trut Thuy Pham;
  // 10.52296/vje.2023.283 by Hao Van Le & Cuong Huu Nguyen. The first cited, the second returned.
  const other = { score: 90, type: 'journal-article', DOI: '10.52296/vje.2023.283', title: ['Integration of Sustainable Development Goals (SDGs) into Institutional Development Strategy: Recommendations for Vietnamese Universities'], 'container-title': ['Vietnam Journal of Education'], issued: date(2023, 9, 30), published: date(2023, 9, 30), author: [{ family: 'Le', given: 'Hao Van' }] };
  it('real: "Le, T. T. (2023). The cultural and educational impact of Nobita ..." against Hao Van Le: author not matched', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [other] } } });
    const o = await lib.findDOIFromReferenceDetailed('Le, T. T. (2023). The cultural and educational impact of Nobita in the Vietnamese context. Environment and Social Psychology, 9(3).');
    const checked = o.result ?? o.rejected[0];
    expect(o.result).toBeNull();
    expect(checked?.authorCheck).not.toBe('matched');
  });
  it('control: "Le, H. V. (2023). Integration of Sustainable Development Goals ..." against Hao Van Le is accepted', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [other] } } });
    const o = await lib.findDOIFromReferenceDetailed('Le, H. V. (2023). Integration of Sustainable Development Goals (SDGs) into Institutional Development Strategy: Recommendations for Vietnamese Universities. Vietnam Journal of Education, 7(3).');
    expect(o.result?.doi).toBe('10.52296/vje.2023.283');
  });
});

describe('splitAuthorList: a run of organisation acronyms after commas', () => {
  it('real (IFPRI 2015 report, references): "EC, IMF, OECD, UN and World Bank" is five authors', () => {
    expect(lib.splitAuthorList('EC, IMF, OECD, UN and World Bank')).toEqual(['EC', 'IMF', 'OECD', 'UN', 'World Bank']);
  });
  it('real (T20 policy brief, references): "IMF, OECD, UN, and World Bank" is four authors', () => {
    expect(lib.splitAuthorList('IMF, OECD, UN, and World Bank')).toEqual(['IMF', 'OECD', 'UN', 'World Bank']);
  });
  it('control: "Smith, EC, Jones, KB" is two', () => {
    expect(lib.splitAuthorList('Smith, EC, Jones, KB')).toEqual(['Smith, EC', 'Jones, KB']);
  });
});

describe('deduplication reads four undotted Vancouver initials like the matcher', () => {
  it('real (10.1016/j.atmosres.2010.08.016): "Gioia SMCL" and "Gioia, Simone M.C.L." score as "Gioia SMC" and "Gioia, Simone M.C."', () => {
    expect(lib.compareAuthors(['Gioia SMCL'], ['Gioia, Simone M.C.L.'])).toBe(lib.compareAuthors(['Gioia SMC'], ['Gioia, Simone M.C.']));
  });
  it('real (same record): "Kerr AAFS" and "Kerr, Américo A.F.S."', () => {
    expect(lib.compareAuthors(['Kerr AAFS'], ['Kerr, Américo A.F.S.'])).toBe(lib.compareAuthors(['Kerr AAF'], ['Kerr, Américo A.F.']));
  });
});

describe('splitAuthorList: one organisation whose name starts "<Word> and"', () => {
  it('real (corporate author, 2023): "Food and Agriculture Organization of the United Nations (FAO)" is one author', () => {
    const name = 'Food and Agriculture Organization of the United Nations (FAO)';
    expect(lib.splitAuthorList(name)).toEqual([name]);
  });
  it('control: "Smith, J. and World Health Organization" is two', () => {
    expect(lib.splitAuthorList('Smith, J. and World Health Organization')).toHaveLength(2);
  });
});
