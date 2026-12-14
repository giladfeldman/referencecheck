/**
 * 0.9.0 (d-db9033, v0.3.0 review 11 consult F4): a record whose title is one word ("Data") was
 * not compared at all, so any reference by the same authors in the same year took its DOI
 * ("Data trends now"). It is now compared back: the reference's own title must be mostly the
 * record's, the same allowance as for longer titles (60% of the reference's title words), and
 * that mismatch is not softened by the short-title allowance. Red on a8b3f4e: accepted.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const rec = (title: string) => ({
  DOI: '10.1000/short', score: 90, type: 'journal-article', title: [title], 'container-title': ['Journal of Labor Studies'],
  author: [{ given: 'Hannah', family: 'Okafor' }, { given: 'Mats', family: 'Lindqvist' }],
  issued: { 'date-parts': [[2019]] }, published: { 'date-parts': [[2019]] },
});
const found = async (text: string, title: string) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [rec(title)] } } });
  return (await lib.findDOIFromReferenceDetailed(text)).result?.doi ?? null;
};
const ref = (title: string) => `Okafor, H., & Lindqvist, M. (2019). ${title}. Journal of Labor Studies, 12(3), 45-67.`;

describe('a one-word record title that the reference title extends is another work', () => {
  it.each([
    ['"Data" for "Data trends now" (the consult case)', 'Data', 'Data trends now'],
    ['"Resilience" for a five-word title', 'Resilience', 'Resilience in rural agricultural cooperatives'],
  ])('%s', async (_n, record, written) => {
    expect(await found(ref(written), record)).toBeNull();
  });
  it('a three-word record title sharing one word with a readable, different reference title', async () => {
    expect(await found(ref('Migrant labour in rural Kenya'), 'Migrant wage dynamics')).toBeNull();
  });
  it.each([
    ['the same one-word title', 'Resilience', 'Resilience'],
    ['a two-word record title extended within the allowance', 'Labour migration', 'Labour migration and remittances'],
  ])('control: %s is accepted', async (_n, record, written) => {
    expect(await found(ref(written), record)).toBe('10.1000/short');
  });
});
