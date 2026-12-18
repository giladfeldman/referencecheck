/**
 * v0.10.0 consult round 4 (2026-12-18, Sol seat), real-world findings. Reference texts and Crossref
 * records from the name-decisions real-pair evidence; the search is mocked to return the record.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const date = (...p: number[]) => ({ 'date-parts': [p] });
const look = async (text: string, record: any) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [{ score: 90, type: 'journal-article', ...record }] } } });
  const o = await lib.findDOIFromReferenceDetailed(text);
  const checked = o.result ?? o.rejected[0];
  return { accepted: o.result !== null, author: checked?.authorCheck, reason: o.rejected[0]?.reason ?? '', flags: o.flags ?? [] };
};
const P = (family: string, given: string) => ({ family, given });

describe('splitAuthorList: a tail after "and" that repeats a word of the organisation is its own body', () => {
  it('real (NI Public Health Agency bibliography p. 67): "Department of Health and Social Services Northern Ireland" is one author', () => {
    expect(lib.splitAuthorList('Department of Health and Social Services Northern Ireland')).toEqual(['Department of Health and Social Services Northern Ireland']);
  });
  it('control (round 3): "Department of Health and Public Health England" is 2', () => {
    expect(lib.splitAuthorList('Department of Health and Public Health England')).toHaveLength(2);
  });
});

describe('initial conflicts are read for four initials', () => {
  it('real: "Jahn B, ..., Martinez-Gomez HJMO, ..." against 10.1007/s00775-020-01752-9 (N. Cecilia): the conflict names Martinez-Gomez', async () => {
    const T = 'Understanding the chemistry of the artificial electron acceptors PES, PMS, DCPIP and Wursters’ Blue in methanol dehydrogenase assays';
    const l = await look('Jahn B, Jonasson NSW, Hu H, Singer H, Pol A, Good NM, Camp D, Martinez-Gomez HJMO, Daumann NC, L.J (2020) Understanding the chemistry of the artificial electron acceptors PES, PMS, DCPIP and wursters’ blue in methanol dehydrogenase assays. J Biol Inorg Chem 25:199–212.', {
      DOI: '10.1007/s00775-020-01752-9', title: [T], 'container-title': ['JBIC Journal of Biological Inorganic Chemistry'], volume: '25', page: '199-212', issued: date(2020, 2, 14), published: date(2020, 2, 14),
      author: [P('Jahn', 'Bérénice'), P('Jonasson', 'Niko S. W.'), P('Hu', 'Hurina'), P('Singer', 'Helena'), P('Pol', 'Arjan'), P('Good', 'Nathan M.'), P('den Camp', 'Huub J. M. Op'), P('Martinez-Gomez', 'N. Cecilia'), P('Daumann', 'Lena J.')],
    });
    expect(l.accepted).toBe(false);
    expect(l.reason).toContain('Martinez-Gomez');
  });
});

describe('collective bylines are group authors', () => {
  it('real: "GBD 2019 Diseases and Injuries Collaborators. Global burden of 369 diseases ..." against 10.1016/S0140-6736(20)30925-9 (persons only): accepted, not_comparable', async () => {
    const T = 'Global burden of 369 diseases and injuries in 204 countries and territories, 1990–2019: a systematic analysis for the Global Burden of Disease Study 2019';
    const l = await look(`GBD 2019 Diseases and Injuries Collaborators. ${T}. Lancet. 2020;396(10258):1204–22.`, {
      DOI: '10.1016/S0140-6736(20)30925-9', title: [T], 'container-title': ['The Lancet'], volume: '396', page: '1204-1222', issued: date(2020, 10), published: date(2020, 10),
      author: [P('Vos', 'Theo'), P('Lim', 'Stephen S'), P('Abbafati', 'Cristiana'), P('Abbas', 'Kaja M')],
    });
    expect(l.accepted).toBe(true);
    expect(l.author).not.toBe('mismatched');
  });
  it('real: "Cholesterol Treatment Trialists, Collaboration. Efficacy and safety of statin therapy ..." against 10.1016/S0140-6736(18)31942-1: accepted', async () => {
    const T = 'Efficacy and safety of statin therapy in older people: a meta-analysis of individual participant data from 28 randomised controlled trials';
    const l = await look(`Cholesterol Treatment Trialists, Collaboration. ${T}. Lancet. 2019;393(10170):407–15.`, {
      DOI: '10.1016/S0140-6736(18)31942-1', title: [T], 'container-title': ['The Lancet'], volume: '393', page: '407-415', issued: date(2019, 2), published: date(2019, 2),
      author: [P('Armitage', 'Jane'), P('Baigent', 'Colin'), P('Barnes', 'Elizabeth'), P('Betteridge', 'D John')],
    });
    expect(l.accepted).toBe(true);
  });
});

describe('compare-back counts two cited persons with one surname (d-126965)', () => {
  const T = 'Artificial Intelligence in Education: A Review';
  const REF = 'Chen L, Chen P, Lin Z (2020) Artificial intelligence in education: a review. IEEE Access 8:75264–75278';
  it('real reference against a stand-in record by one Chen (no given name, so no initial check) and another person: rejected (compare-back runs)', async () => {
    const l = await look(REF, { DOI: '10.5555/other', title: [T], 'container-title': ['IEEE Access'], issued: date(2020), published: date(2020), author: [{ family: 'Chen' }, P('Wang', 'Yue')] });
    expect(l.accepted).toBe(false);
  });
  it('control: real record 10.1109/ACCESS.2020.2988510 (Lijia Chen, Pingping Chen, Zhijian Lin): accepted', async () => {
    const l = await look(REF, { DOI: '10.1109/ACCESS.2020.2988510', title: [T], 'container-title': ['IEEE Access'], volume: '8', page: '75264-75278', issued: date(2020), published: date(2020), author: [P('Chen', 'Lijia'), P('Chen', 'Pingping'), P('Lin', 'Zhijian')] });
    expect(l.accepted).toBe(true);
  });
});
