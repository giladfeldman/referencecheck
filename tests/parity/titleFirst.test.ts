/**
 * 0.9.0 (d-6f2dce): a reference that starts with its title has no author list; its first title
 * word is not a surname. The record is then decided by title and year, not rejected because
 * "Bounded" or "Social" is not the record's author.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const rec = (title: string, year = 2019) => ({
  DOI: '10.1000/tf', score: 90, type: 'journal-article', title: [title], 'container-title': ['Journal of Rural Studies'],
  author: [{ given: 'Peter', family: 'Jones' }, { given: 'Ana', family: 'Ruiz' }], issued: { 'date-parts': [[year]] }, published: { 'date-parts': [[year]] },
});
const outcome = async (text: string, title: string) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [rec(title)] } } });
  return lib.findDOIFromReferenceDetailed(text);
};

describe('a reference that starts with its title', () => {
  it.each([
    ['title. (year). journal', 'Social norms and cooperative behavior in rural cooperatives. (2019). Journal of Rural Studies, 12(3), 45-67.', 'Social norms and cooperative behavior in rural cooperatives'],
    ['title. journal, year', 'Bounded rationality in agricultural credit markets. Journal of Rural Studies, 12, 45-67, 2019.', 'Bounded rationality in agricultural credit markets'],
    ['title (year) journal', 'Trust and reciprocity among smallholder farmers (2019) Journal of Rural Studies 12:45-67.', 'Trust and reciprocity among smallholder farmers'],
  ])('%s: accepted on title and year, author not_comparable', async (_n, text, title) => {
    const o = await outcome(text, title);
    expect(o.result?.doi).toBe('10.1000/tf');
  });
  it.each([
    ['Moral Hazard. (2019). journal', 'Moral Hazard. (2019). Journal of Rural Studies, 12(3), 45-67.', 'Moral Hazard'],
    ['Credit Rationing (2019) journal', 'Credit Rationing (2019) Journal of Rural Studies 12:45-67.', 'Credit Rationing'],
  ])('a two-word title-case title (d-380dfb), %s: accepted', async (_n, text, title) => {
    const o = await outcome(text, title);
    expect(o.result?.doi).toBe('10.1000/tf');
  });
  it('control: an author list that does not match still rejects', async () => {
    const o = await outcome('Smith, J., & Becker, T. (2019). Trust and reciprocity among smallholder farmers. Journal of Rural Studies, 12, 45-67.', 'Trust and reciprocity among smallholder farmers');
    expect(o.result).toBeNull();
  });
});
