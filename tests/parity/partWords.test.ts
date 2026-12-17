/**
 * v0.9.0 consult round 1: the word for "part" in other languages. Schmidt's bibliography cites
 * "Sicherheits- und Rückhalteeinrichtungen für Mehrzweckanlagen, Teil 1" (10.1002/cite.201100002)
 * and "..., Teil 2" (10.1002/cite.201100003): the matcher accepted Teil 1 for Teil 2, and the
 * deduplication scored the pair 0.905 (threshold 0.85). Members: German Teil, French Partie,
 * Spanish/Italian/Portuguese Parte, Dutch Deel, Polish Część; one test each, for matching and
 * for deduplication.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const SCHMIDT = 'Sicherheits- und Rückhalteeinrichtungen für Mehrzweckanlagen';
const accepts = async (reference: string, recordTitle: string) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [{
    DOI: '10.1002/cite.201100002', score: 90, type: 'journal-article', title: [recordTitle],
    author: [{ family: 'Schmidt', given: 'Jürgen' }], published: { 'date-parts': [[2011, 3]] }, issued: { 'date-parts': [[2011, 3]] },
  }] } } });
  return (await lib.findDOIFromReference(reference))?.doi === '10.1002/cite.201100002';
};
const ref = (title: string) => `Schmidt, J. (2011). ${title}. Chemie Ingenieur Technik, 83, 1-9.`;
const CONFIG = { threshold: 0.85, authorWeighting: 0.4, titleWeighting: 0.4 };
const r = (title: string) => ({ normalized_title: title, normalized_authors: ['Schmidt, J.'], normalized_year: '2011' });
const same = (a: string, b: string) => lib.calculateSimilarity(r(a), r(b), CONFIG) >= CONFIG.threshold;

const WORDS = ['Teil', 'Partie', 'Parte', 'Deel', 'Część'];

describe('the part word in other languages: DOI matching', () => {
  it.each(WORDS)('%s: part 2 against the record of part 1 is rejected', async (w) => {
    expect(await accepts(ref(`${SCHMIDT}, ${w} 2`), `${SCHMIDT}, ${w} 1`)).toBe(false);
  });
  it.each(WORDS)('control: %s, part 1 against part 1 is accepted', async (w) => {
    expect(await accepts(ref(`${SCHMIDT}, ${w} 1`), `${SCHMIDT}, ${w} 1`)).toBe(true);
  });
});

describe('the part word in other languages: deduplication', () => {
  it.each(WORDS)('%s: parts 1 and 2 are kept apart', (w) => {
    expect(same(`${SCHMIDT}, ${w} 1`, `${SCHMIDT}, ${w} 2`)).toBe(false);
  });
  it.each(WORDS)('control: %s, part 1 twice is one work', (w) => {
    expect(same(`${SCHMIDT}, ${w} 1`, `${SCHMIDT}, ${w} 1`)).toBe(true);
  });
});
