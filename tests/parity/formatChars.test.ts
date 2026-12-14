/**
 * 0.9.0 (d-fa5add, widened to its class): an invisible format character (Unicode category Cf)
 * that PDF extraction leaves inside a word does not split the word. Before, 18 of the 170 were
 * removed by foldForMatch's hand-kept list; the other 152 (invisible math operators U+2061-2064,
 * deprecated format controls U+206A-206F, Arabic number signs U+0600-0605, tag characters,
 * interlinear annotation marks, and the rest) split the word in two, so "coopera<c>tive" was
 * two words and a reference lost its record. U+200B ZERO WIDTH SPACE marks a place a word may
 * break and stays a word break; a title comparison that fails is tried again with it removed.
 * Every member is enumerated from the Unicode property, so a newly assigned Cf character is
 * covered too. Red on bd26a15: 152 members fail the fold case, and 153 each matcher direction.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');
const { foldForMatch } = await import('../../src/util/normalize.js');

const FORMAT: string[] = [];
for (let c = 0; c <= 0x10ffff; c++) {
  if (c >= 0xd800 && c <= 0xdfff) continue;
  if (/^\p{Cf}$/u.test(String.fromCodePoint(c))) FORMAT.push(c.toString(16).toUpperCase().padStart(4, '0'));
}
const ch = (hex: string) => String.fromCodePoint(parseInt(hex, 16));
const IN_WORD = FORMAT.filter((h) => h !== '200B');

const TITLE = 'Cooperative behaviour in rural communities';
const broken = (c: string) => `Coopera${c}tive behav${c}iour in rural communities`;
const rec = (title: string) => ({
  DOI: '10.1000/cf', score: 90, type: 'journal-article', title: [title], 'container-title': ['Journal of Rural Studies'],
  author: [{ given: 'Hannah', family: 'Okafor' }], issued: { 'date-parts': [[2019]] }, published: { 'date-parts': [[2019]] },
});
const found = async (refTitle: string, recordTitle: string) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [rec(recordTitle)] } } });
  return (await lib.findDOIFromReferenceDetailed(`Okafor, H. (2019). ${refTitle}. Journal of Rural Studies, 12(3), 45-67.`)).result?.doi ?? null;
};

describe('every format character', () => {
  it('the enumeration is not empty (a broken walk would pass everything)', () => {
    expect(FORMAT.length).toBeGreaterThanOrEqual(170);
    expect(FORMAT).toContain('200B');
    expect(FORMAT).toContain('00AD');
  });
  it.each(IN_WORD)('U+%s inside a word is removed by the shared reader', (h) => {
    expect(foldForMatch(`data${ch(h)}science`)).toBe('datascience');
  });
  it('U+200B stays a word break in the shared reader', () => {
    expect(foldForMatch('data\u200Bscience')).toBe('data science');
  });
  it.each(FORMAT)('U+%s inside words of the reference: the record is found', async (h) => {
    expect(await found(broken(ch(h)), TITLE)).toBe('10.1000/cf');
  });
  it.each(FORMAT)('U+%s inside words of the record title: the record is found', async (h) => {
    expect(await found(TITLE, broken(ch(h)))).toBe('10.1000/cf');
  });
  it('control: U+200B between words of the record title still separates them', async () => {
    expect(await found(TITLE, 'Cooperative\u200Bbehaviour in rural communities')).toBe('10.1000/cf');
  });
  it('control: the broken words are what decided it (another title is still rejected)', async () => {
    expect(await found('Coopera\u200Btive farming in coastal regions', TITLE)).toBeNull();
  });
});
