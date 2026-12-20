/**
 * 0.9.0 (d-d1aed6): title words that the reference writes only inside the journal's name are not
 * title evidence. "Mathematics: The Tao of Data Science" (Harvard Data Science Review) matched a
 * reference to another paper in that journal at 2 of 3 words, both from the journal name.
 * Red on bd26a15: accepted.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const rec = (title: string, journal: string) => ({
  DOI: '10.1000/tj', score: 90, type: 'journal-article', title: [title], 'container-title': [journal],
  author: [{ given: 'Hannah', family: 'Okafor' }], issued: { 'date-parts': [[2019]] }, published: { 'date-parts': [[2019]] },
});
const found = async (text: string, title: string, journal: string) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [rec(title, journal)] } } });
  return (await lib.findDOIFromReferenceDetailed(text)).result?.doi ?? null;
};
const HDSR = 'Harvard Data Science Review';
const TAO = 'Mathematics: The Tao of Data Science';

describe('journal-name words are not title evidence', () => {
  it('rejects the record for another paper in the same journal', async () => {
    expect(await found(`Okafor, H. (2019). Mathematics education after the pandemic. ${HDSR}, 1(2).`, TAO, HDSR)).toBeNull();
  });
  it('rejects it with an abbreviated-free Vancouver reference too', async () => {
    expect(await found(`Okafor H. Mathematics education after the pandemic. ${HDSR}. 2019;1(2).`, TAO, HDSR)).toBeNull();
  });
  it.each([
    ['title in quotes, journal first', `Okafor, H., ${HDSR} 1(2), 2019, "Mathematics education after the pandemic"`],
    ['journal italic marker and no title stop', `Okafor H (2019) Mathematics education after the pandemic, ${HDSR} 1:2`],
  ])('rejects it when the reference is written with %s', async (_n, text) => {
    expect(await found(text, TAO, HDSR)).toBeNull();
  });
  it('rejects a record whose title words the reference writes only in the journal name (no punctuation)', async () => {
    expect(await found(`Okafor H 2019 Mathematics education after the pandemic ${HDSR} 1 2`, 'The Data Science Revolution', HDSR)).toBeNull();
  });
  it('rejects a 3-word record title whose one shared word may sit in the journal name (no punctuation, d-c5133a)', async () => {
    expect(await found(`Okafor H 2019 Mathematics education after the pandemic ${HDSR} 1 2`, TAO, HDSR)).toBeNull();
  });
  it('control: a no-punctuation reference to the record itself is still accepted', async () => {
    expect(await found(`Okafor H 2019 Mathematics The Tao of data science ${HDSR} 1 2`, TAO, HDSR)).toBe('10.1000/tj');
  });
  it('control: accepts the record for its own title', async () => {
    expect(await found(`Okafor, H. (2019). Mathematics: The Tao of data science. ${HDSR}, 1(2).`, TAO, HDSR)).toBe('10.1000/tj');
  });
  it('control: a title that repeats the journal name is still matched', async () => {
    const t = 'Social Psychology as a Science';
    expect(await found(`Okafor, H. (2019). Social psychology as a science. Social Psychology, 50(1), 1-9.`, t, 'Social Psychology')).toBe('10.1000/tj');
  });
});
