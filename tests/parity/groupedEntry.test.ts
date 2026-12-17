/**
 * d-31fa15 (0.9.0): a grouped reference that cites an article and its erratum as sub-entries
 * "(a) ...; (b) Erratum ..." (Fournier and Boroukhovskaia 2004, refs. 11 and 13; consult round 12).
 * Until 0.9.0 the "(a)" label was read as part of the author list ("[jp]") and no DOI was
 * returned with the article and erratum records offered in either order.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const authors = [{ given: 'John P.', family: 'Perdew' }, { given: 'Kieron', family: 'Burke' }, { given: 'Matthias', family: 'Ernzerhof' }];
const article = {
  DOI: '10.1103/PhysRevLett.77.3865', score: 90, type: 'journal-article', title: ['Generalized Gradient Approximation Made Simple'],
  'container-title': ['Physical Review Letters'], volume: '77', page: '3865-3868', author: authors,
  issued: { 'date-parts': [[1996, 10, 28]] }, published: { 'date-parts': [[1996, 10, 28]] },
};
const erratum = {
  DOI: '10.1103/PhysRevLett.78.1396', score: 88, type: 'journal-article', title: ['Generalized Gradient Approximation Made Simple [Phys. Rev. Lett. 77, 3865 (1996)]'],
  'container-title': ['Physical Review Letters'], volume: '78', page: '1396-1396', author: authors,
  issued: { 'date-parts': [[1997, 2, 17]] }, published: { 'date-parts': [[1997, 2, 17]] },
  relation: { 'is-correction-of': [{ 'id-type': 'doi', id: '10.1103/PhysRevLett.77.3865', 'asserted-by': 'subject' }] },
};
const REF = '(a) Perdew JP, Burke K, Ernzerhof M (1996) Phys Rev Lett 77: 3865; (b) Erratum (1997) Phys Rev Lett 78: 1396';

describe('a grouped "(a) article; (b) erratum" reference', () => {
  it.each([
    ['article first', [article, erratum]],
    ['erratum first', [erratum, article]],
  ])('%s: returns the article in (a)', async (_n, items) => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items } } });
    const o = await lib.findDOIFromReferenceDetailed(REF);
    expect(o.result?.doi?.toLowerCase()).toBe('10.1103/physrevlett.77.3865');
  });
  it('the "(a)" label is not read as an author', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [article] } } });
    const o = await lib.findDOIFromReferenceDetailed(REF);
    expect(JSON.stringify(o.rejected)).not.toContain('[jp]');
  });
});

describe('a reference written without a title: authors, year, volume and first page decide', () => {
  const look = async (text: string, items: any[]) => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items } } });
    return lib.findDOIFromReferenceDetailed(text);
  };
  const A = 'Perdew JP, Burke K, Ernzerhof M (1996)';
  it.each([
    ['volume: page', `${A} Phys Rev Lett 77: 3865`],
    ['volume, page', `${A} Phys. Rev. Lett. 77, 3865`],
    ['volume(issue):page', `${A} Phys Rev Lett 77(18):3865-3868`],
    ['vol., no., pp.', `${A} Phys. Rev. Lett., vol. 77, no. 18, pp. 3865-3868`],
    ['volume, p.', `${A} Phys Rev Lett 77, p. 3865`],
  ])('%s: accepted, title not_comparable', async (_n, text) => {
    const o = await look(text, [article]);
    expect(o.result?.doi?.toLowerCase()).toBe('10.1103/physrevlett.77.3865');
  });
  it.each([
    ['another first page', `${A} Phys Rev Lett 77: 3866`],
    ['another volume', `${A} Phys Rev Lett 78: 3865`],
    ['authors that do not match', 'Smith J, Jones K (1996) Phys Rev Lett 77: 3865'],
    ['a year that does not match', 'Perdew JP, Burke K, Ernzerhof M (2003) Phys Rev Lett 77: 3865'],
  ])('%s: rejected', async (_n, text) => {
    const o = await look(text, [article]);
    expect(o.result).toBeNull();
  });
  it('a first page of one digit is no evidence', async () => {
    const rec = { ...article, page: '7-9' };
    const o = await look(`${A} Phys Rev Lett 77: 7`, [rec]);
    expect(o.result).toBeNull();
  });
  it('the erratum record is not accepted for a reference to the article', async () => {
    const o = await look(`${A} Phys Rev Lett 77: 3865`, [erratum]);
    expect(o.result).toBeNull();
  });
});
