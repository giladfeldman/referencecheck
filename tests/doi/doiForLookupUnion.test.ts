/**
 * d-9fb101 (consult 2026-12-10 v0.6.0 round 3, Sonnet pushback 1). `doiForLookup` answered
 * "could not resolve" with a `doi` too, so a caller that forgot to check `unexpanded` looked up the
 * DOI as written (the retraction check carried it through every source and guarded each one
 * separately). The answer is now a union: only the resolved branch carries `doi`.
 *
 * The type half is tests/types/doiForLookup.types.ts, compiled by tests/types/typeAssertions.test.ts.
 * The doi.org answers are the recorded ones of tests/doi/resolver404.test.ts (10/notreal9z: the
 * resolver 404s and the handle API answers responseCode 100, measured 2026-12-20).
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { readFileSync } from 'node:fs';
import type { DoiForLookup } from '../../src/doi/shortDoi.js';
import { usedChecked, usedUnchecked } from '../types/doiForLookup.types.js';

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

beforeEach(() => { headMock.mockReset(); getMock.mockReset(); lib.clearShortDoiCache(); });

describe('doiForLookup: only a resolved answer carries a DOI', () => {
  it('a shortDOI doi.org does not hold: no doi, the spelling kept as written, the reason given', async () => {
    headMock.mockResolvedValue(resolver404);
    getMock.mockResolvedValue({ status: 404, data: { responseCode: 100 } });
    const l: DoiForLookup = await lib.doiForLookup('10/notreal9z');
    expect(l).toEqual({ written: '10/notreal9z', unexpanded: expect.objectContaining({ reason: 'not_indexed' }) });
    expect('doi' in l).toBe(false);
    expect(usedUnchecked(l)).toBeUndefined();
    expect(usedChecked(l)).toBe('not looked up: 10/notreal9z');
  });
  it('control: a full DOI comes back as itself, with no request', async () => {
    const l: DoiForLookup = await lib.doiForLookup('10.1037/0022-3514.84.4.822');
    expect(l).toEqual({ doi: '10.1037/0022-3514.84.4.822' });
    expect(usedChecked(l)).toBe('10.1037/0022-3514.84.4.822');
    expect(getMock).not.toHaveBeenCalled();
  });
  it('the retraction check names the DOI as written and asks no source about it', async () => {
    headMock.mockResolvedValue(resolver404);
    getMock.mockResolvedValue({ status: 404, data: { responseCode: 100 } });
    const d = await lib.checkRetractionDetailed('10/notreal9z', { sources: ['openretractions', 'crossref'] });
    expect(d.retraction.originalPaperDOI).toBe('10/notreal9z');
    expect(d.retraction.sourcesChecked).toEqual([]);
    expect(d.complete).toBe(false);
    expect(d.sourcesUnavailable.map((s: any) => s.source)).toEqual(['openretractions', 'crossref']);
    const asked = getMock.mock.calls.map((c: any[]) => String(c[0])).filter((u) => !u.includes('doi.org/api/handles'));
    expect(asked).toEqual([]);
  });
});
