/**
 * d-7a322a (0.12.0): every per-reference check says which DOI it asked about, how it was read, and
 * which other fields name another work; and a shortDOI in `doi` is resolved before a suggestion is
 * used, in every check alike. The page ending and its registration are real (10.3389/fpsyg.2017.01234/full
 * is not registered, the DOI without /full is; doi.org, 2026-12-09), as is 10/gt3vmw -> 10.1111/ecin.13244.
 * The combinations of fields are CONSTRUCTED.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const getMock = jest.fn<any>();
const headMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: getMock, head: headMock, post: jest.fn(), isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');
lib.setLogger(null);

const httpError = (status: number, data?: unknown) =>
  Object.assign(new Error(`status ${status}`), { isAxiosError: true, response: { status, data, headers: {} } });
const asked = () => getMock.mock.calls.map((c: any[]) => decodeURIComponent(String(c[0]))).filter((u) => !u.includes('api/handles'));
beforeEach(() => {
  lib.clearShortDoiCache();
  getMock.mockReset();
  headMock.mockReset();
  headMock.mockImplementation(async (url: string) => {
    if (String(url).toLowerCase().endsWith('/10/gt3vmw')) return { status: 301, headers: { location: 'https://doi.org/10.1111/ECIN.13244' } };
    throw httpError(404);
  });
  getMock.mockImplementation(async (url: string) => {
    const u = String(url);
    if (u.includes('api/handles')) return /\/full/iu.test(u) ? Promise.resolve({ status: 404, data: { responseCode: 100 }, headers: {} }) : { status: 200, data: { responseCode: 1 }, headers: {} };
    if (u.includes('europepmc')) return { status: 200, data: { hitCount: 0, resultList: { result: [] } }, headers: {} };
    throw httpError(404, 'Resource not found.');
  });
});

const base = { id: 'r1', raw_text: 'Smith, J. (2020). A work. Journal of Things, 1, 1-2.' };
const CHECKS: Array<[string, (ref: any) => Promise<any>]> = [
  ['expression of concern', (r) => lib.checkReferenceForEOCDetailed(r)],
  ['replies', (r) => lib.checkReferenceForRepliesDetailed(r)],
  ['preprint', (r) => lib.checkReferenceForPreprintDetailed(r)],
  ['open access', (r) => lib.checkReferenceForOpenAccessDetailed(r)],
];
describe.each(CHECKS)('%s', (_name, run) => {
  it('a DOI used as written', async () => {
    const r = await run({ ...base, doi: '10.1234/rc-own' });
    expect(r.doiRead).toEqual({ doi: '10.1234/rc-own', field: 'doi', written: '10.1234/rc-own' });
  });
  it('a page ending dropped is said', async () => {
    const r = await run({ ...base, doi: '10.3389/fpsyg.2017.01234/full' });
    expect(r.doiRead).toEqual({ doi: '10.3389/fpsyg.2017.01234', field: 'doi', written: '10.3389/fpsyg.2017.01234/full', derived: 'page_ending_removed' });
  });
  it('a shortDOI in doi is resolved and asked about, not the suggestion beside it', async () => {
    const r = await run({ ...base, doi: '10/gt3vmw', suggested_doi: '10.1234/rc-suggested' });
    expect(r.doiRead).toMatchObject({ field: 'doi', written: '10/gt3vmw', derived: 'short_doi_expanded', conflicts: [{ field: 'suggested_doi', doi: '10.1234/rc-suggested' }] });
    expect(r.doiRead.doi.toLowerCase()).toBe('10.1111/ecin.13244');
    expect(r.doiSkipped).toBeUndefined();
    expect(asked().length).toBeGreaterThan(0);
    expect(asked().filter((u) => u.includes('rc-suggested'))).toEqual([]);
  });
  it('a link to another work is a conflict; the same DOI in another form is not', async () => {
    const other = await run({ ...base, doi: '10.1234/rc-own', url: 'https://doi.org/10.1234/rc-other' });
    expect(other.doiRead.conflicts).toEqual([{ field: 'url', doi: '10.1234/rc-other' }]);
    const same = await run({ ...base, doi: '10.1234/RC-own', url: 'https://doi.org/10.1234/rc-own/pdf' });
    expect(same.doiRead.conflicts).toBeUndefined();
  });
  it('control: no DOI, or one that cannot be resolved: no DOI is named', async () => {
    expect((await run(base)).doiRead).toBeUndefined();
    const r = await run({ ...base, doi: '10/zzzz9' });
    expect(r.doiRead).toBeUndefined();
    expect(r.complete).toBe(false);
  });
});

describe('journal metadata', () => {
  it('names the DOI read and a conflict, with no request', async () => {
    const r = await lib.extractJournalMetadata({ ...base, doi: '10.1234/rc-own', suggested_doi: '10.1234/rc-other' }, false);
    expect(r.doiRead).toEqual({ doi: '10.1234/rc-own', field: 'doi', written: '10.1234/rc-own', conflicts: [{ field: 'suggested_doi', doi: '10.1234/rc-other' }] });
    expect(getMock).not.toHaveBeenCalled();
    expect(headMock).not.toHaveBeenCalled();
  });
  // v0.12.0 review, round 1: OpenAlex was asked about a DOI the answer did not name, or about the suggestion.
  it('names the DOI OpenAlex was asked about: a page ending dropped', async () => {
    const r = await lib.extractJournalMetadata({ ...base, doi: '10.3389/fpsyg.2017.01234/full' });
    expect(asked().some((u) => u.includes('openalex') && u.endsWith('10.3389/fpsyg.2017.01234'))).toBe(true);
    expect(r.doiRead).toEqual({ doi: '10.3389/fpsyg.2017.01234', field: 'doi', written: '10.3389/fpsyg.2017.01234/full', derived: 'page_ending_removed' });
  });
  it('a shortDOI in doi is asked about, not the suggestion beside it, and its record is used', async () => {
    const ref = { ...base, doi: '10/gt3vmw', suggested_doi: '10.1234/rc-suggested' };
    const r = await lib.extractJournalMetadata(ref);
    expect(r.doiRead).toMatchObject({ field: 'doi', derived: 'short_doi_expanded' });
    expect(asked().filter((u) => u.includes('rc-suggested'))).toEqual([]);
    const own = await lib.extractJournalMetadata({ ...ref, doi_crossref_data: { DOI: '10.1111/ecin.13244', 'container-title': ['Economic Inquiry'] } }, false);
    expect(own.journal).toBe('Economic Inquiry');
    const other = await lib.extractJournalMetadata({ ...ref, doi_crossref_data: { DOI: '10.1234/rc-suggested', 'container-title': ['Another Journal'] } }, false);
    expect(other.journal).not.toBe('Another Journal');
    expect((await lib.extractJournalMetadata(ref, false)).doiRead).toBeUndefined();
  });
});
