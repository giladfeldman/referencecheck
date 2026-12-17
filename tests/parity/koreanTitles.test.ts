/**
 * d-57ee84 (0.9.0): Korean title matching. One-syllable Hangul words (및 "and", 수, 것, 암 "cancer")
 * count two or three letters after decomposition, so they fall under the four-letter
 * distinctive-word rule, as three-letter English words do; two-syllable words count five or six.
 * This checks that Korean references still match their own record, including titles holding
 * one-syllable words, and that a different Korean title by the same authors in the same year
 * is rejected. A check written after the decision, not watched failing.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const rec = (title: string) => ({
  DOI: '10.1000/ko', score: 90, type: 'journal-article', title: [title], 'container-title': ['한국심리학회지'],
  author: [{ given: '철수', family: '김' }, { given: '영희', family: '이' }], issued: { 'date-parts': [[2019]] }, published: { 'date-parts': [[2019]] },
});
const outcome = async (text: string, title: string) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [rec(title)] } } });
  return lib.findDOIFromReferenceDetailed(text);
};
const ref = (title: string) => `김철수, 이영희. (2019). ${title}. 한국심리학회지, 38(2), 1-20.`;

describe('Korean titles', () => {
  it.each([
    ['multi-syllable words', '대학생의 스트레스와 우울의 관계'],
    ['with one-syllable words', '암 환자의 삶의 질 및 우울'],
    ['short title', '청소년의 수면'],
  ])('%s: the reference matches its own record', async (_n, title) => {
    const o = await outcome(ref(title), title);
    expect(o.result?.doi).toBe('10.1000/ko');
  });
  it.each([
    ['different multi-syllable title', '대학생의 스트레스와 우울의 관계', '청소년의 수면과 학업 성취도'],
    ['titles sharing only one-syllable words', '암 환자의 삶의 질 및 우울', '뇌 영상 연구 및 방법론'],
  ])('%s: rejected', async (_n, refTitle, recTitle) => {
    const o = await outcome(ref(refTitle), recTitle);
    expect(o.result).toBeNull();
  });
});
