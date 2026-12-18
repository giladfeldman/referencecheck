/**
 * v0.10.0 consult round 3 (2026-12-18, Sol seat), real-world findings. Records as Crossref
 * returns them (fetched 2026-12-18); the reference texts are the published citations.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const date = (...p: number[]) => ({ 'date-parts': [p] });
const look = async (text: string, record: any) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [{ score: 90, type: 'journal-article', ...record }] } } });
  const o = await lib.findDOIFromReferenceDetailed(text);
  const checked = o.result ?? o.rejected[0];
  return { accepted: o.result !== null, author: checked?.authorCheck, reason: o.rejected[0]?.reason, codes: (o.flags ?? []).map((f: any) => f.code) };
};
const P = (family: string, given: string) => ({ family, given });

describe('initials: a romanised Cyrillic Ya/Ia/Ja is one initial', () => {
  const ST = 'Investigation of the stability of a stationary solution of a system of equations for the plane movement of an incompressible viscous liquid';
  const SINAI = { DOI: '10.1016/0021-8928(62)90149-1', title: [ST], 'container-title': ['Journal of Applied Mathematics and Mechanics'], volume: '25', page: '1700-1705', issued: date(1961, 1), published: date(1961, 1), author: [P('Meshalkin', 'L.D.'), P('Sinai', 'Ia.G.')] };
  it('real: "Meshalkin, L.D., Sinai, Y.G. (1961) ..." against 10.1016/0021-8928(62)90149-1 (Sinai, Ia.G.): accepted, not flagged', async () => {
    const l = await look(`Meshalkin, L.D., Sinai, Y.G. (1961). ${ST}. J. Appl. Math. Mech. 25, 1700–1705.`, SINAI);
    expect(l.accepted).toBe(true);
    expect(l.codes).not.toContain('author_initial_conflict');
  });
  it('control: "Meshalkin, L.D., Sinai, K.G." is still rejected', async () => {
    const l = await look(`Meshalkin, L.D., Sinai, K.G. (1961). ${ST}. J. Appl. Math. Mech. 25, 1700–1705.`, SINAI);
    expect(l.accepted).toBe(false);
  });
});

describe('Vancouver entries with four initials or a particle and initial after them', () => {
  it('real: "Gioia SMCL, Babinski M, Weiss DJ, Kerr AAFS (2010) ..." against 10.1016/j.atmosres.2010.08.016: accepted, matched', async () => {
    const T = 'Insights into the dynamics and sources of atmospheric lead and particulate matter in São Paulo, Brazil, from high temporal resolution sampling';
    const l = await look(`Gioia SMCL, Babinski M, Weiss DJ, Kerr AAFS (2010) ${T}. Atmos Res 98:478–485.`, {
      DOI: '10.1016/j.atmosres.2010.08.016', title: [T], 'container-title': ['Atmospheric Research'], volume: '98', page: '478-485', issued: date(2010, 11), published: date(2010, 11),
      author: [P('Gioia', 'Simone M.C.L.'), P('Babinski', 'Marly'), P('Weiss', 'Dominik J.'), P('Kerr', 'Américo A.F.S.')],
    });
    expect(l.accepted).toBe(true);
    expect(l.author).toBe('matched');
  });
  it('real: "Gomes LE de O, Correa LB, Sá F, Neto RR, Bernardino AF (2017) ..." against 10.1016/j.marpolbul.2017.04.056: accepted, matched', async () => {
    const T = 'The impacts of the Samarco mine tailing spill on the Rio Doce estuary, Eastern Brazil';
    const l = await look(`Gomes LE de O, Correa LB, Sá F, Neto RR, Bernardino AF (2017) ${T}. Mar Pollut Bull 120:28–36.`, {
      DOI: '10.1016/j.marpolbul.2017.04.056', title: [T], 'container-title': ['Marine Pollution Bulletin'], volume: '120', page: '28-36', issued: date(2017, 7), published: date(2017, 7),
      author: [P('Gomes', 'Luiz Eduardo de Oliveira'), P('Correa', 'Lucas Barreto'), P('Sá', 'Fabian'), P('Neto', 'Renato Rodrigues'), P('Bernardino', 'Angelo Fraga')],
    });
    expect(l.accepted).toBe(true);
    expect(l.author).toBe('matched');
  });
});

describe('splitAuthorList: an organisation tail ending in a country is its own organisation', () => {
  it('real (Barnet NHS Health Checks report 2013): "Department of Health and Public Health England" is 2 authors', () => {
    expect(lib.splitAuthorList('Department of Health and Public Health England')).toEqual(['Department of Health', 'Public Health England']);
  });
  it('control (round 2): "Department of Education and Early Childhood Development" stays one', () => {
    expect(lib.splitAuthorList('Department of Education and Early Childhood Development')).toHaveLength(1);
  });
});
