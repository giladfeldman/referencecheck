/**
 * d-1c228c (batch 5 report, 2026-12-18): the "Surname, I." reader's repeated ", I." took the first
 * letter of the next surname ("Smith, J., J|ones"), so it read every other author of an APA list
 * (Smith and Brown, not Jones). CONSTRUCTED: one-person records by a cited author who was not
 * read. Effect measured 2026-12-20: no decision changed on the 1,849 real reference/record cases
 * of the DOI-pair corpus, and the labelled report is identical; a record that names only a skipped
 * author is where it shows. Watched failing first on 1ed70b5.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const T = 'Sleep deprivation affects working memory in adults';
const rec = (author: any[]) => ({
  DOI: '10.5555/b7.apa', score: 90, type: 'journal-article', title: [T], 'container-title': ['Journal of Sleep Research'],
  author, issued: { 'date-parts': [[2019]] }, published: { 'date-parts': [[2019]] },
});
const authorCheck = async (text: string, record: any) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [record] } } });
  const o = await lib.findDOIFromReferenceDetailed(text);
  return (o.result ?? o.rejected[0])?.authorCheck;
};
const LIST = `Smith, J., Jones, K., Brown, L., & Davis, M. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`;

describe('every author of an APA list is read', () => {
  it.each([['Jones', 'Kate']])('a record by the cited %s alone: matched', async (family, given) => {
    expect(await authorCheck(LIST, rec([{ family, given }]))).toBe('matched');
  });
  // Davis follows "&", which stopped the misread, so Davis was read before too.
  it.each([['Smith', 'John'], ['Brown', 'Lisa'], ['Davis', 'Mary']])('control: a record by the cited %s alone: matched, as before', async (family, given) => {
    expect(await authorCheck(LIST, rec([{ family, given }]))).toBe('matched');
  });
  it('control: a record by an author not cited: mismatched', async () => {
    expect(await authorCheck(LIST, rec([{ family: 'Taylor', given: 'Ann' }]))).toBe('mismatched');
  });
});
