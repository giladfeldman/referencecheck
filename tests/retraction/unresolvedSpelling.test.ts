/**
 * d-74617e (consult 2026-12-10 v0.6.0 round 4, Sol design remarks). CONSTRUCTED: OpenRetractions
 * no longer answers (measured before v0.11.0), so its replies are staged in its answer shape.
 * doi.org's handle API shapes are the recorded ones (200 {responseCode:1}, 404 {responseCode:100}).
 *
 * 1. doi.org gave no answer about a DOI copied with a page ending: OpenRetractions' "retracted" for
 *    a record naming that very spelling is kept (before: no source was asked, the finding was lost).
 *    Its "not retracted" stays no answer (0.6.0 review round 3).
 * 2. doi.org says neither the spelling nor it without the ending is registered: OpenRetractions'
 *    "not in this index" is no clean answer (before: checked, clean).
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const getMock = jest.fn<any>();
const headMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: getMock, head: headMock, post: async () => { throw new Error('no'); }, isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const WRITTEN = '10.1234/rc-spelling/full';
const httpError = (status: number, data?: unknown) =>
  Object.assign(new Error(`status ${status}`), { isAxiosError: true, response: { status, data, headers: {} } });
type Handle = 'yes' | 'no' | 'down';
function route(handle: Handle, or: () => any) {
  getMock.mockImplementation(async (url: string) => {
    const u = decodeURIComponent(String(url));
    if (u.includes('doi.org/api/handles/')) {
      return handle === 'yes' ? { status: 200, data: { responseCode: 1 } } : handle === 'no' ? { status: 404, data: { responseCode: 100 } } : { status: 503, data: {} };
    }
    if (u.includes('openretractions')) return or();
    if (u.includes('api.crossref.org')) throw httpError(404, 'Resource not found.');
    throw httpError(404);
  });
}

beforeEach(() => { getMock.mockReset(); headMock.mockReset(); lib.clearShortDoiCache(); });

describe('a DOI whose spelling doi.org could not settle', () => {
  it('doi.org gives no answer; OpenRetractions says the very spelling is retracted: the finding stands, unchecked', async () => {
    route('down', () => ({ status: 200, data: { doi: WRITTEN, retracted: true, retraction_date: '2021-03-04' } }));
    const d = await lib.checkRetractionDetailed(WRITTEN, { sources: ['openretractions', 'crossref'] });
    expect(d.retraction.isRetracted).toBe(true);
    expect(d.retraction.source).toBe('openretractions');
    expect(d.retraction.sourcesChecked).toEqual(['openretractions']);
    expect(d.sourcesUnavailable).toEqual([expect.objectContaining({ source: 'crossref', reason: 'network' })]);
    expect(d.complete).toBe(false);
  });
  it('control: doi.org gives no answer; OpenRetractions says not retracted: no answer, could not check', async () => {
    route('down', () => ({ status: 200, data: { doi: WRITTEN, retracted: false } }));
    const d = await lib.checkRetractionDetailed(WRITTEN, { sources: ['openretractions', 'crossref'] });
    expect(d.retraction.isRetracted).toBe(false);
    expect(d.retraction.sourcesChecked).toEqual([]);
    expect(d.sourcesUnavailable.map((s: any) => [s.source, s.reason])).toEqual([['openretractions', 'network'], ['crossref', 'network']]);
    expect(d.complete).toBe(false);
  });
  it('doi.org says not registered, as written or without /full: OpenRetractions "not in this index" is not clean', async () => {
    route('no', () => { throw httpError(404, { doi: WRITTEN, retracted: false }); });
    const d = await lib.checkRetractionDetailed(WRITTEN, { sources: ['openretractions'] });
    expect(d.retraction.isRetracted).toBe(false);
    expect(d.complete).toBe(false);
    expect(d.sourcesUnavailable).toEqual([expect.objectContaining({ source: 'openretractions', reason: 'not_indexed' })]);
  });
  it('control: a registered DOI that OpenRetractions does not hold is a clean answer', async () => {
    route('yes', () => { throw httpError(404, { doi: '10.1234/rc-registered', retracted: false }); });
    const d = await lib.checkRetractionDetailed('10.1234/rc-registered', { sources: ['openretractions'] });
    expect(d.retraction.isRetracted).toBe(false);
    expect(d.complete).toBe(true);
  });
  it('the lookup says so: doiForLookup marks a spelling doi.org does not hold', async () => {
    route('no', () => ({ status: 500, data: {} }));
    expect(await lib.doiForLookup(WRITTEN)).toEqual({ doi: WRITTEN, registered: false });
  });
});
