/**
 * v0.10.0 consult round 2 (2026-12-18, Sol seat), real-world findings. Reference texts and Crossref
 * records are the real pairs from the name-decisions evidence (citing article reference lists and
 * the records their deposited DOIs name); the Crossref search is mocked to return that record.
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
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [{ score: 90, ...record }] } } });
  const o = await lib.findDOIFromReferenceDetailed(text);
  const checked = o.result ?? o.rejected[0];
  return { accepted: o.result !== null, author: checked?.authorCheck, reason: o.rejected[0]?.reason, codes: (o.flags ?? []).map((f: any) => f.code) };
};

describe('initial conflict: a word Crossref filed in the family field counts as a given name', () => {
  it('real: "Dutton L (1978) [23] Redox potentiometry ..." against 10.1016/S0076-6879(78)54026-3 (family "Leslie Dutton", given "P."): accepted, no flag', async () => {
    const l = await look('Dutton L (1978) [23] Redox potentiometry: determination of midpoint potentials of oxidation-reduction components of biological electron-transfer systems. Biomembranes - Part E: biological oxidations, methods in enzymology. Elsevier, pp 411–435.', {
      DOI: '10.1016/S0076-6879(78)54026-3', type: 'book-chapter', title: ['[23] Redox potentiometry: Determination of midpoint potentials of oxidation-reduction components of biological electron-transfer systems'],
      'container-title': ['Methods in Enzymology', 'Biomembranes - Part E: Biological Oxidations'], page: '411-435', issued: date(1978), published: date(1978), author: [{ family: 'Leslie Dutton', given: 'P.' }],
    });
    expect(l.accepted).toBe(true);
    expect(l.codes).not.toContain('author_initial_conflict');
  });
  it('real: "Karidozo M, Osborn FV (2015) Community based conflict mitigation trials ..." against 10.4172/2332-2543.1000144 (family "Malvern Karidozo", given "Ferrel V. Osborn"): accepted', async () => {
    const l = await look('Karidozo M, Osborn FV (2015) Community based conflict mitigation trials: results of Field tests of Chilli as an Elephant Deterrent. J Biodivers Endanger Species 3(1).', {
      DOI: '10.4172/2332-2543.1000144', type: 'journal-article', title: ['Community Based Conflict Mitigation Trials: Results of Field Tests of Chilli as an Elephant Deterrent'],
      'container-title': ['Journal of Biodiversity &amp; Endangered Species'], volume: '3', issued: date(2015), published: date(2015), author: [{ family: 'Malvern Karidozo', given: 'Ferrel V. Osborn' }],
    });
    expect(l.accepted).toBe(true);
  });
  it('real: "Cardoso I, Macedo MF, Vermeulen F, Corsi C, Santos SA, ..." against 10.1111/arcm.12020 (family "Santos Silva", given "A."): accepted', async () => {
    const people = [['Cardoso', 'I.'], ['Macedo', 'M. F.'], ['Vermeulen', 'F.'], ['Corsi', 'C.'], ['Santos Silva', 'A.'], ['Rosado', 'L.'], ['Candeias', 'A.'], ['Mirao', 'J.']].map(([family, given]) => ({ family, given }));
    const l = await look('Cardoso I, Macedo MF, Vermeulen F, Corsi C, Santos SA, Rosado L, Candeias A, Mirao J (2014) A multidisciplinary approach to the study of archaeological mortars from the town of Ammaia in the roman province of Lusitania (Portugal). Archeometry 56:1–24.', {
      DOI: '10.1111/arcm.12020', type: 'journal-article', title: ['A Multidisciplinary Approach to the Study of Archaeological Mortars from the Town of<i>Ammaia</i>in the Roman Province of Lusitania (Portugal)'],
      'container-title': ['Archaeometry'], volume: '56', page: '1-24', issued: date(2013, 3, 5), published: date(2013, 3, 5), author: people,
    });
    expect(l.accepted).toBe(true);
  });
  it('control: "Smith, J. A. (2019) ..." against Karen Smith is still rejected and flagged', async () => {
    const l = await look('Smith, J. A. (2019). Sleep deprivation affects working memory in adults. J Sleep Res, 1, 1-2.', {
      DOI: '10.5555/x', type: 'journal-article', title: ['Sleep deprivation affects working memory in adults'], 'container-title': ['J Sleep Res'], issued: date(2019), published: date(2019), author: [{ family: 'Smith', given: 'Karen' }],
    });
    expect(l.accepted).toBe(false);
    expect(l.codes).toContain('author_initial_conflict');
  });
});

describe('a record group author the author section opens with is matched', () => {
  it('real: "DDD study et al. Heterozygous loss-of-function variants of MEIS2 ..." against 10.1038/s41431-018-0281-5 (author.name "DDD study" + persons): accepted, matched', async () => {
    const l = await look('DDD study et al. Heterozygous loss-of-function variants of MEIS2 cause a triad of palatal defects, congenital heart defects, and intellectual disability. Eur. J. Hum. Genet. 27, 278–290 (2019).', {
      DOI: '10.1038/s41431-018-0281-5', type: 'journal-article', title: ['Heterozygous loss-of-function variants of MEIS2 cause a triad of palatal defects, congenital heart defects, and intellectual disability'],
      'container-title': ['European Journal of Human Genetics'], volume: '27', page: '278-290', issued: date(2018, 10, 5), published: date(2018, 10, 5),
      author: [{ name: 'DDD study' }, { family: 'Verheije', given: 'Rosalind' }, { family: 'Kupchik', given: 'Gabriel S.' }, { family: 'Isidor', given: 'Bertrand' }],
    });
    expect(l.accepted).toBe(true);
    expect(l.author).toBe('matched');
  });
  it("real: \"UNESCO, World Bank, United Nations Children's Fund (2021) The state of the global education crisis ...\" against 10.54675/JLUG7649: matched", async () => {
    const l = await look("UNESCO, World Bank, United Nations Children's Fund (2021) The state of the global education crisis: a path to recovery. https://unesdoc.unesco.org/ark:/48223/pf0000380128 Accessed: 27 Sept 2024", {
      DOI: '10.54675/JLUG7649', type: 'edited-book', title: ['The state of the global education crisis: a path to recovery'], issued: date(2021), published: date(2021),
      author: [{ name: 'UNESCO' }, { name: 'World Bank' }, { name: "United Nations Children's Fund" }],
    });
    expect(l.author).toBe('matched');
  });
});

describe('splitAuthorList: up to four words of an organisation after the word "and"', () => {
  it('real (Victorian Government reference list): "Department of Education and Early Childhood Development" is one author', () => {
    expect(lib.splitAuthorList('Department of Education and Early Childhood Development')).toEqual(['Department of Education and Early Childhood Development']);
  });
  it('control (round 1): "Department of Health and Social Care & Public Health England" is still 2', () => {
    expect(lib.splitAuthorList('Department of Health and Social Care & Public Health England')).toHaveLength(2);
  });
});

describe('deduplication: one word of a joined surname follows the matcher (owner decision; consult rounds 2-3)', () => {
  // Round 2 kept hyphen- and slash-joined surnames apart; round 3 showed the DOI matcher accepts
  // "Andrews J" for Andrews-Hanna, and normalizeAuthorName removes the hyphen anyway, so
  // deduplication follows the matcher (owner: "Dedup follows the matcher"). Different people
  // sharing such a surname word and an initial score 1; title and year decide a merge.
  it('real: Andrews (10.1103/PhysRevLett.122.211803) vs Andrews-Hanna (10.1016/j.neuron.2010.02.005) with one initial: 1, as the matcher', () => {
    expect(lib.compareAuthors(['Andrews, J.'], ['Andrews-Hanna, J.'])).toBe(1);
  });
  it('control (owner decision): "García D." vs "García Dauder, D." is 1', () => {
    expect(lib.compareAuthors(['García D.'], ['García Dauder, D.'])).toBe(1);
  });
});
