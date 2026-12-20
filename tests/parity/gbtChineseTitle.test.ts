/**
 * d-084afc (consult 2026-12-13 v0.9.0 round 5, Sol 1). A Chinese GB/T 7714 reference written
 * without spaces between its fields: the journal name was read into the cited title, and the right
 * record was rejected on title agreement.
 *
 * REAL reference: the publisher's own recommended citation ("文章引用") on page 1 of the article PDF
 * for 10.12677/ml.2026.14111137 (read 2026-12-20). The record side is that page's own metadata
 * (title, journal, year, volume, issue, pages, authors) in Crossref's record shape: Crossref
 * answered 404 for this DOI on 2026-12-20, so no recorded record exists.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const getMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: getMock, head: async () => ({ status: 404, headers: {} }), post: async () => { throw new Error('no'); }, isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const CITATION = '桂成双, 阮晓蕾. 勘误: “经”的语法化路径探究[J]. 现代语言学, 2026, 14(11): 844-851.';
const RECORD = {
  DOI: '10.12677/ml.2026.14111137',
  type: 'journal-article',
  title: ['勘误：“经”的语法化路径探究'],
  'container-title': ['现代语言学'],
  author: [{ family: '桂', given: '成双' }, { family: '阮', given: '晓蕾' }],
  issued: { 'date-parts': [[2026, 11, 30]] },
  published: { 'date-parts': [[2026, 11, 30]] },
  volume: '14', issue: '11', page: '844-851',
  score: 80,
};

beforeEach(() => {
  getMock.mockReset();
  getMock.mockImplementation(async (url: string, cfg: any) => {
    if (String(url).endsWith('/works') && cfg?.params?.['query.bibliographic']) return { status: 200, data: { message: { items: [RECORD] } }, headers: {} };
    throw Object.assign(new Error('404'), { isAxiosError: true, response: { status: 404, data: 'Resource not found.', headers: {} } });
  });
});

const find = async (text: string) => {
  const o = await lib.findDOIFromReferenceDetailed(text);
  return { status: o.status, doi: o.result?.doi?.toLowerCase(), reasons: o.rejected.map((r: any) => r.reason) };
};

describe('a Chinese GB/T 7714 reference', () => {
  it("the publisher's recommended citation (REAL) finds its own record", async () => {
    const o = await find(CITATION);
    expect(o.reasons).toEqual([]);
    expect(o.status).toBe('found');
    expect(o.doi).toBe(RECORD.DOI);
  });

  // CONSTRUCTED from the real citation: the other spellings of the same fields. Red on the old
  // reader (2026-12-20): the real citation, both quote spellings, and 'no spaces and no type
  // marker'. The others passed there by accident (a token cut at its first '[', or full-width
  // punctuation read as none) and are kept as guards.
  it.each([
    ['written with no spaces at all', '桂成双,阮晓蕾.勘误:“经”的语法化路径探究[J].现代语言学,2026,14(11):844-851.'],
    ['full-width punctuation, no spaces', '桂成双，阮晓蕾．勘误：“经”的语法化路径探究［J］．现代语言学，2026，14(11)：844-851．'],
    ['ideographic full stops', '桂成双，阮晓蕾。勘误：“经”的语法化路径探究[J]。现代语言学，2026，14(11)：844-851。'],
    ['no spaces and no type marker', '桂成双,阮晓蕾.勘误:“经”的语法化路径探究.现代语言学,2026,14(11):844-851.'],
    ['full-width, no spaces, no type marker', '桂成双，阮晓蕾．勘误：“经”的语法化路径探究．现代语言学，2026，14(11)：844-851．'],
    ['ideographic full stops, no type marker', '桂成双，阮晓蕾。勘误：“经”的语法化路径探究。现代语言学，2026，14(11)：844-851。'],
    ['ASCII double quotes', '桂成双, 阮晓蕾. 勘误: "经"的语法化路径探究[J]. 现代语言学, 2026, 14(11): 844-851.'],
    ['single curly quotes', '桂成双, 阮晓蕾. 勘误: ‘经’的语法化路径探究[J]. 现代语言学, 2026, 14(11): 844-851.'],
  ])('CONSTRUCTED %s finds its own record', async (_label, text) => {
    const o = await find(text);
    expect(o.reasons).toEqual([]);
    expect(o.doi).toBe(RECORD.DOI);
  });

  // Controls: another work in the same journal is still refused.
  it('CONSTRUCTED another title in the same journal is still rejected', async () => {
    const o = await find('桂成双, 阮晓蕾. 汉语方言的声调演变研究[J]. 现代语言学, 2026, 14(11): 844-851.');
    expect(o.status).not.toBe('found');
  });
});
