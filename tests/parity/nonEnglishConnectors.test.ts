/**
 * d-3b6eb7: the author readers end an entry at "and", "&" and the "et" of "et al." but not at the
 * Spanish "y", German "und" or Portuguese/Italian "e". The real reference is ref65 of
 * 10.7334/psicothema2023.258 ("Paykel, E. S., Myers, J. K., Lindenthal, J. J. y Tanner, J.
 * (1974)", 10.1192/bjp.124.5.460, whose record lists Tanner, J.): the last author's initial was
 * never compared, so a record whose Tanner has another initial was accepted. The wrong initial
 * (Q.), and the und / e / given-first forms, are CONSTRUCTED from that real text.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const TITLE = 'Suicidal Feelings in the General Population: A Prevalence Study';
const TAIL = ' (1974). Suicidal feelings in the general population: A prevalence study. The British Journal of Psychiatry, 124, 460-469.';
const people = (tanner: string) => [
  { family: 'Paykel', given: 'E. S.' }, { family: 'Myers', given: 'J. K.' }, { family: 'Lindenthal', given: 'J. J.' }, { family: 'Tanner', given: tanner },
];
const look = async (text: string, tanner: string) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [{ score: 90, DOI: '10.1192/bjp.124.5.460', type: 'journal-article', title: [TITLE], 'container-title': ['British Journal of Psychiatry'], issued: { 'date-parts': [[1974, 5]] }, published: { 'date-parts': [[1974, 5]] }, author: people(tanner) }] } } });
  const o = await lib.findDOIFromReferenceDetailed(text);
  return { accepted: o.result !== null, order: o.initialsNotRead?.order ?? 0, codes: (o.flags ?? []).map((f: any) => f.code) };
};
const FAMILY_FIRST = (c: string) => `Paykel, E. S., Myers, J. K., Lindenthal, J. J. ${c} Tanner, J.${TAIL}`;
const GIVEN_FIRST = (c: string) => `E. S. Paykel, J. K. Myers, J. J. Lindenthal ${c} J. Tanner${TAIL}`;

describe('"y", "und" and "e" end an author entry', () => {
  it.each(['y', 'und', 'e', '&', 'and'])('family first, "%s": the record\'s own Tanner, J. is accepted', async (c) => {
    expect((await look(FAMILY_FIRST(c), 'J.')).accepted).toBe(true);
  });
  it.each(['y', 'und', 'e', '&', 'and'])('family first, "%s": a record whose Tanner is Q. is rejected and flagged', async (c) => {
    const r = await look(FAMILY_FIRST(c), 'Q.');
    expect(r.accepted).toBe(false);
    expect(r.codes).toContain('author_initial_conflict');
  });
  it.each(['y', 'und', 'e', 'and'])('given first, "%s": a record whose Tanner is Q. is rejected', async (c) => {
    expect((await look(GIVEN_FIRST(c), 'Q.')).accepted).toBe(false);
  });
  it.each(['y', 'und', 'e', 'and'])('given first, "%s": the record\'s own J. Tanner is accepted', async (c) => {
    expect((await look(GIVEN_FIRST(c), 'J.')).accepted).toBe(true);
  });
  it('control: "y" inside a compound surname is part of it (Ramon y Cajal, S.; CONSTRUCTED record)', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [{ score: 90, DOI: '10.5555/rc', type: 'journal-article', title: ['Estructura de los centros nerviosos de las aves'], issued: { 'date-parts': [[1888]] }, published: { 'date-parts': [[1888]] }, author: [{ family: 'Ramón y Cajal', given: 'Santiago' }] }] } } });
    const o = await lib.findDOIFromReferenceDetailed('Ramón y Cajal, S. (1888). Estructura de los centros nerviosos de las aves. Rev Trim Histol Norm Patol, 1, 1-10.');
    expect(o.result?.doi).toBe('10.5555/rc');
  });
  it('control: a capital Y. is an initial, not a connector (Sinai, Y. G.)', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [{ score: 90, DOI: '10.5555/s', type: 'journal-article', title: ['Dynamical systems with elastic reflections'], issued: { 'date-parts': [[1970]] }, published: { 'date-parts': [[1970]] }, author: [{ family: 'Sinai', given: 'Ia. G.' }] }] } } });
    const o = await lib.findDOIFromReferenceDetailed('Sinai, Y. G. (1970). Dynamical systems with elastic reflections. Russian Math Surveys, 25, 137-189.');
    expect(o.result?.doi).toBe('10.5555/s');
  });
});

describe('splitAuthorList reads the same connectors', () => {
  it.each([
    ['Paykel, E. S., Myers, J. K., Lindenthal, J. J. y Tanner, J.', ['Paykel, E. S.', 'Myers, J. K.', 'Lindenthal, J. J.', 'Tanner, J.']],
    ['Smith J und Lee K', ['Smith J', 'Lee K']],
    ['J. Smith e K. Lee', ['J. Smith', 'K. Lee']],
    ['Smith JA y Lee KB', ['Smith JA', 'Lee KB']],
    ['Lee, Y. e Smith, E.', ['Lee, Y.', 'Smith, E.']],
    ['Ramón y Cajal, S.', ['Ramón y Cajal, S.']],
    ['Ministerio de Salud y Protección Social', ['Ministerio de Salud y Protección Social']],
    ['Smith, Y., Lee, E.', ['Smith, Y.', 'Lee, E.']],
    // Real author sections from Crossref deposits where an undotted capital E is an initial.
    ['Dluzen D. E , Muraoka S. , & Landgraf R.', ['Dluzen D. E', 'Muraoka S.', 'Landgraf R.']],
    ['Babcock, J. C, Green, C. E & Robie, C', ['Babcock, J. C', 'Green, C. E', 'Robie, C']],
    ['Steg, L, Van den Berg, A. E & de Groot, J.I.M', ['Steg, L', 'Van den Berg, A. E', 'de Groot, J.I.M']],
  ])('%s', (text, expected) => {
    expect(lib.splitAuthorList(text)).toEqual(expected);
  });
});
