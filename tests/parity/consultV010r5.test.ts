/**
 * v0.10.0 consult round 5 (2026-12-18, Sol seat), real-world findings.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const date = (...p: number[]) => ({ 'date-parts': [p] });

describe('the romanised-Cyrillic initial rule reads abbreviated given names only', () => {
  it('real: "Smith, J. (2021). Failure Interval Probabilistic Analysis ..." (Jan Smith) against 10.1111/fcre.12553 (Fiona Darroch, Ian Smith): author not matched', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [{ score: 90, type: 'journal-article', DOI: '10.1111/fcre.12553', title: ['Establishing Identity'], 'container-title': ['Family Court Review'], issued: date(2021), published: date(2021), author: [{ family: 'Darroch', given: 'Fiona' }, { family: 'Smith', given: 'Ian' }] }] } } });
    const o = await lib.findDOIFromReferenceDetailed('Smith, J. (2021). Failure Interval Probabilistic Analysis for Risk-based Decisions. Journal of System Safety, 56(3).');
    const checked = o.result ?? o.rejected[0];
    expect(o.result).toBeNull();
    expect(checked?.authorCheck).not.toBe('matched');
  });
});

describe('splitAuthorList: organisations whose name repeats a word', () => {
  it.each([
    ['Division of Mental Health and Mental Retardation Services'],
    ['Commission for Mental Health and Mental Retardation Services'],
  ])('real (North Carolina State Library catalogue): %s is one author', (name) => {
    expect(lib.splitAuthorList(name)).toEqual([name]);
  });
});

describe('splitAuthorList: an acronym after "and" is an organisation, not initials', () => {
  it('real (UNESCO recommended citation, 2023): "UNESCO, UNICEF, and WFP" is three authors', () => {
    expect(lib.splitAuthorList('UNESCO, UNICEF, and WFP')).toEqual(['UNESCO', 'UNICEF', 'WFP']);
  });
  it('control: "Smith, J., & Jones, K." is two', () => {
    expect(lib.splitAuthorList('Smith, J., & Jones, K.')).toHaveLength(2);
  });
});
