/**
 * v0.10.0 consult round 1 (2026-12-18, Sol seat), real-world findings reproduced on d1698da.
 * The DOI matcher is driven through findDOIFromReferenceDetailed with the Crossref search mocked to
 * return one candidate record, built from the live Crossref record of the cited work.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const date = (y: number) => ({ 'date-parts': [[y]] });
const look = async (text: string, record: any) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [record] } } });
  const o = await lib.findDOIFromReferenceDetailed(text);
  const checked = o.result ?? o.rejected[0];
  return { accepted: o.result !== null, author: checked?.authorCheck, reason: o.rejected[0]?.reason, codes: (o.flags ?? []).map((f: any) => f.code) };
};

describe('splitAuthorList: an organisation of its own after "&" or a comma is not the tail of the one before', () => {
  it('real (AYPH 2022 briefing, p. 13): "Department of Health and Social Care & Public Health England" is 2 authors', () => {
    expect(lib.splitAuthorList('Department of Health and Social Care & Public Health England')).toEqual(['Department of Health and Social Care', 'Public Health England']);
  });
  it('real (community businesses report 2018): "Department of Health, Public Health England, and NHS England" is 3 authors', () => {
    expect(lib.splitAuthorList('Department of Health, Public Health England, and NHS England')).toEqual(['Department of Health', 'Public Health England', 'NHS England']);
  });
  it.each([
    ['Department of Health and Human Services'],
    ['National Academies of Sciences, Engineering, and Medicine'],
    ['Centers for Disease Control and Prevention'],
    ['Department of Health and Social Care'],
  ])('control: %s stays one author', (name) => {
    expect(lib.splitAuthorList(name)).toEqual([name]);
  });
});

describe('ambiguous_author_list: a title-first reference whose title is a comma list is not an author list', () => {
  const NEWS = {
    DOI: '10.1017/S0025727300064759', score: 90, type: 'journal-article', title: ['News, Notes, and Queries'],
    'container-title': ['Medical History'], volume: '43', issue: '1', page: '111-113', issued: date(1999), published: date(1999),
  };
  it('real: "News, Notes, and Queries. Medical History, 43(1), 111-113 (1999)." against 10.1017/S0025727300064759: accepted, not flagged', async () => {
    const l = await look('News, Notes, and Queries. Medical History, 43(1), 111–113 (1999).', NEWS);
    expect(l.accepted).toBe(true);
    expect(l.codes).not.toContain('ambiguous_author_list');
  });
  it('control: "Smith, Jones, Brown, Lee (2019)" before another title is still flagged', async () => {
    const rec = { DOI: '10.5555/x', score: 90, type: 'journal-article', title: ['Sleep deprivation affects working memory in adults'], 'container-title': ['J'], author: [{ family: 'Smith', given: 'Zoe' }], issued: date(2019), published: date(2019) };
    const l = await look('Smith, Jones, Brown, Lee (2019). Sleep deprivation affects working memory in adults. J.', rec);
    expect(l.codes).toContain('ambiguous_author_list');
  });
});

describe('group author followed by "et al." is compared', () => {
  const HAPMAP = {
    DOI: '10.1038/nature02168', score: 90, type: 'journal-article', title: ['The International HapMap Project'],
    'container-title': ['Nature'], volume: '426', page: '789-796', issued: date(2003), published: date(2003),
    author: [{ name: `${String.fromCharCode(0x2020)}The International HapMap Consortium` }, { name: 'Genotyping centres: Baylor College of Medicine and ParAllele BioScience' }, { family: 'Gibbs', given: 'Richard A.' }, { family: 'Belmont', given: 'John W.' }],
  };
  it('real (Oxford dissertation ref. 16): "International HapMap Consortium et al. The International HapMap Project. Nature 426, 789-796 (2003)." matched', async () => {
    const l = await look('International HapMap Consortium et al. The International HapMap Project. Nature 426, 789–796 (2003).', HAPMAP);
    expect(l.accepted).toBe(true);
    expect(l.author).toBe('matched');
  });
  it('control: "International HapMap Consortium, et al." matched', async () => {
    const l = await look('International HapMap Consortium, et al. The International HapMap Project. Nature 426, 789–796 (2003).', HAPMAP);
    expect(l.author).toBe('matched');
  });
});
