/**
 * v0.3.0 review, attempt 11 (2026-11-19). Class: "an author section that can be read two ways
 * is read one way only, and the right surname is lost". Round 11 read "Michael J. LaCour" as
 * given-first by dropping the Vancouver reading whenever the word after a single initial was
 * capitalised and followed by "and", "&" or ", Capital"; a one-author Vancouver reference whose
 * title starts that way ("Hoddy K. Sleep and memory ...") then had its title word read as the
 * surname, and its right DOI was rejected (0.2.x accepted it). Both readings are now kept.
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
// A record of a cited author carries that author's given name, as Crossref records do (round 17).
const { givenNameFor } = await import('../labelled/givenName.mjs');

beforeEach(() => {
  axiosGetMock.mockReset();
  axiosPostMock.mockReset();
  axiosPostMock.mockRejectedValue(new Error('simple text query unavailable'));
});

const accepts = async (text: string, title: string, families: string[], year: number) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [{
    DOI: '10.1000/found', score: 90, title: [title], author: families.map((f) => ({ family: f, given: givenNameFor(text, f) })),
    published: { 'date-parts': [[year, 1, 1]] },
  }] } } });
  return (await lib.findDOIFromReference(text))?.doi === '10.1000/found';
};

describe('one Vancouver author whose title starts like a name', () => {
  it.each([
    ['Hoddy K. Sleep and memory in adults. Lancet. 2019;393:1-9', 'Sleep and memory in adults'],
    ['Hoddy K. Diabetes and heart disease. Lancet. 2019;393:1-9', 'Diabetes and heart disease'],
    ['Hoddy K. Diabetes, Obesity and cardiovascular risk. Lancet. 2019;393:1-9', 'Diabetes, obesity and cardiovascular risk'],
    ['Hoddy K. Cancer, Heart disease and sleep. Lancet. 2019;393:1-9', 'Cancer, heart disease and sleep'],
    ['Hoddy K. Sleep & memory in adults. Lancet. 2019;393:1-9', 'Sleep & memory in adults'],
    ['Hoddy K. Sleep. Lancet. 2019;393:1-9', 'Sleep'],
  ])('%j: the right DOI is accepted', async (text, title) => {
    expect(await accepts(text, title, ['Hoddy'], 2019)).toBe(true);
  });
  it('another author with the same title and year is still rejected', async () => {
    expect(await accepts('Brown K. Sleep and memory in adults. Lancet. 2019;393:1-9', 'Sleep and memory in adults', ['Hoddy'], 2019)).toBe(false);
  });
});

describe('given-first names with a middle initial', () => {
  it.each([
    ['Michael J. LaCour, Donald P. Green. When contact changes minds. Science. 2014;346:1366-9', ['LaCour', 'Green']],
    ['Michael J. LaCour and Donald P. Green. When contact changes minds. Science. 2014;346:1366-9', ['LaCour', 'Green']],
    ['Michael J. LaCour. When contact changes minds. Science. 2014;346:1366-9', ['LaCour']],
  ])('%j: the right DOI is accepted', async (text, families) => {
    expect(await accepts(text, 'When contact changes minds', families, 2014)).toBe(true);
  });
  it('a record by another author is rejected', async () => {
    expect(await accepts('Michael J. LaCour. When contact changes minds. Science. 2014;346:1366-9', 'When contact changes minds', ['Broockman'], 2014)).toBe(false);
  });
  // review attempt 12: a surname of another shape after the middle initial
  it.each([
    ['Michael J. van der Berg, Donald P. Green (2014). When contact changes minds. Science.', ['van der Berg', 'Green']],
    ['Michael J. de Rooij, Donald P. Green (2014). When contact changes minds. Science.', ['de Rooij', 'Green']],
    ['Michael J. de Rooij (2014). When contact changes minds. Science.', ['de Rooij']],
    ['Michael J. Van Dyke and Donald P. Green (2014). When contact changes minds. Science.', ['Van Dyke', 'Green']],
    ['Maria J. Garcia Marquez, Ana B. Lopez (2014). When contact changes minds. Science.', ['Garcia Marquez', 'Lopez']],
    ['Alex J. K. Smith. When contact changes minds. Science. 2014.', ['Smith']],
    ['Jordan B. K. Fishman and Eric A. Berg. When contact changes minds. Science. 2014.', ['Fishman', 'Berg']],
    ['Michael J. LaCour Jr. When contact changes minds. Science. 2014.', ['LaCour']],
    ['Michael J. LaCour 2014. When contact changes minds. Science.', ['LaCour']],
  ])('%j: the right DOI is accepted', async (text, families) => {
    expect(await accepts(text, 'When contact changes minds', families, 2014)).toBe(true);
  });
});

describe('a record by an author named like the title is not the cited work', () => {
  it.each([
    // the second reading of an ambiguous section ("Sleep") may be a title word
    'Hoddy K. Sleep and memory in adults. Lancet. 2019;393:1-9',
    // after "et al." the section is a Vancouver list, never a given-first name
    'Hoddy K, et al. Sleep and memory in adults. Lancet. 2019;393:1-9',
  ])('%j vs a record by Sleep: rejected', async (text) => {
    expect(await accepts(text, 'Sleep and memory in adults', ['Sleep'], 2019)).toBe(false);
  });
  it('the right record of the et al. reference is accepted', async () => {
    expect(await accepts('Hoddy K, et al. Sleep and memory in adults. Lancet. 2019;393:1-9', 'Sleep and memory in adults', ['Hoddy', 'Brown'], 2019)).toBe(true);
  });
});
