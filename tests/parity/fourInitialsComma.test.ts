/**
 * d-1f0c75: four capitals after a surname's comma ("Kerr, AAFS", "Gioia, SMCL") are initials,
 * unless they are the record's journal written as an acronym ("Bibbins-Domingo, NEJM 2010;362:590",
 * a real slide citation of 10.1056/NEJMoa0907355). They were never read, so a record whose Kerr
 * or Gioia had another first initial was accepted. The record is the real 10.1016/j.atmosres.
 * 2010.08.016 (Américo A.F.S. Kerr, Simone M.C.L. Gioia); "Kerr, AAFS" is how a real database
 * entry writes him (EPA HERO 1712150); the semicolon list, the other-initial records and the
 * JAMA / PNAS rows are CONSTRUCTED.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const date = (...p: number[]) => ({ 'date-parts': [p] });
const P = (family: string, given: string) => ({ family, given });
const look = async (text: string, record: any) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [{ score: 90, type: 'journal-article', ...record }] } } });
  const o = await lib.findDOIFromReferenceDetailed(text);
  return { accepted: o.result !== null, codes: (o.flags ?? []).map((f: any) => f.code), noInitials: o.initialsNotRead?.noInitials ?? 0 };
};
const T = 'Insights into the dynamics and sources of atmospheric lead and particulate matter in São Paulo, Brazil, from high temporal resolution sampling';
const GIOIA = (kerr: string, gioia = 'Simone M.C.L.') => ({
  DOI: '10.1016/j.atmosres.2010.08.016', title: [T], 'container-title': ['Atmospheric Research'], volume: '98', page: '478-485', issued: date(2010, 11), published: date(2010, 11),
  author: [P('Gioia', gioia), P('Babinski', 'Marly'), P('Weiss', 'Dominik J.'), P('Kerr', kerr)],
});
const REF = `Gioia, SMCL; Babinski, M; Weiss, DJ; Kerr, AAFS (2010). ${T}. Atmos Res 98:478–485.`;

describe('four capitals after a comma are read as initials', () => {
  it('the real record: accepted, every initial compared', async () => {
    const r = await look(REF, GIOIA('Américo A.F.S.'));
    expect(r.accepted).toBe(true);
    expect(r.codes).not.toContain('author_initial_conflict');
    expect(r.noInitials).toBe(0);
  });
  it('a record whose Kerr is Norbert L.: rejected and flagged', async () => {
    const r = await look(REF, GIOIA('Norbert L.'));
    expect(r.accepted).toBe(false);
    expect(r.codes).toContain('author_initial_conflict');
  });
  it('a record whose Gioia is Paolo: rejected and flagged', async () => {
    const r = await look(REF, GIOIA('Américo A.F.S.', 'Paolo'));
    expect(r.accepted).toBe(false);
    expect(r.codes).toContain('author_initial_conflict');
  });
});

describe('unless they are the record\'s journal as an acronym', () => {
  it('real: "Bibbins-Domingo, NEJM 2010;362:590" (New England Journal of Medicine): no conflict', async () => {
    const r = await look('Bibbins-Domingo, NEJM 2010;362:590', { DOI: '10.1056/NEJMoa0907355', title: ['Projected Effect of Dietary Salt Reductions on Future Cardiovascular Disease'], 'container-title': ['New England Journal of Medicine'], 'short-container-title': ['N Engl J Med'], volume: '362', issue: '7', page: '590-599', issued: date(2010, 2, 18), published: date(2010, 2, 18), author: [P('Bibbins-Domingo', 'Kirsten'), P('Chertow', 'Glenn M.')] });
    expect(r.codes).not.toContain('author_initial_conflict');
  });
  it.each([
    ['Smith, PNAS 2019;116:1-9', 'Proceedings of the National Academy of Sciences', 'Proc Natl Acad Sci USA'],
    ['Smith, JAMA 2019;321:1-9', 'JAMA', 'JAMA'],
    ['Smith, JPSP 2019;116:1-9', 'Journal of Personality and Social Psychology', 'J Pers Soc Psychol'],
  ])('%s (%s): no conflict with Karen Smith', async (text, journal, short) => {
    const r = await look(text, { DOI: '10.5555/j', title: ['Sleep and memory'], 'container-title': [journal], 'short-container-title': [short], volume: text.includes('321') ? '321' : '116', page: '1-9', issued: date(2019), published: date(2019), author: [P('Smith', 'Karen')] });
    expect(r.codes).not.toContain('author_initial_conflict');
  });
});
