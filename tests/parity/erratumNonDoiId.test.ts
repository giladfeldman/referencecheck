/**
 * d-0d6bea, the PMID member (2026-12-20): an `updated-by` correction entry whose DOI field holds
 * something that is not a DOI (a PMID, junk) was reported as the erratum's DOI. CONSTRUCTED from
 * the real record 10.1088/1361-6595/aaebdb (fixture corrected.json; its real correction is
 * 10.1088/1361-6595/ab245f): no real Crossref record with a PMID there was found. The notice still
 * counts; only the DOI is left out. Watched failing first.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { readFileSync } from 'node:fs';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn(), isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

beforeEach(() => axiosGetMock.mockReset());
const withId = (id: string) => {
  const rec = JSON.parse(readFileSync('tests/fixtures/crossref/corrected.json', 'utf8'));
  rec.message['updated-by'] = [{ ...rec.message['updated-by'][0], DOI: id }];
  axiosGetMock.mockResolvedValue({ status: 200, data: rec });
};
const errata = async () => (await lib.checkReferenceForReplies({ id: 'r', raw_text: 'x', doi: '10.1088/1361-6595/aaebdb' }))
  .filter((i: any) => i.code === 'HAS_ERRATA');

describe('an erratum entry whose id is not a DOI', () => {
  it.each(['31234567', 'PMID: 31234567', 'not a doi'])('constructed %j: counted, no replyDOI', async (id) => {
    withId(id);
    const e = await errata();
    expect(e).toHaveLength(1);
    expect(e[0].metadata.replyDOI).toBeUndefined();
  });
  it('real control: 10.1088/1361-6595/ab245f is the reported DOI', async () => {
    withId('10.1088/1361-6595/ab245f');
    expect((await errata())[0].metadata.replyDOI).toBe('10.1088/1361-6595/ab245f');
  });
});
