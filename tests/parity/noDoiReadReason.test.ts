/**
 * "No DOI read from the input" has its own reason, `invalid_doi` (d-7b5636; consult 2026-12-10
 * v0.6.0 round 6, Sonnet 7).
 *
 * Before, NO_DOI_READ carried `not_indexed`, which every reason union documents as "the source has
 * no record of the identifier" -- a claim about the source, made when nothing was asked. The
 * retraction check already used `invalid_doi` for the same case. One probe per surface that
 * returns NO_DOI_READ: validateDOI, the expression-of-concern, open-access, preprint and replies
 * checks, OpenAlex's DOI lookup and both OpenCitations lookups. Inputs are constructed (a doi.org link on a port that reaches no
 * resolver, and an empty DOI). Watched failing first on 1579d3b.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  return { default: { get: axiosGetMock, isAxiosError }, isAxiosError };
});

const lib: any = await import('../../src/index.js');
const LINK = 'https://doi.org:8443/10.48550/arXiv.1706.03762';

beforeEach(() => {
  axiosGetMock.mockReset();
  axiosGetMock.mockRejectedValue(new Error('no request expected'));
});

describe('no DOI read: reason invalid_doi, nothing asked', () => {
  it('validateDOI', async () => {
    const r = await lib.validateDOI(LINK);
    expect(r.unavailable?.reason).toBe('invalid_doi');
  });
  it('expression of concern (every source)', async () => {
    const r = await lib.checkReferenceForEOCDetailed({ id: 'r', raw_text: 'x', doi: LINK });
    expect(r.sourcesUnavailable.length).toBeGreaterThan(0);
    for (const u of r.sourcesUnavailable) expect(u.reason).toBe('invalid_doi');
  });
  it('open-access finder', async () => {
    const r = await lib.checkReferenceForOpenAccessDetailed({ doi: LINK });
    expect(r.unavailable?.reason).toBe('invalid_doi');
  });
  it('OpenCitations count and citing works', async () => {
    expect((await lib.getCitationCountDetailed('')).unavailable?.reason).toBe('invalid_doi');
    expect((await lib.getCitingWorksDetailed('')).unavailable?.reason).toBe('invalid_doi');
  });
  it('preprint and replies checks', async () => {
    expect((await lib.checkReferenceForPreprintDetailed({ id: 'r', raw_text: 'x', doi: LINK })).unavailable?.reason).toBe('invalid_doi');
    expect((await lib.checkReferenceForRepliesDetailed({ id: 'r', raw_text: 'x', doi: LINK })).unavailable?.reason).toBe('invalid_doi');
  });
  it('OpenAlex DOI lookup', async () => {
    const r = await lib.resolveOpenAlexByDOI(LINK);
    expect(r.unavailable).toBe(true);
    expect(r.reason).toMatch(/^invalid_doi\b/);
  });
  it('control: nothing was requested', () => {
    expect(axiosGetMock).not.toHaveBeenCalled();
  });
});
