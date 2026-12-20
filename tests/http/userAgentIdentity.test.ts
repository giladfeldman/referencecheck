/**
 * Every outbound request names this library and the caller's contact (d-1724d0, 2026-12-20).
 *
 * Before: Crossref received `Scimeto/1.0 (mailto:...)` from every caller, naming one consumer
 * for all of them, and OpenRetractions received a Chrome browser string, so neither service
 * could tell who was asking. The other sources (abstracts, DOAJ, OpenAlex, OpenCitations,
 * shortDOI) already sent `referencecheck (mailto:...)`. Watched failing first on ca61d25.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  return { default: { get: axiosGetMock, isAxiosError }, isAxiosError };
});

const { getCrossrefUserAgent } = await import('../../src/http/crossref.js');
const { checkRetraction } = await import('../../src/retraction/retractionChecker.js');
const { DEFAULT_POLITE_EMAIL } = await import('../../src/http/credentials.js');

beforeEach(() => {
  axiosGetMock.mockReset();
});

describe('User-Agent names referencecheck and the caller', () => {
  it('Crossref: the library name with the caller\'s crossrefEmail', () => {
    expect(getCrossrefUserAgent({ crossrefEmail: 'me@example.org' })).toBe('referencecheck (mailto:me@example.org)');
    expect(getCrossrefUserAgent()).toBe(`referencecheck (mailto:${DEFAULT_POLITE_EMAIL})`);
  });

  it('OpenRetractions: no browser impersonation; the library name with the caller\'s contact', async () => {
    const e: any = new Error('nf');
    e.isAxiosError = true;
    e.response = { status: 404 };
    axiosGetMock.mockRejectedValue(e);
    await checkRetraction('10.1000/abc', { sources: ['openretractions'], creds: { crossrefEmail: 'me@example.org' } });
    const calls = axiosGetMock.mock.calls.filter((c: any[]) => String(c[0]).includes('openretractions'));
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      const ua = (c[1] as any)?.headers?.['User-Agent'];
      expect(ua).toBe('referencecheck (mailto:me@example.org)');
    }
  });
});
