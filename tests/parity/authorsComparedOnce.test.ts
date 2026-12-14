/**
 * 0.9.0 (d-a652d9): the author check is not_comparable only when none of the record's authors
 * could be compared with the reference. One record author in the reference's script that was
 * compared and differs is a mismatch, however many others are in another script. Red on
 * 0d02f4d: two Han-script authors outnumbered the compared one, so the record was accepted on
 * its title alone.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const TITLE = 'Social norms and cooperative behavior in rural agricultural cooperatives';
const rec = (author: Array<{ given?: string; family: string }>) => ({
  DOI: '10.1000/mixed', score: 90, type: 'journal-article', title: [TITLE], 'container-title': ['Journal of Rural Studies'],
  author, issued: { 'date-parts': [[2019]] }, published: { 'date-parts': [[2019]] },
});
const found = async (text: string, author: Array<{ given?: string; family: string }>) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [rec(author)] } } });
  return (await lib.findDOIFromReferenceDetailed(text)).result?.doi ?? null;
};
const HAN = [{ family: '李', given: '明' }, { family: '王', given: '芳' }];
const ref = (authors: string) => `${authors} (2019). ${TITLE}. Journal of Rural Studies, 12(3), 45-67.`;

describe('one compared author that differs is a mismatch', () => {
  it('rejects a record by Li, Wang and Jones for a reference by Smith and Becker', async () => {
    expect(await found(ref('Smith, J., & Becker, T.'), [...HAN, { given: 'Peter', family: 'Jones' }])).toBeNull();
  });
  it('control: accepts it for a reference by Jones', async () => {
    expect(await found(ref('Jones, P.'), [...HAN, { given: 'Peter', family: 'Jones' }])).toBe('10.1000/mixed');
  });
  it('control: a record whose authors are all in another script is still not_comparable and decided by the title', async () => {
    expect(await found(ref('Smith, J., & Becker, T.'), HAN)).toBe('10.1000/mixed');
  });
});
