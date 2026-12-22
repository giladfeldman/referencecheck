/**
 * Real references whose own Crossref record was rejected (0.12.0, d-b2deae): 4,027 real pairs run
 * against their records, 118 rejected, the misreadings among them below. Records are the real
 * Crossref metadata, fetched 2026-12-22. Each case was watched failing before the fix; the rest
 * are controls.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn(), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');
const years: any = await import('../../src/util/years.js');

type Person = [given: string, family: string];
const rec = (DOI: string, title: string, people: Person[], y: number, journal: string, more: object = {}) => ({
  DOI, score: 90, title: [title], type: 'journal-article', 'container-title': [journal],
  author: people.map(([given, family]) => ({ given, family })), issued: { 'date-parts': [[y]] }, ...more,
});
const lookup = async (text: string, item: any) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [item] } } });
  return lib.findDOIFromReferenceDetailed(text);
};

const CASES: Array<[string, string, any]> = [
  ['a year with a letter and no brackets, before the page 2082',
    'Sun K, Jing X, Guo J, Yao X, Guo F. Mitophagy in degenerative joint diseases. Autophagy. 2021a;17:2082–92.',
    rec('10.1080/15548627.2020.1822097', 'Mitophagy in degenerative joint diseases', [['Kai', 'Sun'], ['Xingzhi', 'Jing'], ['Jiachao', 'Guo'], ['Xudong', 'Yao'], ['Fengjing', 'Guo']], 2020, 'Autophagy', { volume: '17', page: '2082-2092', 'published-print': { 'date-parts': [[2021, 9, 2]] } })],
  ['"in Proceedings of" after the title (Berry 2014)',
    'D.W. Berry, A.M. Childs, R. Cleve, R. Kothari, R.D. Somma, Exponential improvement in precision for simulating sparse hamiltonians, in Proceedings of the Forty-sixth Annual ACM Symposium on Theory of Computing (2014), pp. 283–292',
    rec('10.1145/2591796.2591854', 'Exponential improvement in precision for simulating sparse Hamiltonians', [['Dominic W.', 'Berry'], ['Andrew M.', 'Childs'], ['Richard', 'Cleve'], ['Robin', 'Kothari'], ['Rolando D.', 'Somma']], 2014, 'Proceedings of the forty-sixth annual ACM symposium on Theory of computing', { type: 'proceedings-article', page: '283-292' })],
  ['"In:" after a comma (Anastasi 2018)',
    'Anastasi M, Vella NC (2018) Olive oil production technology in Roman Malta, In: The lure of the antique: essays on Malta and Mediterranean archaeology in honour of Anthony Bonanno (Ancient Near Eastern Studies Supplement 54), edited by N.C. Vella, A.J. Frendo and H.C.R. Vella: 275–300. Leuven: Peeters',
    rec('10.2307/j.ctv1q26t57.23', 'OLIVE OIL PRODUCTION TECHNOLOGY IN ROMAN MALTA', [['Maxine', 'ANASTASI'], ['Nicholas C.', 'VELLA']], 2018, 'The Lure of the Antique', { type: 'book-chapter', page: '275-300' })],
  ['a subtitle repeating a word of the record title (DeCuir-Gunby 2024)',
    'DeCuir-Gunby, J. T. (2024) Examining race in educational psychology: The need for Critical Race Theory. In P. A. Schutz & K. R. Muis (Eds.), Handbook of Educational Psychology (4th ed., vol. 1, pp. 71–91). Routledge.',
    rec('10.4324/9780429433726-6', 'Examining Race in Educational Psychology', [['Jessica T.', 'DeCuir-Gunby']], 2023, 'Handbook of Educational Psychology', { type: 'book-chapter', page: '71-91' })],
  ['particles inside a surname (Mar da Costa NY)',
    'Mar da Costa NY, Boaventura GR, Mulholland DS, et al (2016) Biogeochemical mechanisms controlling trophic state and micropollutant concentrations in a tropical artificial lake. Environ Earth Sci 75',
    rec('10.1007/s12665-016-5629-y', 'Biogeochemical mechanisms controlling trophic state and micropollutant concentrations in a tropical artificial lake', [['Normara Yane', 'Mar da Costa'], ['Geraldo Resende', 'Boaventura'], ['Daniel Santos', 'Mulholland']], 2016, 'Environmental Earth Sciences', { volume: '75' })],
  ['a particle written on to the initials (Vitre RDe)',
    'Vitre RDe, Belzile N, Tessier A (1991) Speciation and adsorption of arsenic on diagenetic iron oxyhydroxides. Limnol Oceanogr 36:1480–1485.',
    rec('10.4319/lo.1991.36.7.1480', 'Speciation and adsorption of arsenic on diagenetic iron oxyhydroxides', [['Richard De', 'Vitre'], ['Nelson', 'Belzile'], ['André', 'Tessier']], 1991, 'Limnology and Oceanography', { volume: '36', page: '1480-1485' })],
  ['a particle written on to three initials (Rocha JECda)',
    'Rocha JECda, Brasil Neto AB, Noronha NC, Gama MAP, Carvalho EJM, Silva AR, Santos CRC, Dos (2016) Organic matter and physical-hydric quality of an oxisol under Eucalypt planting and abandoned pasture. Cerne 22:381–388.',
    rec('10.1590/01047760201622042224', 'ORGANIC MATTER AND PHYSICAL-HYDRIC QUALITY OF AN OXISOL UNDER EUCALYPT PLANTING AND ABANDONED PASTURE', [['Jonas Elias Castro da', 'Rocha'], ['Alberto Bentes', 'Brasil Neto'], ['Norberto Cornejo', 'Noronha']], 2016, 'CERNE', { volume: '22', page: '381-388' })],
  ['volume, issue:article (Sardar 2023)',
    'Sardar, S. K. et al. PLoS. Negl. Trop. Dis. 17, 5:e0011287 (2023)',
    rec('10.1371/journal.pntd.0011287', 'Prevalence and molecular characterization of Entamoeba moshkovskii in diarrheal patients from Eastern India', [['Sanjib K.', 'Sardar'], ['Ajanta', 'Ghosal']], 2023, 'PLOS Neglected Tropical Diseases', { volume: '17', issue: '5', page: 'e0011287' })],
  ['an article about a thesis (Eberhardt 2011) is not skipped as one',
    'Eberhardt, F. (2011). Reliability via synthetic a priori. Reichenbach’s doctoral thesis on probability. Synthese, 181, 125–136.',
    rec('10.1007/s11229-009-9587-8', 'Reliability via synthetic a priori: Reichenbach’s doctoral thesis on probability', [['Frederick', 'Eberhardt']], 2009, 'Synthese', { volume: '181', page: '125-136', 'published-print': { 'date-parts': [[2011, 7]] } })],
];

describe('a real reference gets its own record (d-b2deae)', () => {
  it.each(CASES)('%s', async (_name, text, item) => {
    const r = await lookup(text, item);
    expect(r.rejected ?? []).toEqual([]);
    expect(r.result?.doi).toBe(item.DOI);
  });
});

describe('controls: what these readings must not let through', () => {
  it('a thesis is still skipped, also with its page count and in Dissertation Abstracts (constructed)', async () => {
    const item = CASES[8][2];
    for (const t of [
      'Smith, J. (2010). Reliability of priors. Doctoral thesis, University of Leeds, 2010, 1–250.',
      'Smith, J. (1998). Reliability of priors (Doctoral dissertation, Yale). Dissertation Abstracts International, 59(3), 1202–1203.',
    ]) expect((await lookup(t, item)).status).toBe('skipped_unpublishable');
  });

  it('another issue with the same article number is not the record (constructed)', async () => {
    const [, text, item] = CASES[7];
    expect((await lookup(text.replace('17, 5:', '17, 6:'), item)).result).toBeNull();
  });

  it('a longer title before ", in Proceedings" is still another title (constructed)', async () => {
    const [, text, item] = CASES[1];
    const other = text.replace('Exponential improvement in precision for simulating', 'Lower bounds, hardness results and exponential improvement in precision for classically simulating random noisy');
    expect((await lookup(other, item)).result).toBeNull();
  });

  it('a decade, a length and a page are no years', () => {
    expect(years.referenceYears('Sun K. Mitophagy in the 1990s at 2000m. Autophagy. 2021a;17:9–12.')).toEqual([2021]);
  });
});
