/**
 * d-d882de (consult 2026-12-10 v0.7.0 round 1, Sol 3): a doi.org resolver 404 was read as "not
 * registered" on its status alone, though any proxy or captive portal can answer 404; and a 2xx
 * page in place of an alias redirect (a 206 included) was read as "no DOI". Absence is now read
 * only from the handle API's 404 with responseCode 100; anything else is no answer, the status
 * kept as the reason.
 *
 * Handle API bodies are the ones recorded 2026-12-20 (curl, doi.org/api/handles/...?type=URL):
 * 10.1037/notreal-zz-20261220 and 10/notreal9z -> 404 {"responseCode":100}; 10.1037/0022-3514.84.4.822
 * -> 200 {"responseCode":1}. The resolver 404 is the recorded fixture short-unregistered.json.
 * Watched failing first.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { readFileSync } from 'node:fs';

const headMock = jest.fn<any>();
const getMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { head: headMock, get: getMock, post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const resolver404 = (() => {
  const rec = JSON.parse(readFileSync('tests/fixtures/doiorg/short-unregistered.json', 'utf8'));
  return { status: rec.status, headers: {} };
})();
const ABSENT = { status: 404, data: { responseCode: 100 } };
const PRESENT = { status: 200, data: { responseCode: 1 } };
// Crossref's own miss, its live body (d-7f4447).
const notFound = Object.assign(new Error('nf'), { isAxiosError: true, response: { status: 404, data: 'Resource not found.' } });
/** Crossref answers 404; the handle API answers `handle` (a response, or an error to throw). */
const route = (handle: any) => getMock.mockImplementation(async (url: string) => {
  if (url.includes('/api/handles/')) {
    if (handle instanceof Error) throw handle;
    return handle;
  }
  throw notFound;
});
const down = Object.assign(new Error('down'), { isAxiosError: true, response: { status: 503 } });

beforeEach(() => {
  headMock.mockReset();
  getMock.mockReset();
  lib.clearShortDoiCache();
});

describe('a resolver 404 is "not registered" only when the handle API says so', () => {
  it('shortDOI: the handle API confirms absence -> not-registered', async () => {
    headMock.mockResolvedValue(resolver404);
    route(ABSENT);
    expect(await lib.expandShortDoi('10/notreal9z')).toMatchObject({ expanded: false, reason: 'not-registered', status: 404 });
  });
  it('shortDOI: the handle API gives no answer -> no answer, the status kept', async () => {
    headMock.mockResolvedValue(resolver404);
    route(down);
    const r = await lib.expandShortDoi('10/notreal8z');
    expect(r).toMatchObject({ expanded: false, reason: 'network-error', status: 404 });
  });
  it('validateDOI: Crossref 404, resolver 404, handle API absent -> invalid, no "could not check"', async () => {
    headMock.mockResolvedValue(resolver404);
    route(ABSENT);
    const r = await lib.validateDOI('10.1037/notreal-zz-20261220');
    expect(r.valid).toBe(false);
    expect(r.unavailable).toBeUndefined();
  });
  it('validateDOI: resolver 404 but the handle API holds the DOI -> registered (resolver)', async () => {
    headMock.mockResolvedValue(resolver404);
    route(PRESENT);
    const r = await lib.validateDOI('10.1037/0022-3514.84.4.822');
    expect(r).toMatchObject({ valid: true, source: 'resolver' });
  });
  it('validateDOI: resolver 404 and no handle answer -> could not check, status kept', async () => {
    headMock.mockResolvedValue(resolver404);
    route(down);
    const r = await lib.validateDOI('10.1037/notreal-yy-20261220');
    expect(r.valid).toBe(false);
    expect(r.unavailable?.detail).toMatch(/404/);
  });
});

describe('a 2xx page in place of an alias redirect is no answer', () => {
  it.each([200, 206])('shortDOI answered %d: doiForLookup gives the resolver reason (malformed_response), not not_indexed (constructed)', async (status) => {
    headMock.mockResolvedValue({ status, headers: {} });
    route(down);
    const r = await lib.doiForLookup(`10/nored${status}`);
    expect(r.unexpanded?.reason).toBe('malformed_response');
  });
});
