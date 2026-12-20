/**
 * d-5214c7 (consult 2026-12-11 v0.8.0 round 1, Sol + Sonnet finding 5). The work's publication date
 * was read two ways: `CrossrefResult.publishedDate` from `published` only, the abstract lookup's year
 * from `issued` only. One rule now (`workPublicationDate`: issued, else published, else print, else
 * online). On every recorded Crossref record the two readers agree; the two fallback rows are
 * CONSTRUCTED from a recorded record by deleting one field (no recorded record lacks one).
 */
import { describe, it, expect, jest } from '@jest/globals';
import { readdirSync } from 'node:fs';
import { crossrefFixture } from '../fixtures/crossrefFixture.js';

const getMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: getMock, head: async () => ({ status: 404, headers: {} }), post: async () => { throw new Error('no'); }, isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');
const { workPublicationDate } = await import('../../src/util/workStamp.js');

const FIXTURES = readdirSync('tests/fixtures/crossref').filter((f) => f.endsWith('.json'));
async function both(message: any): Promise<[string | undefined, number | null]> {
  const doi = `${message.DOI}`;
  getMock.mockResolvedValue({ status: 200, data: { message }, headers: {} });
  const v = await lib.validateDOI(doi);
  const a = await lib.fetchAbstract(doi, { sources: ['crossref'], httpGet: async () => ({ message }) });
  return [v.data?.publishedDate, a.year];
}

describe('one publication date for every reader', () => {
  it.each(FIXTURES)('%s: the record reader and the abstract lookup agree', async (file) => {
    const message = crossrefFixture(file).data.message;
    const [date, year] = await both(message);
    expect(date).toBe(workPublicationDate(message));
    expect(year).toBe(date ? Number(date.slice(0, 4)) : null);
  });
  it('CONSTRUCTED: no `published` (issued only): the record reader gives issued', async () => {
    const m = structuredClone(crossrefFixture('not-retracted.json').data.message);
    delete m.published;
    m.DOI = `${m.DOI}-noPublished`; // a DOI not yet in validateDOI's cache
    getMock.mockResolvedValue({ status: 200, data: { message: m }, headers: {} });
    const v = await lib.validateDOI(m.DOI);
    expect(v.data?.publishedDate).toBe(workPublicationDate(crossrefFixture('not-retracted.json').data.message));
    expect(v.data?.publishedDate).toBeTruthy();
  });
  it('CONSTRUCTED: no `issued` (published only): the abstract year comes from published', async () => {
    const m = structuredClone(crossrefFixture('not-retracted.json').data.message);
    const expected = Number(String(workPublicationDate(m)).slice(0, 4));
    delete m.issued;
    const a = await lib.fetchAbstract(m.DOI, { sources: ['crossref'], httpGet: async () => ({ message: m }) });
    expect(a.year).toBe(expected);
  });
});
