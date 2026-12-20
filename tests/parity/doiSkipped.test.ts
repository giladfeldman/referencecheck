/**
 * d-d13463 (consult 2026-12-10 v0.6.0 round 6, Sonnet 1). A reference whose `doi` field is not a
 * DOI ("n/a"), or a shortDOI next to a full DOI elsewhere, is checked under its `suggested_doi` or
 * its doi.org link. Every per-reference check answered about that DOI without saying the author's
 * own field was passed over. Each now reports `doiSkipped`. CONSTRUCTED reference shapes; every
 * source answers "no record" (the answers are not what is tested here).
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const getMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: getMock, head: async () => ({ status: 404, headers: {} }), post: async () => { throw new Error('no'); }, isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const httpError = (status: number, data?: unknown) =>
  Object.assign(new Error(`status ${status}`), { isAxiosError: true, response: { status, data, headers: {} } });
beforeEach(() => {
  getMock.mockReset();
  getMock.mockImplementation(async (url: string) => {
    const u = String(url);
    if (u.includes('europepmc')) return { status: 200, data: { hitCount: 0, resultList: { result: [] } }, headers: {} };
    if (u.includes('api.openalex.org')) return { status: 200, data: { results: [] }, headers: {} };
    if (u.includes('doi.org/api/handles')) return { status: 200, data: { responseCode: 1 }, headers: {} };
    throw httpError(404, 'Resource not found.');
  });
});

const CHECKS: Array<[string, (ref: any) => Promise<any>]> = [
  ['expression of concern', (r) => lib.checkReferenceForEOCDetailed(r)],
  ['replies', (r) => lib.checkReferenceForRepliesDetailed(r)],
  ['preprint', (r) => lib.checkReferenceForPreprintDetailed(r)],
  ['open access', (r) => lib.checkReferenceForOpenAccessDetailed(r)],
  ['journal metadata', (r) => lib.extractJournalMetadata(r, false)],
];
const base = { id: 'r1', raw_text: 'Smith, J. (2020). A work. Journal of Things, 1, 1-2.' };

describe.each(CHECKS)('%s', (_name, run) => {
  it('a doi field that is no DOI, checked under suggested_doi: says so', async () => {
    const r = await run({ ...base, doi: 'n/a', suggested_doi: '10.1234/rc-suggested' });
    expect(r.doiSkipped).toEqual([{ field: 'doi', written: 'n/a' }]);
  });
  it('a shortDOI in doi passed over for the full DOI in a doi.org link: says so', async () => {
    const r = await run({ ...base, doi: '10/abcd', url: 'https://doi.org/10.1234/rc-link' });
    expect(r.doiSkipped).toEqual([{ field: 'doi', written: '10/abcd' }]);
  });
  it('control: the DOI checked is the one in the doi field: no note', async () => {
    const r = await run({ ...base, doi: '10.1234/rc-own', suggested_doi: '10.1234/rc-other' });
    expect(r.doiSkipped).toBeUndefined();
  });
  it('control: a publisher page in url holds no DOI: not a skipped field', async () => {
    const r = await run({ ...base, url: 'https://journal.example.org/article/1', suggested_doi: '10.1234/rc-suggested' });
    expect(r.doiSkipped).toBeUndefined();
  });
});

describe('skippedDoiFields', () => {
  it('a doi.org link in url passed over for suggested_doi is named too', () => {
    expect(lib.skippedDoiFields({ doi: 'none', url: 'https://doi.org/10/xyz', suggested_doi: '10.1234/rc-s' }))
      .toEqual([{ field: 'doi', written: 'none' }, { field: 'url', written: 'https://doi.org/10/xyz' }]);
  });
  it('no DOI at all: nothing skipped', () => {
    expect(lib.skippedDoiFields({ doi: 'n/a' })).toEqual([]);
  });
});
