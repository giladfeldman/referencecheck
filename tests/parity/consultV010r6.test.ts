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

// Round-6 findings withdrawn in round 7, each because the fix broke another real case (logged as debt):
// "Gioia SMCL" vs "Gioia, Simone M.C.L." in deduplication (fix misread "Walter van BEEK"; from 0.12.0 a
// further reading, tests/dedup/fourInitialsDedup.test.ts) and
// "Food and Agriculture Organization of the United Nations" (fix joined "Gallup and Lumina Foundation"; from
// 0.12.0 a closed list, tests/parity/andOrganisations.test.ts).
