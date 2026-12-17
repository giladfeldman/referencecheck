/**
 * v0.9.0 consult round 6 (Sol, 2026-12-17): a reference that cites a paper and then appends its
 * notice in the same entry. A Texas A&M dissertation lists Gurtin and Murdoch 1975
 * (10.1007/BF00261375) followed by "Addenda to our paper ..." (10.1007/BF00250426); the trailing
 * notice sentence made the whole entry a notice and the original was rejected. One test per notice
 * name the appended sentence can open with; controls are citations OF a notice, which stay notices.
 */
import { describe, it, expect, jest } from '@jest/globals';
import * as notices from '../../src/util/notices.js';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const ORIG = 'Gurtin, M. E., and Murdoch, A. I., A continuum theory of elastic material surfaces. Arch. Rational Mech. Anal. 57 (1975) 291-323.';
const authors = [{ family: 'Gurtin', given: 'Morton E.' }, { family: 'Murdoch', given: 'A. Ian' }];
const base = { 'container-title': ['Archive for Rational Mechanics and Analysis'], 'short-container-title': ['Arch. Rational Mech. Anal.'], issue: '4', author: authors, issued: { 'date-parts': [[1975, 12]] }, type: 'journal-article' };
const original = { ...base, DOI: '10.1007/bf00261375', score: 90, title: ['A continuum theory of elastic material surfaces'], volume: '57', page: '291-323' };
const addenda = { ...base, DOI: '10.1007/bf00250426', score: 85, title: ['Addenda to our paper A continuum theory of elastic material surfaces'], volume: '59', page: '389-390' };

// The Corrigendum tail already passed on the parent (the closing physics-note reader cuts it).
const TAILS = ['Addenda to our paper A continuum theory of elastic material surfaces, ibid. 59 (1975) 389-390.', 'Addendum to our paper, ibid. 59 (1975) 389-390.', 'Erratum to our paper, ibid. 59 (1975) 389-390.', 'Corrigendum: ibid. 59 (1975) 389-390.', 'Correction to: A continuum theory, ibid. 59 (1975) 389-390.'];

describe('a notice appended after a complete citation (round 6)', () => {
  it.each(TAILS)('"... %s" cites the paper, not a notice', (tail) => {
    expect(notices.referenceIsNotice(`${ORIG} ${tail}`)).toBe(false);
    expect(notices.withoutLinkedNotes(`${ORIG} ${tail}`)).toBe(ORIG);
  });
  it('search: the dissertation entry returns the original paper', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [original, addenda] } } });
    expect((await lib.findDOIFromReferenceDetailed(`${ORIG} ${TAILS[0]}`)).result?.doi).toBe('10.1007/bf00261375');
  });
  it.each([
    'Gurtin ME, Murdoch AI. Addenda to our paper A continuum theory of elastic material surfaces. Arch Ration Mech Anal. 1975;59(4):389-390.',
    'Smith, J. (2020). Correction to Smith (2019). Journal of Things, 5(2), 100.',
    'Smith J. Erratum: Trends in things 1990-2000. J Things. 2020;5:1-2.',
    'Smith J, 2020. Corrigendum to "Things 1990–2000". J. Things 5, 1.',
  ])('control: "%s" is a notice citation', (t) => { expect(notices.referenceIsNotice(t)).toBe(true); });
});
