/**
 * v0.9.0 consult round 2: real citation forms the round-1 title-less rule rejected, and notice,
 * part and sub-entry members still missing. Each case is a published form or a real record.
 */
import { describe, it, expect, jest } from '@jest/globals';
import * as notices from '../../src/util/notices.js';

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
const people = (...names: string[]) => names.map((n) => { const [family, given] = n.split(','); return { family, given }; });

const pbe = { DOI: '10.1103/PhysRevLett.77.3865', score: 90, type: 'journal-article', title: ['Generalized Gradient Approximation Made Simple'],
  'container-title': ['Physical Review Letters'], 'short-container-title': ['Phys. Rev. Lett.'], volume: '77', issue: '18', page: '3865-3868',
  author: people('Perdew,John P.', 'Burke,Kieron', 'Ernzerhof,Matthias'), issued: date(1996, 10), published: date(1996, 10) };
const pw92 = { DOI: '10.1103/PhysRevB.45.13244', score: 90, type: 'journal-article', title: ['Accurate and simple analytic representation of the electron-gas correlation energy'],
  'container-title': ['Physical Review B'], 'short-container-title': ['Phys. Rev. B'], volume: '45', issue: '23', page: '13244-13249',
  author: people('Perdew,John P.', 'Wang,Yue'), issued: date(1992, 6), published: date(1992, 6) };
const pw91 = { DOI: '10.1103/PhysRevB.46.6671', score: 90, type: 'journal-article', title: ['Atoms, molecules, solids, and surfaces: Applications of the generalized gradient approximation for exchange and correlation'],
  'container-title': ['Physical Review B'], 'short-container-title': ['Phys. Rev. B'], volume: '46', issue: '11', page: '6671-6687',
  author: people('Perdew,John P.', 'Chevary,J. A.', 'Vosko,S. H.', 'Jackson,Koblar A.', 'Pederson,Mark R.', 'Singh,D. J.', 'Fiolhais,Carlos'), issued: date(1992, 9), published: date(1992, 9) };
const almeida = { DOI: '10.1103/PhysRevB.66.075115', score: 90, type: 'journal-article', title: ['Exchange-correlation energy of a jellium surface'],
  'container-title': ['Physical Review B'], 'short-container-title': ['Phys. Rev. B'], volume: '66', issue: '7', 'article-number': '075115',
  author: people('Almeida,Luís M.', 'Perdew,John P.', 'Fiolhais,Carlos'), issued: date(2002, 8), published: date(2002, 8) };
const jhep = (issue: string, doi: string, title: string) => ({ DOI: doi, score: 90, type: 'journal-article', title: [title],
  'container-title': ['Journal of High Energy Physics'], 'short-container-title': ['J. High Energ. Phys.'], volume: '2019', issue, 'article-number': '82',
  author: [{ name: 'The CMS collaboration' }, ...people('Sirunyan,A. M.', 'Tumasyan,A.')], issued: date(2019, Number(issue)), published: date(2019, Number(issue)) });
const jhep3 = jhep('3', '10.1007/JHEP03(2019)082', 'Search for top quark partners with charge 5/3 in the same-sign dilepton and single-lepton final states');
const jhep11 = jhep('11', '10.1007/JHEP11(2019)082', 'Search for the production of four top quarks in the single-lepton and opposite-sign dilepton final states');

