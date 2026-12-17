/**
 * v0.9.0 consult round 1 (real records and published citation styles).
 * - Grouped entries after a list number ("21. (a)", ACS "(12) (a)") and Wiley's bare "a) ... b)"
 *   labels; a later sub-entry is listed in `otherSubEntries`, never dropped silently.
 * - The title-less volume/page rule: JHEP reuses article 82 in issues 3 and 11 of volume 2019
 *   (10.1007/JHEP03(2019)082, 10.1007/JHEP11(2019)082; Crossref article-number "82"); the rule
 *   compares a written issue, needs the journal named, and does not apply to a titled reference.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');
const look = async (text: string, items: any[]) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items } } });
  return lib.findDOIFromReferenceDetailed(text);
};
const date = (y: number, m: number) => ({ 'date-parts': [[y, m]] });

const perdewWang = {
  DOI: '10.1103/PhysRevB.45.13244', score: 90, type: 'journal-article', title: ['Accurate and simple analytic representation of the electron-gas correlation energy'],
  'container-title': ['Physical Review B'], 'short-container-title': ['Phys. Rev. B'], volume: '45', issue: '23', page: '13244-13249',
  author: [{ given: 'John P.', family: 'Perdew' }, { given: 'Yue', family: 'Wang' }], issued: date(1992, 6), published: date(1992, 6),
};
const becke = {
  DOI: '10.1063/1.464913', score: 90, type: 'journal-article', title: ['Density-functional thermochemistry. III. The role of exact exchange'],
  'container-title': ['The Journal of Chemical Physics'], volume: '98', issue: '7', page: '5648-5652',
  author: [{ given: 'Axel D.', family: 'Becke' }], issued: date(1993, 4), published: date(1993, 4),
};
const jhep = (issue: string, doi: string, title: string) => ({
  DOI: doi, score: 90, type: 'journal-article', title: [title], 'container-title': ['Journal of High Energy Physics'],
  'short-container-title': ['J. High Energ. Phys.'], volume: '2019', issue, 'article-number': '82',
  author: [{ name: 'The CMS collaboration' }, { given: 'A. M.', family: 'Sirunyan' }, { given: 'A.', family: 'Tumasyan' }],
  issued: date(2019, Number(issue)), published: date(2019, Number(issue)),
});
const jhep3 = jhep('3', '10.1007/JHEP03(2019)082', 'Search for top quark partners with charge 5/3 in the same-sign dilepton and single-lepton final states in proton-proton collisions at √s = 13 TeV');
const jhep11 = jhep('11', '10.1007/JHEP11(2019)082', 'Search for the production of four top quarks in the single-lepton and opposite-sign dilepton final states in proton-proton collisions at √s = 13 TeV');

describe('grouped entries (consult round 1)', () => {
  it('"21. (a) ...; (b) ..." (Fournier and Boroukhovskaia 2004, ref. 21): (a) found, (b) listed', async () => {
    const o = await look('21. (a) Perdew JP, Wang Y (1992) Phys Rev B 45: 13244; (b) Perdew JP, Chevary JA, Vosko SH, Jackson KA, Pederson MR, Singh DJ, Fiolhais C (1992) Phys Rev B 46: 6671', [perdewWang]);
    expect(o.result?.doi).toBe('10.1103/PhysRevB.45.13244');
    expect(o.otherSubEntries).toEqual(['Perdew JP, Chevary JA, Vosko SH, Jackson KA, Pederson MR, Singh DJ, Fiolhais C (1992) Phys Rev B 46: 6671']);
  });
  it('ACS "(12) (a) Becke ... (b) Lee ...": (a) found, (b) listed', async () => {
    const o = await look('(12) (a) Becke, A. D. J. Chem. Phys. 1993, 98, 5648. (b) Lee, C.; Yang, W.; Parr, R. G. Phys. Rev. B 1988, 37, 785.', [becke]);
    expect(o.result?.doi).toBe('10.1063/1.464913');
    expect(o.otherSubEntries).toEqual(['Lee, C.; Yang, W.; Parr, R. G. Phys. Rev. B 1988, 37, 785.']);
  });
  it('Wiley bare labels "a) ...; b) ...": (a) found, (b) listed', async () => {
    const o = await look('a) A. D. Becke, J. Chem. Phys. 1993, 98, 5648; b) C. Lee, W. Yang, R. G. Parr, Phys. Rev. B 1988, 37, 785.', [becke]);
    expect(o.result?.doi).toBe('10.1063/1.464913');
    expect(o.otherSubEntries).toEqual(['C. Lee, W. Yang, R. G. Parr, Phys. Rev. B 1988, 37, 785.']);
  });
  it('the erratum in (b) is listed too', async () => {
    const o = await look('(a) Perdew JP, Wang Y (1992) Phys Rev B 45: 13244; (b) Erratum (1993) Phys Rev B 48: 4978', [perdewWang]);
    expect(o.otherSubEntries).toEqual(['Erratum (1993) Phys Rev B 48: 4978']);
  });
  it('control: a reference that is not grouped has no otherSubEntries', async () => {
    const o = await look('Perdew JP, Wang Y (1992) Accurate and simple analytic representation of the electron-gas correlation energy. Phys Rev B 45: 13244', [perdewWang]);
    expect(o.result?.doi).toBe('10.1103/PhysRevB.45.13244');
    expect(o.otherSubEntries).toBeUndefined();
  });
  it('control: "(b)" inside a title does not split an ungrouped reference', () => {
    expect(lib.subEntries('Smith, J. (2019). Effects of (a) priming and (b) framing on choice. Journal of Things, 3, 1-10.')).toBeNull();
  });
});

describe('the title-less volume/page rule (consult round 1)', () => {
  const ref = 'Sirunyan AM et al. (2019) J High Energy Phys 2019(3): 082';
  it('JHEP issue 3 cited, issue 11 offered first: issue 11 rejected, issue 3 found', async () => {
    const o = await look(ref, [jhep11, jhep3]);
    expect(o.result?.doi).toBe('10.1007/JHEP03(2019)082');
  });
  it('JHEP issue 3 cited, only issue 11 offered: no DOI', async () => {
    const o = await look(ref, [jhep11]);
    expect(o.result).toBeNull();
  });
  it('JHEP acronym and a zero-padded article number: found', async () => {
    const o = await look('Sirunyan AM, Tumasyan A et al. (2019) JHEP 2019(3), 082', [jhep11, jhep3]);
    expect(o.result?.doi).toBe('10.1007/JHEP03(2019)082');
  });
  it('a reference with a title of its own is not accepted on volume and page', async () => {
    const o = await look('Perdew JP, Wang Y (1992) Magnetic ordering in transition metal oxides. Phys Rev B 45: 13244', [perdewWang]);
    expect(o.result).toBeNull();
  });
  it('a reference naming another journal is not accepted on volume and page', async () => {
    const o = await look('Perdew JP, Wang Y (1992) J Chem Phys 45: 13244', [perdewWang]);
    expect(o.result).toBeNull();
  });
});
