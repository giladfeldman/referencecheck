/**
 * v0.10.0 /release review findings: initial-check skips are counted (R2), a group match never
 * overwrites an initial conflict, and organisation acronyms are read the same way by the splitter
 * and the DOI matcher.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const date = (...p: number[]) => ({ 'date-parts': [p] });
const TITLE = 'Estimating the reproducibility of psychological science';
const rec = (author: any[]) => ({ score: 90, type: 'journal-article', DOI: '10.1126/science.aac4716', title: [TITLE], 'container-title': ['Science'], issued: date(2015), published: date(2015), author });
const search = async (ref: string, item: any) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [item] } } });
  return lib.findDOIFromReferenceDetailed(ref);
};

describe('the initial check counts each record surname whose initials it did not compare', () => {
  it('no initial beside the surname: noInitials', async () => {
    const o = await search(`Smith (2015). ${TITLE}. Science, 349(6251).`, rec([{ family: 'Smith', given: 'Karen' }]));
    expect(o.initialsNotRead).toEqual({ order: 0, noInitials: 1, recordGiven: 0 });
  });
  it('a record person with no given name: recordGiven', async () => {
    const o = await search(`Smith, J. (2015). ${TITLE}. Science, 349(6251).`, rec([{ family: 'Smith' }]));
    expect(o.initialsNotRead.recordGiven).toBe(1);
  });
  it('control: a compared initial counts nothing', async () => {
    const o = await search(`Smith, K. (2015). ${TITLE}. Science, 349(6251).`, rec([{ family: 'Smith', given: 'Karen' }]));
    expect(o.initialsNotRead).toEqual({ order: 0, noInitials: 0, recordGiven: 0 });
    expect(o.result?.doi).toBe('10.1126/science.aac4716');
  });
});

describe('a record group never overwrites an initial conflict (d-f55e34)', () => {
  it('"Smith, J. et al. [Open Science Collaboration]" against Karen Smith and the group: author mismatched', async () => {
    const o = await search(`Smith, J. et al. [Open Science Collaboration] (2015). ${TITLE}. Science, 349(6251).`, rec([{ family: 'Smith', given: 'Karen' }, { name: 'Open Science Collaboration' }]));
    const c = o.rejected[0];
    expect(o.result).toBeNull();
    expect(c.reason).toMatch(/^Initial mismatch:/);
    expect(c.authorCheck).toBe('mismatched');
  });
});

describe('organisation acronyms: the splitter and the matcher', () => {
  it('splitAuthorList reads "UNICEF, WHO" as two organisations', () => {
    expect(lib.splitAuthorList('UNICEF, WHO')).toEqual(['UNICEF', 'WHO']);
  });
  it('the matcher reads an acronym opening the author section as the record group of that name', async () => {
    const o = await search(`UNICEF (2015). ${TITLE}. Science, 349(6251).`, rec([{ name: 'UNICEF' }]));
    expect(o.result?.doi).toBe('10.1126/science.aac4716');
    expect(o.result?.authorCheck).toBe('matched');
  });
});