describe('title-less references: published forms (round 2)', () => {
  it('"Phys. Rev. Lett. 77 (1996) 3865": the year in brackets is not an issue', async () => {
    expect((await look('J. P. Perdew, K. Burke, M. Ernzerhof, Phys. Rev. Lett. 77 (1996) 3865.', [pbe])).result?.doi).toBe('10.1103/PhysRevLett.77.3865');
  });
  it('"JHEP 03 (2019) 082": issue before the year, issue 3 found with issue 11 offered first', async () => {
    expect((await look('Sirunyan AM, Tumasyan A et al. (2019) JHEP 03 (2019) 082', [jhep11, jhep3])).result?.doi).toBe('10.1007/JHEP03(2019)082');
  });
  it('"JHEP 11 (2019), 082": issue 11 found with issue 3 offered first', async () => {
    expect((await look('Sirunyan AM, Tumasyan A et al. (2019) JHEP 11 (2019), 082', [jhep3, jhep11])).result?.doi).toBe('10.1007/JHEP11(2019)082');
  });
  it('NLM journal abbreviation "Phys Rev B Condens Matter 1992, 46, 6671"', async () => {
    expect((await look('Perdew JP, Chevary JA, Vosko SH, Jackson KA, Pederson MR, Singh DJ, Fiolhais C. Phys Rev B Condens Matter 1992, 46, 6671.', [pw91])).result?.doi).toBe('10.1103/PhysRevB.46.6671');
  });
  it('a series letter on the volume, "Phys. Rev. B45, 13244"', async () => {
    expect((await look('J. P. Perdew and Y. Wang, Phys. Rev. B45, 13244 (1992).', [pw92])).result?.doi).toBe('10.1103/PhysRevB.45.13244');
  });
  it('no journal written (Fournier and Boroukhovskaia 2004, ref. 22)', async () => {
    expect((await look('Almeida LM, Perdew JP, Fiolhais C (2002) 66: 075115', [almeida])).result?.doi).toBe('10.1103/PhysRevB.66.075115');
  });
  it('control: a sentence-case title of its own still rejects', async () => {
    expect((await look('Perdew JP, Wang Y (1992) Magnetic ordering in transition metal oxides. Phys Rev B 45: 13244', [pw92])).result).toBeNull();
  });
});

describe('notices and parts (round 2)', () => {
  const bonanad = { DOI: '10.1016/j.recesp.2020.09.041', title: ['Corrección en el artículo de Bonanad et al. «Coronavirus: la emergencia geriátrica de 2020»'], issued: date(2021, 2) };
  it('the English citation of a Spanish correction notice matches it (PubMed title, 10.1016/j.recesp.2020.09.041)', () => {
    expect(notices.noticeMismatch('[Correction in article by Bonanad et al. "Coronavirus: the geriatric emergency of 2020"]. Rev Esp Cardiol. 2021;74(2):195.', bonanad)).toBe(false);
  });
  it('control: an article reference does not match that notice', () => {
    expect(notices.noticeMismatch('Bonanad C, García-Blas S (2020). Coronavirus: la emergencia geriátrica de 2020. Rev Esp Cardiol, 73, 569-576.', bonanad)).toBe(true);
  });
  it('"Retratação pública" is a notice (10.1590/S0104-12902012000200023)', () => {
    expect(notices.isNoticeTitle('Retratação pública')).toBe(true);
    expect(notices.referenceIsNotice('Retratação pública. Saúde e Sociedade, 21(2), 2012.')).toBe(true);
  });
  it.each(['Erratum zu: ', 'Berichtigung zu: ', 'Korrigendum zu: '])('German "%s<title>" is a notice', (lead) => {
    expect(notices.isNoticeTitle(`${lead}Depression im Alter`)).toBe(true);
  });
  const CONFIG = { threshold: 0.85, authorWeighting: 0.4, titleWeighting: 0.4 };
  const r = (title: string) => ({ id: title, raw_text: title, normalized_title: title, normalized_authors: ['Zhdaneev, O.'], normalized_year: '2021' }) as any;
  const RU = 'Технологический суверенитет топливно-энергетического комплекса России';
  it('Russian "Часть 1" and "Часть 2" are two works (10.34286/1995-4646-2021-76-1-7-17 / -77-2-7-22)', () => {
    expect(lib.calculateSimilarity(r(`${RU}. Часть 1`), r(`${RU}. Часть 2`), CONFIG)).toBeLessThan(0.85);
  });
  it('control: "Часть 1" twice is one work', () => {
    expect(lib.calculateSimilarity(r(`${RU}. Часть 1`), r(`${RU}. Часть 1`), CONFIG)).toBeGreaterThanOrEqual(0.85);
  });
  it('a grouped entry opening with a name particle, "(a) van Gunsteren, W. F.; ..."', () => {
    expect(lib.subEntries('(a) van Gunsteren, W. F.; Berendsen, H. J. C. Angew. Chem., Int. Ed. Engl. 1990, 29, 992. (b) Berendsen, H. J. C. Science 1976, 271, 954.'))
      .toEqual(['van Gunsteren, W. F.; Berendsen, H. J. C. Angew. Chem., Int. Ed. Engl. 1990, 29, 992.', 'Berendsen, H. J. C. Science 1976, 271, 954.']);
  });
});
