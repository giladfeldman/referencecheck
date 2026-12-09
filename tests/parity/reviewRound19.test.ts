/**
 * v0.3.0 review, attempt 19 (2026-11-19). Class: "the author check of v0.3.0 rejects a right
 * record 0.2.x accepted". The given-name check of round 17 took a second surname ("Hernandez
 * Ruiz") or a suffix ("Smith Jr") for a given name; the whole-word compare missed initials
 * written on to the surname ("SmithJA") and particles joined to the Crossref family ("DeJong",
 * "VanDerBerg"). Review 19 then found the sole-entry rule missing "et al.", a list of double
 * surnames with no given names vetoed, and "Hsiao-Ming" taken for another person than
 * "Xiaoming". Review 22 found two-letter ("XuJ") and leading ("JSmith") glued initials, initials
 * glued to the Crossref family, a title word taken for a given name, and the family-first lift
 * applied to "Garcia Lopez, M.". Review 23 found the title search landing on an author's given
 * name, the family-first lift on a comma list, and a sole entry before a bare year taken for
 * part of a list. Review 24 found a given name sharing only its initial with the cited surname
 * ("Larry" / "Little") taken for agreement; review 25 found the fix for it rejecting spellings
 * ("Mohamed" / "Muhammad") and "Lu" read in order in "Louis"; review 26 found accented surnames
 * that 0.2.x read cut short, an initial of the next surname, and a title after a comma; review 27
 * found an accent hiding a comma pair from 0.2.x, which then read the first word only; review 28
 * found a one-word title taken from the surname after a middle initial. The release corpus diff
 * (round 30) found a list number read as part of the first author. 0.2.x
 * decided every case below correctly.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
const axiosPostMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: axiosGetMock, head: jest.fn(), post: axiosPostMock, isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

beforeEach(() => {
  axiosGetMock.mockReset();
  axiosPostMock.mockReset();
  axiosPostMock.mockRejectedValue(new Error('simple text query unavailable'));
});

const SD = 'Sleep deprivation affects memory';
const accepts = async (text: string, people: Array<[string, string]>, title = SD) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [{
    DOI: '10.1000/found', score: 90, title: [title],
    author: people.map(([family, given]) => ({ family, given })),
    published: { 'date-parts': [[2014, 1, 1]] },
  }] } } });
  return (await lib.findDOIFromReference(text))?.doi === '10.1000/found';
};

describe('the right record is accepted', () => {
  it.each([
    [`Hernandez Ruiz (2014). ${SD}. J Sleep Res.`, [['Hernandez', 'Maria']]],
    [`Smith Jr (2014). ${SD}. J Sleep Res.`, [['Smith', 'Robert']]],
    [`Smith Jr. (2014). ${SD}. J Sleep Res.`, [['Smith', 'Robert']]],
    [`SmithJA, Jones KL (2014). ${SD}. J Sleep Res.`, [['Smith', 'John A']]],
    [`Jong, A. (2014). ${SD}. J Sleep Res.`, [['DeJong', 'A']]],
    [`Berg, A. (2014). ${SD}. J Sleep Res.`, [['VanDerBerg', 'A']]],
    // review 19: "et al." after a sole double surname, a family-first list, an older romanisation
    [`Hernandez Ruiz et al. (2014). ${SD}. J Sleep Res.`, [['Hernandez', 'Maria'], ['Lopez', 'Juan']]],
    [`Hernandez Ruiz and others (2014). ${SD}. J Sleep Res.`, [['Hernandez', 'Maria']]],
    [`Hernandez Ruiz and Lopez Garcia (2014). ${SD}. J Sleep Res.`, [['Hernandez', 'Maria'], ['Lopez', 'Ana']]],
    [`Wang Hsiao-Ming and Li Hua (2014). ${SD}. J Sleep Res.`, [['Wang', 'Xiaoming'], ['Li', 'Hua']]],
    // review 20: particles joined on the reference side
    [`DeJong, P. (2014). ${SD}. J Sleep Res.`, [['Jong', 'P.']]],
    [`VanDyke, J. (2014). ${SD}. J Sleep Res.`, [['Dyke', 'J.']]],
    [`VanDerBerg, J. (2014). ${SD}. J Sleep Res.`, [['Berg', 'J.']]],
    // review 21: initials glued to a surname with a capital inside it
    [`McDonaldJA (2014). ${SD}. J Sleep Res.`, [['McDonald', 'James A.']]],
    [`VanDerBergJ (2014). ${SD}. J Sleep Res.`, [['Berg', 'J.']]],
    [`OBrienJ (2014). ${SD}. J Sleep Res.`, [['OBrien', 'J.']]],
    [`Smith-JonesJA (2014). ${SD}. J Sleep Res.`, [['Smith-Jones', 'J. A.']]],
    // review 22: two-letter and leading glued initials, initials glued to the Crossref family
    [`XuJ (2014). ${SD}. J Sleep Res.`, [['Xu', 'Jie']]],
    [`LiJ, WuK (2014). ${SD}. J Sleep Res.`, [['Li', 'J'], ['Wu', 'K']]],
    [`JSmith (2014). ${SD}. J Sleep Res.`, [['Smith', 'J.']]],
    [`Smith J. (2014). ${SD}. J Sleep Res.`, [['SmithJA', 'Jane']]],
  ] as Array<[string, Array<[string, string]>]>)('%j', async (text, people) => {
    expect(await accepts(text, people)).toBe(true);
    expect(await accepts(text, [['Okafor', 'Zoe']])).toBe(false);
  });
});

describe('a title word next to the family name is not a given name (review 22)', () => {
  it('accepts WangL against Wang/Lei when the title is "Wang Group Studies"', async () => {
    const text = 'WangL. 2014. Wang Group Studies. J Sleep Res.';
    expect(await accepts(text, [['Wang', 'Lei']], 'Wang Group Studies')).toBe(true);
    expect(await accepts(text, [['Okafor', 'Zoe']], 'Wang Group Studies')).toBe(false);
  });
});

describe('review 23', () => {
  const DA = 'Diabetes in adults';
  it.each([
    `Hernandez Ruiz, 2014, ${DA}, Nature 12`,
    `Hernandez Ruiz 2014 ${DA}. Nature`,
  ])('a sole double surname before a bare year is read family first: %j', async (text) => {
    expect(await accepts(text, [['Hernandez', 'Maria']], DA)).toBe(true);
    expect(await accepts(text, [['Okafor', 'Zoe']], DA)).toBe(false);
  });
  it('a title opening that is a cited given name does not switch the check off', async () => {
    expect(await accepts('Hope Rowe, Anne Bell (2014). Hope. Nature.', [['Hope', 'Zoe']], 'Hope')).toBe(false);
  });
  it('a comma list whose given names are two record families stays rejected', async () => {
    expect(await accepts(`Mark Little, Grace Collins (2014). ${SD}. J Sleep Res.`, [['Mark', 'Zoe'], ['Grace', 'Quinn']])).toBe(false);
  });
});

describe('review 24: a given name sharing only an initial with a cited surname', () => {
  it.each([
    [`Mark Little, Grace Collins (2014). ${SD}. J Sleep Res.`, 'Mark', 'Larry'],
    [`John Smith, Mary Jones (2014). ${SD}. J Sleep Res.`, 'John', 'Sam'],
    [`Pieter Van Berg, Ann Lee (2014). ${SD}. J Sleep Res.`, 'Pieter', 'Victor'],
  ])('%j vs a record by %s, %s is rejected', async (text, family, given) => {
    expect(await accepts(text, [[family, given]])).toBe(false);
  });
  it.each([['Tom', 'Thomas'], ['Mike', 'Michael'], ['Kate', 'Katherine'], ['Mark', 'M.']])('"%s Little" vs a record by Little, %s is accepted', async (cited, given) => {
    expect(await accepts(`${cited} Little, Grace Collins (2014). ${SD}. J Sleep Res.`, [['Little', given]])).toBe(true);
  });
});

describe('review 25', () => {
  it.each([['Lu', 'Louis'], ['Ng', 'Nigel'], ['Li', 'Lois'], ['Xi', 'Xavier']])('"Mark %s" vs a record by Mark, %s is rejected', async (surname, given) => {
    expect(await accepts(`Mark ${surname}, Grace Collins (2014). ${SD}. J Sleep Res.`, [['Mark', given]])).toBe(false);
  });
  it.each([
    ['Mohamed Hassan', 'Hassan', 'Muhammad'], ['Piotr Nowak', 'Nowak', 'Peter'], ['Jan Nowak', 'Nowak', 'John'],
    ['Jim Little', 'Little', 'James'], ['Jack Little', 'Little', 'John'],
  ])('"%s" vs a record by %s, %s is accepted (0.2.x read that surname)', async (cited, family, given) => {
    expect(await accepts(`${cited}, Grace Collins (2014). ${SD}. J Sleep Res.`, [[family, given]])).toBe(true);
  });
});

describe('review 26', () => {
  it.each([
    ['García Mohamed and López Ana', 'Garcia', 'Muhammad'],
    ['Núñez Piotr and López Ana', 'Nunez', 'Peter'],
  ])('"%s" vs a record by %s, %s is accepted (0.2.x read the surname cut at the accent, or none)', async (cited, family, given) => {
    expect(await accepts(`${cited} (2014). ${SD}. J Sleep Res.`, [[family, given]])).toBe(true);
  });
  it('an initial of the next surname does not agree: "J. Mark Little" vs a record by Mark, Jane', async () => {
    expect(await accepts(`J. Mark Little, Grace Collins (2014). ${SD}. J Sleep Res.`, [['Mark', 'Jane']])).toBe(false);
    expect(await accepts(`J. Mark Little, Grace Collins (2014). ${SD}. J Sleep Res.`, [['Little', 'Jane']])).toBe(true);
  });
  it('a title after a comma is found: "..., Mark my words (2014)." vs a record by Mark, Zoe', async () => {
    expect(await accepts('Mark Little, Grace Collins, Mark my words (2014).', [['Mark', 'Zoe']], 'Mark my words')).toBe(false);
  });
});

describe('review 27', () => {
  it.each([
    ['Hernández Núñez, López García', [['Hernández', 'María'], ['López', 'Ana']]],
    ['Pérez Gómez, Ruiz Ortega', [['Pérez', 'Lucía'], ['Ruiz', 'Ana']]],
    ['Muñoz Peña, Díaz Ortega', [['Muñoz', 'Elena'], ['Díaz', 'Rosa']]],
  ])('"%s" (an accent hides the comma pair from 0.2.x) vs the right record is accepted', async (cited, people) => {
    expect(await accepts(`${cited} (2014). ${SD}. J Sleep Res.`, people as [string, string][])).toBe(true);
    expect(await accepts(`${cited} (2014). ${SD}. J Sleep Res.`, [['Okafor', 'Zoe']])).toBe(false);
  });
});

describe('review 28', () => {
  const text = 'Zoe A. Mark, Anna B. Hope (2014). Hope. Journal of Names.';
  it('a surname after a middle initial is not the title: "Anna B. Hope" vs a record by Hope, Carl titled "Hope"', async () => {
    expect(await accepts(text, [['Hope', 'Carl']], 'Hope')).toBe(false);
    expect(await accepts(text, [['Hope', 'Anna']], 'Hope')).toBe(true);
  });
  it('a title after an initial is still found when it does not end the entry', async () => {
    expect(await accepts('Smith J. Hope. J Sleep Res 2014.', [['Smith', 'John']], 'Hope')).toBe(true);
  });
});

describe('round 30 (release corpus diff): a list number before the first author', () => {
  it.each([
    [`15. Okafor ZA, Little GM, Collins AB. ${SD}. J Sleep Res. 2014;5:1-9.`],
    [`[3] Okafor ZA, Little GM, Collins AB. ${SD}. J Sleep Res. 2014;5:1-9.`],
    [`(4) Okafor ZA, Little GM. ${SD}. J Sleep Res. 2014;5:1-9.`],
    [`4) Okafor, Z. A., & Little, G. M. (2014). ${SD}. J Sleep Res.`],
  ])('%j: the right record is accepted, a record by another author is rejected', async (text) => {
    expect(await accepts(text, [['Okafor', 'Zara'], ['Little', 'Grace']])).toBe(true);
    expect(await accepts(text, [['Mensah', 'Kofi']])).toBe(false);
  });
});

describe('records by other authors are still rejected', () => {
  it.each([
    [`Donald, A. (2014). ${SD}. J Sleep Res.`, 'MacDonald', 'A'],
    [`MacDonald, A. (2014). ${SD}. J Sleep Res.`, 'Donald', 'A'],
    [`Mark Little, Grace Collins (2014). ${SD}. J Sleep Res.`, 'Mark', 'Zoe'],
    [`Little Mark & Collins Grace 2014. ${SD}. J Sleep Res.`, 'Mark', 'Zoe'],
    [`Mark Little and Grace Collins (2014). ${SD}. J Sleep Res.`, 'Mark', 'Zoe'],
    // review 22: a family that is only the first half of a cited "Garcia Lopez, M." entry
    [`Garcia Lopez, M. (2014). ${SD}. J Sleep Res.`, 'Garcia', 'Ana'],
    // "O" and "De" glued to the surname are part of it (as "Mac" is)
    [`OBrien, J. (2014). ${SD}. J Sleep Res.`, 'Brien', 'J.'],
  ])('%j vs a record by %s', async (text, family, given) => {
    expect(await accepts(text, [[family, given]])).toBe(false);
  });
  it('rejects "Garcia Lopez, M., Rosa Diaz, A." vs a record by Ana Garcia and Luis Rosa', async () => {
    expect(await accepts(`Garcia Lopez, M., Rosa Diaz, A. (2014). ${SD}. J Sleep Res.`, [['Garcia', 'Ana'], ['Rosa', 'Luis']])).toBe(false);
  });
});
