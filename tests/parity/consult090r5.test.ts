/**
 * v0.9.0 consult round 5 (Sol, 2026-12-17): "Addenda", the plural of Addendum, was not a notice
 * word. Springer's citation of the addenda 10.1134/S0005117916010070 returned the original paper
 * 10.1134/S0005117915050057. One test per pattern that names Addendum (notice title, reference,
 * record-vs-reference word, leading word, dedup, closing physics note).
 */
import { describe, it, expect, jest } from '@jest/globals';
import * as notices from '../../src/util/notices.js';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const ADD = 'Addenda to the papers “Stability of nonlinear 2D systems described by the continuous-time Roesser model” and “Stabilization of differential repetitive processes”';
const CITE = `Emelianova, J.P., Emelianov, M.A., Pakshin, P.V. et al. ${ADD}. Autom Remote Control 77, 130–132 (2016).`;
const authors = [{ family: 'Emelianov', given: 'M. A.' }, { family: 'Pakshin', given: 'P. V.' }, { family: 'Gałkowski', given: 'K.' }, { family: 'Rogers', given: 'E.' }];
const original = { DOI: '10.1134/s0005117915050057', score: 80, type: 'journal-article', title: ['Stabilization of differential repetitive processes'], 'container-title': ['Automation and Remote Control'], 'short-container-title': ['Autom Remote Control'], volume: '76', issue: '5', page: '786-800', author: authors, issued: { 'date-parts': [[2015, 5]] } };

describe('"Addenda" is a notice word (round 5)', () => {
  it('notice title', () => { expect(notices.isNoticeTitle(ADD)).toBe(true); });
  it('a reference citing it cites a notice', () => { expect(notices.referenceIsNotice(CITE)).toBe(true); });
  it('the original paper is not the addenda citation\'s record', () => {
    expect(notices.noticeMismatch(CITE, original)).toBe(true);
  });
  it('the addenda record matches the addenda citation (the record word is English)', () => {
    expect(notices.noticeMismatch(CITE, { ...original, title: [ADD] })).toBe(false);
  });
  it('the addenda record is not a reference to the original paper', () => {
    expect(notices.noticeMismatch('Emelianov MA, Pakshin PV, Gałkowski K, Rogers E. Stabilization of differential repetitive processes. Autom Remote Control. 2015;76(5):786-800.', { ...original, title: [ADD] })).toBe(true);
  });
  it('search: the citation does not return the original paper', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [original] } } });
    expect((await lib.findDOIFromReferenceDetailed(CITE)).result?.doi).not.toBe('10.1134/s0005117915050057');
  });
  it('dedup: a stripped "addenda to <title>" and "<title>" are two entries', () => {
    const CONFIG = { threshold: 0.85, authorWeighting: 0.4, titleWeighting: 0.4 };
    const r = (t: string) => ({ id: t, raw_text: t, normalized_title: t, normalized_authors: ['Emelianov, M.'], normalized_year: '2015' }) as any;
    expect(lib.calculateSimilarity(r('addenda to stabilization of differential repetitive processes'), r('stabilization of differential repetitive processes'), CONFIG)).toBeLessThan(0.85);
  });
  // Constructed (no real example seen): the closing physics note in the plural.
  it('constructed: a closing "Addenda:" physics note is not part of the reference', () => {
    expect(notices.withoutLinkedNotes('A. Author, Phys. Rev. D 90, 012345 (2014). Addenda: Phys. Rev. D 91, 019901 (2015).')).toBe('A. Author, Phys. Rev. D 90, 012345 (2014).');
  });
  it.each(['Addenda et corrigenda zur Geschichte', 'Addendum'])('control: "%s"', (t) => {
    expect(notices.isNoticeTitle(t)).toBe(t === 'Addendum');
  });
});
