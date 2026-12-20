/**
 * d-a7e0f2 (consult 0.6.0 round 6, Sol 5): does a "?query" in doi.org's redirect for a shortDOI
 * belong to the DOI? Measured 2026-12-21: doi.org copies the request's own query onto the redirect
 * (HEAD https://doi.org/10/aabbe?utm_source=x -> 301 Location .../3.0.CO;2-2?utm_source=x) and adds
 * none of its own (10/aabbe, 10/gt3vmw, 10/bc4k). The library asks for the bare alias, so a query
 * in the Location can only be the registered DOI's own, and it is kept.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const axiosHeadMock: any = jest.fn<any>();
const axiosGetMock: any = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: axiosHeadMock, post: jest.fn(), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

beforeEach(() => {
  axiosHeadMock.mockReset();
  lib.clearShortDoiCache?.();
});

describe('a shortDOI is expanded from a request with no query', () => {
  it.each([
    ['10/aabbe'],
    ['https://doi.org/10/aabbe?utm_source=x'],
    ['doi:10/aabbe'],
  ])('%s asks doi.org for the bare alias', async (written) => {
    // Real: doi.org's Location for 10/aabbe (read 2026-12-21).
    axiosHeadMock.mockResolvedValue({ status: 301, headers: { location: 'https://doi.org/10.1002/(SICI)1097-0258(19980815/30)17:15/16%3C1661::AID-SIM968%3E3.0.CO;2-2' } });
    const r = await lib.expandShortDoi(written, { noCache: true });
    expect(axiosHeadMock).toHaveBeenCalledTimes(1);
    const asked = String(axiosHeadMock.mock.calls[0][0]);
    expect(new URL(asked).search).toBe('');
    expect(new URL(asked).pathname).toBe('/10/aabbe');
    expect(r.doi).toBe('10.1002/(SICI)1097-0258(19980815/30)17:15/16<1661::AID-SIM968>3.0.CO;2-2');
  });
});
