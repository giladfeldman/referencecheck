/**
 * Parts of one work, read one way for DOI matching and deduplication (0.9.0, src/util/parts.ts).
 * Class: "two works whose titles differ only by the part they name are taken as one". Members:
 * roman numerals above X after "Part" (d-971a27), letter parts (d-26092a), and deduplication,
 * which read no part at all (d-980372: Part I / Part II, Part 1 / Part 2, Part A / Part B), plus a
 * notice and the paper it is about. Each "rejected" / "kept apart" case failed on 6c182f8 except
 * Part XIV / Part 15 and Part A / Part 1 in DOI matching (rejected before and kept so); the
 * others are controls.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
const axiosPostMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: axiosGetMock, head: jest.fn(), post: axiosPostMock, isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

beforeEach(() => {
  axiosGetMock.mockReset();
  axiosPostMock.mockReset();
  axiosPostMock.mockRejectedValue(new Error('simple text query unavailable'));
});

const TITLE = 'Social norms and organizational behavior in rural cooperatives';
const accepts = async (reference: string, recordTitle: string) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [{
    DOI: '10.1000/found', score: 90, title: [recordTitle], subtitle: [],
    author: [{ family: 'Okafor', given: 'Zara' }, { family: 'Lindqvist', given: 'Maja' }],
    published: { 'date-parts': [[2014, 1, 1]] },
  }] } } });
  return (await lib.findDOIFromReference(reference))?.doi === '10.1000/found';
};
const ref = (part: string) => `Okafor, Z., & Lindqvist, M. (2014). ${TITLE}, ${part}. Journal of Sleep Research, 3, 1-9.`;

describe('DOI matching: the part written against the record\'s part', () => {
  it.each([
    ['Part XI against the record of Part XII', 'part XI', `${TITLE}, Part XII`],
    ['Part XIV against the record of Part 15', 'part XIV', `${TITLE}, Part 15`],
    ['Part B against the record of Part A', 'part B', `${TITLE}, Part A`],
    ['Part C against the record of Part D', 'Part C', `${TITLE}, Part D`],
    ['Part A against the record of Part 1 (as 0.8.0 read it)', 'Part A', `${TITLE}, Part 1`],
  ])('%s is rejected', async (_n, written, record) => {
    expect(await accepts(ref(written), record)).toBe(false);
  });
  it.each([
    ['Part XII against Part 12', 'part XII', `${TITLE}, Part 12`],
    ['Part XII against Part XII', 'Part XII', `${TITLE}, Part XII`],
    ['Part A against Part A', 'Part A', `${TITLE}, Part A`],
    ['Part II against Part II', 'Part II', `${TITLE}, Part II`],
  ])('%s is accepted', async (_n, written, record) => {
    expect(await accepts(ref(written), record)).toBe(true);
  });
});

const CONFIG = { threshold: 0.85, authorWeighting: 0.4, titleWeighting: 0.4 };
const r = (title: string) => ({ normalized_title: title, normalized_authors: ['Okafor, Z.', 'Lindqvist, M.'], normalized_year: '2014' });
const same = (t1: string, t2: string) => lib.calculateSimilarity(r(t1), r(t2), CONFIG) >= CONFIG.threshold;

const APART: [string, string, string][] = [
    ['Part I and Part II', `${TITLE}. Part I`, `${TITLE}. Part II`],
    ['Part 1 and Part 2', `${TITLE}, part 1`, `${TITLE}, part 2`],
    ['Part A and Part B', `${TITLE}: Part A`, `${TITLE}: Part B`],
    ['Part XI and Part XII', `${TITLE}, Part XI`, `${TITLE}, Part XII`],
    ['a final II and III', `${TITLE} II`, `${TITLE} III`],
    ['a corrigendum and its paper', `Corrigendum: ${TITLE}`, TITLE],
    ['a retraction notice and its paper', `Retraction notice to "${TITLE}"`, TITLE],
    ['an erratum and its paper', `Erratum to: ${TITLE}`, TITLE],
    ['a letter part and a numbered part', `${TITLE}, Part A`, `${TITLE}, Part 1`],
];
const ONE_WORK: [string, string, string][] = [
    ['one part written two ways', `${TITLE}. Part II`, `${TITLE}, part 2`],
    ['the same part', `${TITLE}. Part I`, `${TITLE}. Part I`],
    ['a part on one side only', `${TITLE}. Part I`, TITLE],
    ['two notices of one paper', `Corrigendum: ${TITLE}`, `Erratum: ${TITLE}`],
    ['a numeral inside both titles', 'Type II diabetes in rural cooperatives', 'Type II diabetes in rural cooperatives'],
    ['a retracted article marked as such', `RETRACTED: ${TITLE}`, TITLE],
  ['a title opening with a notice word, twice', 'Correction for attenuation in panel surveys', 'Correction for attenuation in panel surveys'],
  ['a work named Withdrawal of, twice', 'Withdrawal of antiepileptic drugs in remission', 'Withdrawal of antiepileptic drugs in remission'],
];

/** What the consumer passes as normalized_title: lowercased, every non-word character removed. */
const consumerForm = (t: string) => t.toLowerCase().replace(/[^\w\s]/g, '').trim();

describe('deduplication: titles that name two works', () => {
  it.each(APART)('%s are kept apart', (_n, a, b) => {
    expect(same(a, b)).toBe(false);
  });
  it.each(ONE_WORK)('%s are one work', (_n, a, b) => {
    expect(same(a, b)).toBe(true);
  });
});

// 0.9.0: the consumer strips punctuation before deduplication, so "Corrigendum:" arrives as
// "corrigendum". Every pair must get the same answer in that form (red on bad50dd for the three
// notice pairs).
describe('deduplication: the same titles as the consumer passes them', () => {
  it.each(APART)('%s are kept apart', (_n, a, b) => {
    expect(same(consumerForm(a), consumerForm(b))).toBe(false);
  });
  it.each(ONE_WORK)('%s are one work', (_n, a, b) => {
    expect(same(consumerForm(a), consumerForm(b))).toBe(true);
  });
  // A longer title makes the notice words a smaller share of the text, so similarity alone no
  // longer keeps them apart (bad50dd merged all three at this length).
  it.each(['Corrigendum: ', 'Retraction notice to ', 'Erratum to: ', 'Expression of concern: '])('"%s<long title>" and the paper are kept apart', (lead) => {
    const LONG = 'Social norms, reciprocity and organizational behavior in rural agricultural cooperatives across three regions';
    expect(same(consumerForm(lead + LONG), consumerForm(LONG))).toBe(false);
  });
  it('a stripped notice word followed by other words is not a notice of the paper', () => {
    expect(same(consumerForm(`Correction for ${TITLE}`), consumerForm(TITLE))).toBe(true);
  });
});
