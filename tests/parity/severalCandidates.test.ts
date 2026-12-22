/**
 * d-0999e2 (0.12.0): several candidates pass the author, year and title checks; the one at the cited
 * volume and page is taken, whatever Crossref's order, and what the choice leaves open is flagged.
 * Real Crossref records (read 2026-12-22, trimmed to the fields read; authors cut to four), served in
 * the unfavourable order. The reference strings are CONSTRUCTED from the records in common styles.
 */
import { describe, it, expect, jest } from '@jest/globals';

let items: any[] = [];
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: async () => ({ status: 200, data: { message: { items } } }), head: async () => ({ status: 404 }), post: jest.fn(), isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');
lib.setLogger(null);

const rec = (DOI: string, title: string, journal: string, volume: string | undefined, issue: string | undefined, page: string | undefined, issued: number[], author: Array<[string, string]>, more: object = {}) => ({
  DOI, title: [title], 'container-title': journal ? [journal] : [], volume, issue, page, issued: { 'date-parts': [issued] },
  author: author.map(([given, family]) => ({ given, family })), type: 'journal-article', score: 90, ...more,
});
const SHANNON = 'A Mathematical Theory of Communication';
const I = rec('10.1002/j.1538-7305.1948.tb01338.x', SHANNON, 'Bell System Technical Journal', '27', '3', '379-423', [1948, 7], [['C. E.', 'Shannon']]);
const II = rec('10.1002/j.1538-7305.1948.tb00917.x', SHANNON, 'Bell System Technical Journal', '27', '4', '623-656', [1948, 10], [['C. E.', 'Shannon']]);
const BLAKE = 'The merits of blastocyst versus cleavage stage embryo transfer: a Cochrane review';
const ERRATUM = rec('10.1093/humrep/deh480', BLAKE, 'Human Reproduction', '19', '9', '2174-2174', [2004, 6, 24], [['D.A.', 'Blake']]);
const ARTICLE = rec('10.1093/humrep/deh104', BLAKE, 'Human Reproduction', '19', '4', '795-807', [2004, 4, 1], [['D.A.', 'Blake'], ['M.', 'Proctor'], ['N.P.', 'Johnson']]);
const PD = 'Neuronal pathology in Parkinson?s disease';
const SCHULZ = rec('10.1007/s00441-004-0954-y', PD, 'Cell and Tissue Research', '318', '1', '135-147', [2004, 9, 8], [['Jörg B.', 'Schulz'], ['Björn H.', 'Falkenburger']]);
const NOTICE = rec('10.1007/s00441-005-1081-0', PD, 'Cell and Tissue Research', '320', '1', '211-211', [2005, 3, 1], [['Jörg B.', 'Schulz']], { 'update-to': [{ DOI: '10.1007/s00441-004-0954-y', type: 'retraction' }] });

const find = async (text: string, list: any[]) => { items = list; return lib.findDOIFromReferenceDetailed(text); };
const others = (r: any) => (r.flags ?? []).filter((f: any) => f.code === 'other_candidate_fits').map((f: any) => f.doi);

describe('several candidates pass', () => {
  it.each([
    ['Shannon Part II', 'Shannon, C. E. (1948). A mathematical theory of communication. Bell System Technical Journal, 27(4), 623–656.', [I, II], II.DOI],
    ['Shannon Part I (control: the first is right)', 'Shannon, C. E. (1948). A mathematical theory of communication. Bell System Technical Journal, 27(3), 379–423.', [I, II], I.DOI],
    ['an article whose erratum repeats its title', 'Blake DA, Proctor M, Johnson NP. The merits of blastocyst versus cleavage stage embryo transfer: a Cochrane review. Hum Reprod. 2004;19(4):795-807.', [ERRATUM, ARTICLE], ARTICLE.DOI],
  ])('%s: the one at the cited volume and page', async (_n, text, list, want) => {
    const r = await find(text as string, list as any[]);
    expect(r.result?.doi).toBe(want);
    expect(others(r)).toEqual([]);
  });

  it('no volume and page to decide by: the first, and the other is named', async () => {
    const r = await find('Shannon, C. E. (1948). A mathematical theory of communication. Bell System Technical Journal.', [I, II]);
    expect(r.result?.doi).toBe(I.DOI);
    expect(others(r)).toEqual([II.DOI]);
  });

  it('the record taken is not at the cited place and a rejected notice is: the notice is named', async () => {
    const r = await find('Schulz, J.B. Neuronal pathology in Parkinson’s disease. Cell Tissue Res 320, 211 (2005).', [SCHULZ, NOTICE]);
    expect(r.result?.doi).toBe(SCHULZ.DOI);
    expect(others(r)).toEqual([NOTICE.DOI]);
  });

  it('control: the book a cited chapter is in passes too, and is not flagged', async () => {
    // Real: 10.1037/0000198-002 and its book 10.1037/0000198-000 (a live search, 2026-12-22).
    const ch = rec('10.1037/0000198-002', 'Liberation psychology: Origins and development.', 'Liberation psychology: Theory, method, practice, and social justice.', undefined, undefined, '17-40', [2020], [['Mark', 'Burton'], ['Raquel', 'Guzzo']], { type: 'book-chapter' });
    const book = { ...rec('10.1037/0000198-000', 'Liberation psychology: Theory, method, practice, and social justice.', '', undefined, undefined, undefined, [2020], [], { type: 'edited-book' }), author: undefined };
    const r = await find('Burton, M., & Guzzo, R. (2020). Liberation psychology: Origins and development. In L. Comas Díaz, & E. Torres Rivera (Eds.), Liberation psychology: Theory, method, practice, and social justice (pp. 17–34). American Psychological Association.', [ch, book]);
    expect(r.result?.doi).toBe(ch.DOI);
    expect(r.flags).toBeUndefined();
  });

  it('control: one candidate passes: nothing is flagged', async () => {
    const r = await find('Schulz JB, Falkenburger BH. Neuronal pathology in Parkinson’s disease. Cell Tissue Res. 2004;318(1):135-147.', [NOTICE, SCHULZ]);
    expect(r.result?.doi).toBe(SCHULZ.DOI);
    expect(r.flags).toBeUndefined();
  });
});
