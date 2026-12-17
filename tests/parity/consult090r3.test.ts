/**
 * v0.9.0 consult round 3: the JCAP "issue, article (year)" form, and correction-notice and part
 * words in more languages, each from a real Crossref record (DOIs in src/util/notices.ts and
 * src/util/parts.ts). Controls are real works that open with the same words.
 */
import { describe, it, expect, jest } from '@jest/globals';
import * as notices from '../../src/util/notices.js';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

describe('JCAP "04, 003 (2019)" (Ellis, Lewicki and No; 10.1088/1475-7516/2019/04/003)', () => {
  const rec = { DOI: '10.1088/1475-7516/2019/04/003', score: 90, type: 'journal-article', title: ['On the maximal strength of a first-order electroweak phase transition and its gravitational wave signal'],
    'container-title': ['Journal of Cosmology and Astroparticle Physics'], 'short-container-title': ['J. Cosmol. Astropart. Phys.'], volume: '2019', issue: '04', page: '003-003',
    author: [{ family: 'Ellis', given: 'John' }, { family: 'Lewicki', given: 'Marek' }, { family: 'No', given: 'José Miguel' }], issued: { 'date-parts': [[2019, 4]] }, published: { 'date-parts': [[2019, 4]] } };
  it('found', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [rec] } } });
    expect((await lib.findDOIFromReferenceDetailed('J. Ellis, M. Lewicki and J.M. No, JCAP 04, 003 (2019).')).result?.doi).toBe('10.1088/1475-7516/2019/04/003');
  });
  it('control: another issue written is rejected', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [rec] } } });
    expect((await lib.findDOIFromReferenceDetailed('J. Ellis, M. Lewicki and J.M. No, JCAP 05, 003 (2019).')).result).toBeNull();
  });
});

const NAMES = ['Rettelse', 'Rättelse', 'Helyesbítés', 'Sprostowanie', 'Rettifica', 'Correctie', 'Исправление', 'Поправка', '勘误'];
const T = 'Preprint på norsk';
describe('correction-notice names (round 3)', () => {
  it.each(NAMES)('"%s: <title>" is a notice', (n) => { expect(notices.isNoticeTitle(`${n}: ${T}`)).toBe(true); });
  it.each(NAMES)('"%s" alone is a notice', (n) => { expect(notices.isNoticeTitle(n)).toBe(true); });
  it.each(NAMES)('%s: a reference citing it cites a notice', (n) => { expect(notices.referenceIsNotice(`${n}: ${T}. Tidsskr Nor Laegeforen. 2022;142(12).`)).toBe(true); });
  it.each(NAMES)('%s: the notice record is not an article reference\'s record', (n) => {
    expect(notices.noticeMismatch(`Hansen, K. (2022). ${T}. Tidsskr Nor Laegeforen, 142, 1-3.`, { DOI: '10.1000/n', title: [`${n}: ${T}`], issued: { 'date-parts': [[2022]] } })).toBe(true);
  });
  it.each(['Oprava důvodů rozhodnutí', 'ИСПРАВЛЕНИЕ ОДНОЙ ОШИБКИ В КАНАЛАХ С ОБРАТНОЙ СВЯЗЬЮ', 'Correctie van de melkgift van koeien', 'Rettifica ai ΠΑΛΑΙΟΛΟΓΕΙΑ di Lampros'])('control: "%s" is a work', (t) => {
    expect(notices.isNoticeTitle(t)).toBe(false);
  });
});

describe('Norwegian "Del" (Giertsen et al., 10.56373/2021-8-4 and 10.56373/2021-8-5)', () => {
  const CONFIG = { threshold: 0.85, authorWeighting: 0.4, titleWeighting: 0.4 };
  const r = (title: string) => ({ id: title, raw_text: title, normalized_title: title, normalized_authors: ['Giertsen, E.'], normalized_year: '2021' }) as any;
  it('"Del 1" and "Del 2" are two works', () => {
    expect(lib.calculateSimilarity(r('Alternative søtningsmidler. Del 1'), r('Alternative søtningsmidler. Del 2'), CONFIG)).toBeLessThan(0.85);
  });
  it('control: "Del 1" twice is one work', () => {
    expect(lib.calculateSimilarity(r('Alternative søtningsmidler. Del 1'), r('Alternative søtningsmidler. Del 1'), CONFIG)).toBeGreaterThanOrEqual(0.85);
  });
});
