/**
 * d-ccd7b2 (consult 2026-12-10 v0.6.0 round 5, Sol 3): a preprint whose Crossref relation names
 * its published version by a shortDOI ("10/gt3vmw", declared as a DOI) was read as naming none.
 * The shortDOI is now expanded through doi.org. CONSTRUCTED records (no real record with a
 * shortDOI relation found); doi.org's answers mocked in the shape of the shortDOI tests.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const getMock: any = jest.fn<any>();
const headMock: any = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: getMock, head: headMock, post: jest.fn<any>(), isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const FULL = '10.1234/published.5';
const notFound = () => Object.assign(new Error('404'), { isAxiosError: true, response: { status: 404, data: 'Resource not found.', headers: {} } });
const record = (doi: string, extra: any) => ({ status: 200, data: { message: { DOI: doi, type: 'posted-content', subtype: 'preprint', posted: { 'date-parts': [[2020, 1, 2]] }, relation: { 'is-preprint-of': [{ id: '10/gt3vmw', 'id-type': 'doi', 'asserted-by': 'subject' }] }, ...extra } } });

beforeEach(() => {
  getMock.mockReset(); headMock.mockReset(); lib.clearShortDoiCache();
  headMock.mockImplementation(async (url: string) => (String(url).includes('10/gt3vmw') ? { status: 301, headers: { location: `https://doi.org/${FULL}` } } : { status: 404, headers: {} }));
});

describe('a preprint relation naming its published version by a shortDOI', () => {
  it('CONSTRUCTED a preprint on an unlisted prefix: the expanded DOI is named', async () => {
    getMock.mockImplementation(async (url: string) => {
      if (String(url).includes(encodeURIComponent('10.5555/pre.1')) || String(url).includes('10.5555/pre.1')) return record('10.5555/pre.1', {});
      throw notFound();
    });
    const r = await lib.checkReferenceForPreprintDetailed({ id: 'r', doi: '10.5555/pre.1' });
    const issue = r.issues.find((i: any) => i.code === 'IS_PREPRINT');
    expect(issue?.metadata?.publishedDOI).toBe(FULL);
    expect(issue?.suggestion).toContain(FULL);
  });

  it('CONSTRUCTED a preprint on a known server prefix (PsyArXiv): the expanded DOI is named', async () => {
    const DOI = '10.31234/osf.io/abcd5';
    getMock.mockImplementation(async (url: string) => {
      if (String(url).includes(encodeURIComponent(DOI)) || String(url).includes(DOI)) return record(DOI, {});
      throw notFound();
    });
    const r = await lib.checkReferenceForPreprintDetailed({ id: 'r', doi: DOI });
    const issue = r.issues.find((i: any) => i.code === 'IS_PREPRINT');
    expect(issue?.metadata?.publishedDOI).toBe(FULL);
  });

  it('control: a shortDOI doi.org does not know names nothing', async () => {
    headMock.mockResolvedValue({ status: 404, headers: {} });
    getMock.mockImplementation(async (url: string) => {
      if (String(url).includes('/api/handles/')) return { status: 404, data: { responseCode: 100 } };
      if (String(url).includes('10.5555/pre.1') || String(url).includes(encodeURIComponent('10.5555/pre.1'))) return record('10.5555/pre.1', {});
      throw notFound();
    });
    const r = await lib.checkReferenceForPreprintDetailed({ id: 'r', doi: '10.5555/pre.1' });
    const issue = r.issues.find((i: any) => i.code === 'IS_PREPRINT');
    expect(issue).toBeDefined();
    expect(issue?.metadata?.publishedDOI).toBeUndefined();
  });
});

describe('every other relation reader expands a shortDOI entry too (the class)', () => {
  const answer = (records: Record<string, any>) => async (url: string) => {
    for (const [doi, body] of Object.entries(records)) if (String(url).includes(encodeURIComponent(doi)) || String(url).endsWith(doi)) return { status: 200, data: { message: body } };
    throw notFound();
  };
  it('CONSTRUCTED has-reply: the reply named by a shortDOI is named', async () => {
    getMock.mockImplementation(answer({ '10.5555/art.1': { DOI: '10.5555/art.1', type: 'journal-article', relation: { 'has-reply': [{ id: '10/gt3vmw', 'id-type': 'doi' }] } } }));
    const r = await lib.checkReferenceForRepliesDetailed({ id: 'r', doi: '10.5555/art.1' });
    const issue = r.issues.find((i: any) => i.code === 'HAS_AUTHOR_REPLY');
    expect(issue?.metadata?.replyDOI).toBe(FULL);
  });
  it('CONSTRUCTED has-preprint: the preprint named by a shortDOI is named', async () => {
    getMock.mockImplementation(answer({ '10.5555/art.2': { DOI: '10.5555/art.2', type: 'journal-article', relation: { 'has-preprint': [{ id: '10/gt3vmw', 'id-type': 'doi' }] } } }));
    const r = await lib.checkReferenceForPreprintDetailed({ id: 'r', doi: '10.5555/art.2' });
    expect(JSON.stringify(r.issues)).toContain(FULL);
  });
  it('CONSTRUCTED a journal-typed preprint naming its version by a shortDOI, named back: a preprint', async () => {
    getMock.mockImplementation(answer({
      '10.5555/disc.3': { DOI: '10.5555/disc.3', type: 'journal-article', relation: { 'is-preprint-of': [{ id: '10/gt3vmw', 'id-type': 'doi' }] } },
      [FULL]: { DOI: FULL, type: 'journal-article', relation: { 'has-preprint': [{ id: '10.5555/disc.3', 'id-type': 'doi' }] } },
    }));
    const r = await lib.checkReferenceForPreprintDetailed({ id: 'r', doi: '10.5555/disc.3' });
    const issue = r.issues.find((i: any) => i.code === 'IS_PREPRINT');
    expect(issue).toBeDefined();
    expect(JSON.stringify(issue)).toContain(FULL);
  });
});
