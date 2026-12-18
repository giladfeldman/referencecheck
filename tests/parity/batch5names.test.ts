/**
 * Batch 5 (names and author comparison), 0.10.0. One describe per debt item; one test per
 * member of the class the item belongs to; controls (shapes that must stay as they are) are
 * marked "control". The DOI matcher is driven through findDOIFromReferenceDetailed with the
 * Crossref search mocked to return one candidate record.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');
const surnames: any = await import('../../src/util/surnames.js');

const date = (y: number, m?: number) => ({ 'date-parts': [m ? [y, m] : [y]] });
const P = (family: string, given?: string) => (given === undefined ? { family } : { family, given });
const rec = (title: string, author: any[], y = 2019, extra: any = {}) => ({
  DOI: '10.5555/b5.test', score: 90, type: 'journal-article', title: [title], 'container-title': ['Journal of Sleep Research'],
  author, issued: date(y), published: date(y), ...extra,
});
/** The search outcome for one reference against one candidate: accepted or not, and the author check. */
const look = async (text: string, record: any): Promise<{ accepted: boolean; author: string | undefined }> => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [record] } } });
  const o = await lib.findDOIFromReferenceDetailed(text);
  const checked = o.result ?? o.rejected[0];
  return { accepted: o.result !== null, author: checked?.authorCheck };
};
const T = 'Sleep deprivation affects working memory in adults';

// ---------------------------------------------------------------------------------------------
describe('d-84296a: compare back: a list of three or more cited persons with at most one in the record is another work', () => {
  // The initials half of d-84296a (a shared surname whose cited initials conflict with the
  // record's given name) is NOT changed: rounds 11 and 17 and the 0.2.x parity set accept such
  // records ("Moodie, L." / Erica E M, "Smith, J. A." / Karen, "Smith, I." / J.).
  it('APA list of three, only the first in a three-author record: rejected', async () => {
    expect(await look(`Smith, J., Jones, K., & Brown, L. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'John'), P('Lee', 'Ann'), P('Wang', 'Wei')]))).toEqual({ accepted: false, author: 'mismatched' });
  });
  it('Vancouver list of three, only the first in the record: rejected', async () => {
    expect(await look(`Smith J, Jones K, Brown L. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('Smith', 'John'), P('Lee', 'Ann'), P('Wang', 'Wei')]))).toEqual({ accepted: false, author: 'mismatched' });
  });
  it('APA list of three with "et al.", only the first in the record: rejected', async () => {
    expect(await look(`Smith, J., Jones, K., Brown, L., et al. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'John'), P('Lee', 'Ann'), P('Wang', 'Wei'), P('Kim', 'Min')]))).toEqual({ accepted: false, author: 'mismatched' });
  });
  it('Vancouver list of four, only the second in a two-author record: rejected', async () => {
    expect(await look(`Smith J, Jones K, Brown L, Green M. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('Jones', 'Kate'), P('Okafor', 'Zoe')]))).toEqual({ accepted: false, author: 'mismatched' });
  });
  // controls
  it('control: two of three cited authors in the record: accepted', async () => {
    expect(await look(`Smith, J., Jones, K., & Brown, L. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'John'), P('Jones', 'Kate'), P('Lee', 'Ann')]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('control: two-author reference, one in the record: accepted (too little to compare back)', async () => {
    expect(await look(`Smith, J., & Jones, K. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'John'), P('Lee', 'Ann')]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('control: a record listing only the first author: accepted', async () => {
    expect(await look(`Smith, J., Jones, K., & Brown, L. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'John')]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('control: misspelt co-authors (Jonse / Jones, Brwon / Brown) still count: accepted', async () => {
    expect(await look(`Smith, J., Jonse, K., & Brwon, L. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'John'), P('Jones', 'Kate'), P('Brown', 'Lee')]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('control: a co-author deposited given and family swapped still counts: accepted', async () => {
    expect(await look(`Smith, J., Jones, K., & Brown, L. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'John'), P('Kate', 'Jones'), P('Lee', 'Ann')]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('control: a record with a co-author in another script: accepted', async () => {
    expect(await look(`Smith, J., Wang, X., & Li, H. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'John'), P('王', '晓明'), P('李', '华')]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('control: given-first list with full given names keeps the 0.3.0 check: accepted', async () => {
    expect(await look(`John A. Smith, Kate Jones (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'John A.'), P('Jones', 'Kate')]))).toEqual({ accepted: true, author: 'matched' });
  });
});

// ---------------------------------------------------------------------------------------------
describe('d-1a3b00: a group author is compared with the record\'s group author (Crossref author.name)', () => {
  const osc = { ...rec('Estimating the reproducibility of psychological science', [{ name: 'Open Science Collaboration', sequence: 'first' }], 2015), DOI: '10.1126/science.aac4716', 'container-title': ['Science'], volume: '349', issue: '6251' };
  it('"Open Science Collaboration. (2015)" against the record (10.1126/science.aac4716): matched', async () => {
    expect(await look('Open Science Collaboration. (2015). Estimating the reproducibility of psychological science. Science, 349(6251), aac4716.', osc)).toEqual({ accepted: true, author: 'matched' });
  });
  it('"World Health Organization. (2019)" against a record by the World Health Organization: matched', async () => {
    expect(await look(`World Health Organization. (2019). ${T}. Journal of Sleep Research.`, rec(T, [{ name: 'World Health Organization' }]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('a leading "The" on the record side ("The Open Science Collaboration"): matched', async () => {
    expect(await look('Open Science Collaboration. (2015). Estimating the reproducibility of psychological science. Science, 349(6251), aac4716.', { ...osc, author: [{ name: 'The Open Science Collaboration' }] })).toEqual({ accepted: true, author: 'matched' });
  });
  it('Vancouver group author "Open Science Collaboration. Title. Science. 2015": matched', async () => {
    expect(await look('Open Science Collaboration. Estimating the reproducibility of psychological science. Science. 2015;349(6251):aac4716.', osc)).toEqual({ accepted: true, author: 'matched' });
  });
  // controls
  it('control: group reference, record of persons only: not_comparable, accepted (round 11)', async () => {
    expect(await look(`Research Group. (2019). ${T}. Journal of Sleep Research.`, rec(T, [P('Smith', 'John')]))).toEqual({ accepted: true, author: 'not_comparable' });
  });
  it('control: another group name (an abbreviation may name the same group): not_comparable, accepted', async () => {
    expect(await look('Open Science Collaboration. (2015). Estimating the reproducibility of psychological science. Science, 349(6251), aac4716.', { ...osc, author: [{ name: 'OSC' }] })).toEqual({ accepted: true, author: 'not_comparable' });
  });
});

// ---------------------------------------------------------------------------------------------
describe('d-b12723: one-letter surnames ("R SK", "R, S. K.", "S. K. R") are read and compared with a one-letter family', () => {
  // 10.1109/icaccs60874.2024.10717184 (Crossref: family "R", given "Shakthi Kiran", ...).
  const people = [P('R', 'Shakthi Kiran'), P('A', 'Sugumar'), P('R', 'Vishnuprabhu'), P('M', 'Sanjeeva Kumar'), P('J', 'Sreemathy')];
  const FR = 'Retracted: Faux Reality Detector';
  const right = { ...rec(FR, people, 2024), DOI: '10.1109/icaccs60874.2024.10717184', type: 'proceedings-article', 'container-title': ['2024 10th International Conference on Advanced Computing and Communication Systems (ICACCS)'], published: date(2024, 3) };
  const wrong = { ...right, DOI: '10.1109/icaccs60874.2024.other', author: [P('McNutt', 'Marcia')] };
  const venue = '2024 10th International Conference on Advanced Computing and Communication Systems (ICACCS)';
  const vancouver = `R SK, A S, R V, M SK, J S. ${FR}. ${venue}. 2024.`;
  const apa = `R, S. K., A, S., R, V., M, S. K., & J, S. (2024). ${FR}. ${venue}.`;
  const ieee = `S. K. R, S. A, V. R, S. K. M, S. J, "${FR}," ${venue}, 2024.`;
  const dotted = `R S.K., A S., R V. ${FR}. ${venue}. 2024.`;
  it('Vancouver "R SK, A S ..." against the right record: accepted, matched', async () => {
    expect(await look(vancouver, right)).toEqual({ accepted: true, author: 'matched' });
  });
  it('APA "R, S. K., A, S. ..." against the right record: accepted, matched', async () => {
    expect(await look(apa, right)).toEqual({ accepted: true, author: 'matched' });
  });
  it('IEEE "S. K. R, S. A ..." against the right record: accepted, matched', async () => {
    expect(await look(ieee, right)).toEqual({ accepted: true, author: 'matched' });
  });
  it('Vancouver with dotted initials "R S.K., A S." against the right record: accepted, matched', async () => {
    expect(await look(dotted, right)).toEqual({ accepted: true, author: 'matched' });
  });
  // not watched failing: already right on 0.9.0 (another reader read the name); kept as a member of the class.
  it('Vancouver against a same-title record by another author: rejected', async () => {
    expect(await look(vancouver, wrong)).toEqual({ accepted: false, author: 'mismatched' });
  });
  it('APA against a same-title record by another author: rejected', async () => {
    expect(await look(apa, wrong)).toEqual({ accepted: false, author: 'mismatched' });
  });
  it('IEEE against a same-title record by another author: rejected', async () => {
    expect(await look(ieee, wrong)).toEqual({ accepted: false, author: 'mismatched' });
  });
  it('APA against a record with another author and a Han-script author: rejected', async () => {
    expect(await look(apa, { ...wrong, author: [P('McNutt', 'Marcia'), P('王', '伟')] })).toEqual({ accepted: false, author: 'mismatched' });
  });
  it('one-letter surname with a conflicting given name ("R SK" / R, Vishnuprabhu): rejected', async () => {
    expect(await look(`R SK. ${FR}. ${venue}. 2024.`, { ...right, author: [P('R', 'Vishnuprabhu')] })).toEqual({ accepted: false, author: 'mismatched' });
  });
  // controls
  it('control: Vancouver "Smith J, Jones K" is read as before', async () => {
    expect(await look(`Smith J, Jones K. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('Jones', 'Kate')]))).toEqual({ accepted: true, author: 'matched' });
  });
});

// ---------------------------------------------------------------------------------------------
describe('d-549047: Vancouver names in capitals are read in the DOI matcher', () => {
  const ref = `IWAMOTO J, TAKEDA T. ${T}. J Sleep Res. 2019;12:1-9.`;
  it('"IWAMOTO J, TAKEDA T" against a record listing Takeda: accepted', async () => {
    expect(await look(ref, rec(T, [P('Takeda', 'Tomoko')]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('capitals with particles "VAN DER BERG JH" against van der Berg: accepted', async () => {
    expect(await look(`VAN DER BERG JH, SMITH K. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('van der Berg', 'Jan H.')]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('capitals with particles, the second author in the record: accepted', async () => {
    expect(await look(`VAN DER BERG JH, SMITH K. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('Smith', 'Kate')]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('capitals with a two-word surname, the second author in the record: accepted', async () => {
    expect(await look(`GARCIA MARQUEZ G, LOPEZ J. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('Lopez', 'Juan')]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('capitals then "et al.", the second author in the record: accepted', async () => {
    expect(await look(`IWAMOTO J, TAKEDA T, et al. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('Takeda', 'Tomoko')]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('capitals with an accent ("MÜLLER K, TAKEDA T"), the second author in the record: accepted', async () => {
    expect(await look(`MÜLLER K, TAKEDA T. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('Takeda', 'Tomoko')]))).toEqual({ accepted: true, author: 'matched' });
  });
  // controls
  it('control: capitals against a record by another author: rejected', async () => {
    expect(await look(ref, rec(T, [P('Okafor', 'Zoe')]))).toEqual({ accepted: false, author: 'mismatched' });
  });
  it('a group author in capitals is not read as a person ("WORLD HEALTH ORGANIZATION."): not_comparable', async () => {
    expect(await look(`WORLD HEALTH ORGANIZATION. ${T}. Geneva: WHO; 2019.`, rec(T, [P('Smith', 'John')]))).toEqual({ accepted: true, author: 'not_comparable' });
  });
});

// ---------------------------------------------------------------------------------------------
describe('d-7af332: a separate "d" / "D" before one word is an initial, not the particle', () => {
  it('parseName("D Smith"): surname smith, initial d', () => {
    expect(lib.parseName('D Smith')).toMatchObject({ surname: 'smith', initials: 'd', order: 'known' });
  });
  it('parseName("d smith") (folded): surname smith, initial d', () => {
    expect(lib.parseName('d smith')).toMatchObject({ surname: 'smith', initials: 'd', order: 'known' });
  });
  it('compareAuthors("D Smith", "Smith, D."): 1', () => {
    expect(lib.compareAuthors(['D Smith'], ['Smith, D.'])).toBe(1);
  });
  // controls
  it('control: parseName("D\'Angelo M"): surname d angelo', () => {
    expect(lib.parseName("D'Angelo M")).toMatchObject({ surname: 'd angelo', initials: 'm' });
  });
  it('control: parseName("d angelo m") (folded D\'Angelo M): surname d angelo', () => {
    expect(lib.parseName('d angelo m')).toMatchObject({ surname: 'd angelo', initials: 'm' });
  });
  it('control: parseName("o brien") keeps the particle', () => {
    expect(lib.parseName('o brien')).toMatchObject({ surname: 'o brien' });
  });
  it('control: parseName("van der Berg") keeps the particles', () => {
    expect(lib.parseName('van der Berg')).toMatchObject({ surname: 'van der berg' });
  });
  it('control: a folded "d angelo" alone still compares with D\'Angelo, M. at 0.75', () => {
    expect(lib.compareAuthors(['d angelo'], ["D'Angelo, M."])).toBe(0.75);
  });
});

// ---------------------------------------------------------------------------------------------
describe('d-9f33a3: "Garcia Marquez G." (period, no comma) is also read with the surname Garcia Marquez', () => {
  it('compareAuthors("Garcia Marquez G.", "Garcia Marquez, Gabriel") at least 0.75', () => {
    expect(lib.compareAuthors(['Garcia Marquez G.'], ['Garcia Marquez, Gabriel'])).toBeGreaterThanOrEqual(0.75);
  });
  // not watched failing: already right on 0.9.0 (another reader read the name); kept as a member of the class.
  it('compareAuthors("Garcia Marquez G.", "G. Garcia Marquez") at least 0.75', () => {
    expect(lib.compareAuthors(['Garcia Marquez G.'], ['G. Garcia Marquez'])).toBeGreaterThanOrEqual(0.75);
  });
  it('compareAuthors("Garcia Marquez G.", "Gabriel Garcia Marquez") at least 0.75', () => {
    expect(lib.compareAuthors(['Garcia Marquez G.'], ['Gabriel Garcia Marquez'])).toBeGreaterThanOrEqual(0.75);
  });
  // controls
  it('control: parseName("Smith John A.") stays surname smith (round 11)', () => {
    expect(lib.parseName('Smith John A.')).toMatchObject({ surname: 'smith', initials: 'ja' });
  });
  it('control: "Garcia Marquez G." against "Garcia Marquez, H." stays below 0.75', () => {
    expect(lib.compareAuthors(['Garcia Marquez G.'], ['Garcia Marquez, H.'])).toBeLessThan(0.75);
  });
});

// ---------------------------------------------------------------------------------------------
describe('d-86f43a: the cross-script surname match needs the vowels too; the given-name veto is tested', () => {
  it('Cyrillic "Мартин" is not Latin "Morton" (looseSurnameMatch)', () => {
    expect(surnames.looseSurnameMatch('Мартин', 'Morton')).toBe(false);
  });
  it('DOI matcher: "Мартин, А." against a record by Morton, Anna: rejected', async () => {
    expect(await look(`Мартин, А. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Morton', 'Anna')]))).toEqual({ accepted: false, author: 'mismatched' });
  });
  it('dedup: "Мартин, А." against "Morton, A.": 0', () => {
    expect(lib.compareAuthors(['Мартин, А.'], ['Morton, A.'])).toBe(0);
  });
  it('Greek "Μάρκος" is not Latin "Mirkus"', () => {
    expect(surnames.looseSurnameMatch('Μάρκος', 'Mirkus')).toBe(false);
  });
  // controls: transliteration variants keep matching
  const same: Array<[string, string]> = [
    ['Иванов', 'Ivanov'], ['Иванова', 'Ivanov'], ['Чайковский', 'Tchaikovsky'], ['Достоевский', 'Dostoyevsky'],
    ['Шостакович', 'Shostakovich'], ['Хрущёв', 'Khrushchev'], ['Горбачёв', 'Gorbachov'], ['Сергеев', 'Sergeyev'],
    ['Кузнецов', 'Kouznetsov'], ['Петровская', 'Petrovsky'], ['Παπαδόπουλος', 'Papadopoulos'], ['Γεωργίου', 'Georgiou'],
  ];
  for (const [a, b] of same) {
    it(`control: ${a} / ${b} still match`, () => {
      expect(surnames.looseSurnameMatch(a, b)).toBe(true);
    });
  }
  it('control (given-name veto, initials only): "Smith, J." / "Smith, K." scores 0.5', () => {
    expect(lib.compareAuthors(['Smith, J.'], ['Smith, K.'])).toBe(0.5);
  });
  it('control (Wang / Wong): "Wang, X." / "Wong, X." scores 0', () => {
    expect(lib.compareAuthors(['Wang, X.'], ['Wong, X.'])).toBe(0);
  });
  it('control (Wang / Wong) in the DOI matcher: rejected', async () => {
    expect(await look(`Wang, X. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Wong', 'Xiaoming')]))).toEqual({ accepted: false, author: 'mismatched' });
  });
});

// ---------------------------------------------------------------------------------------------
describe('d-061d50: a given-first list whose last surname is the title\'s first word (labelled)', () => {
  const ref = 'Michael J. LaCour, Donald P. Green. Green and the origin of political attitudes. Science. 2014.';
  const title = 'Green and the origin of political attitudes';
  // not watched failing: each was already decided right on 0.9.0; these pin the answers.
  it('record by LaCour and Green: accepted', async () => {
    expect(await look(ref, rec(title, [P('LaCour', 'Michael J.'), P('Green', 'Donald P.')], 2014))).toEqual({ accepted: true, author: 'matched' });
  });
  it('record by Green, Donald P. only: accepted', async () => {
    expect(await look(ref, rec(title, [P('Green', 'Donald P.')], 2014))).toEqual({ accepted: true, author: 'matched' });
  });
  it('record by LaCour only: accepted', async () => {
    expect(await look(ref, rec(title, [P('LaCour', 'Michael J.')], 2014))).toEqual({ accepted: true, author: 'matched' });
  });
  it('record by another Green (Zoe): rejected', async () => {
    expect(await look(ref, rec(title, [P('Green', 'Zoe')], 2014))).toEqual({ accepted: false, author: 'mismatched' });
  });
  it('record by another author: rejected', async () => {
    expect(await look(ref, rec(title, [P('Okafor', 'Zoe')], 2014))).toEqual({ accepted: false, author: 'mismatched' });
  });
});

// ---------------------------------------------------------------------------------------------
describe('d-d9791f: authors are read after every list-number shape', () => {
  const other = rec(T, [P('Okafor', 'Zoe')]);
  it('bare "1 Smith J, Jones K." against another author: rejected', async () => {
    expect(await look(`1 Smith J, Jones K. ${T}. J Sleep Res. 2019;12:1-9.`, other)).toEqual({ accepted: false, author: 'mismatched' });
  });
  it('"[1]Smith J" (no space) against another author: rejected', async () => {
    expect(await look(`[1]Smith J, Jones K. ${T}. J Sleep Res. 2019;12:1-9.`, other)).toEqual({ accepted: false, author: 'mismatched' });
  });
  it('"1.Smith J" (no space) against another author: rejected', async () => {
    expect(await look(`1.Smith J, Jones K. ${T}. J Sleep Res. 2019;12:1-9.`, other)).toEqual({ accepted: false, author: 'mismatched' });
  });
  it('"[1] van der Berg JH" (a particle after the number) against van der Berg: accepted', async () => {
    expect(await look(`[1] van der Berg JH, Jones K. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('van der Berg', 'Jan H.')]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('"(2) de la Cruz M" against de la Cruz: accepted', async () => {
    expect(await look(`(2) de la Cruz M, Jones K. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('de la Cruz', 'Maria')]))).toEqual({ accepted: true, author: 'matched' });
  });
  // controls
  it('control: "15. Smith J" against another author: rejected (round 30)', async () => {
    expect(await look(`15. Smith J, Jones K. ${T}. J Sleep Res. 2019;12:1-9.`, other)).toEqual({ accepted: false, author: 'mismatched' });
  });
  it('control: "[3] Smith, J., & Jones, K. (2019)" against Jones: accepted', async () => {
    expect(await look(`[3] Smith, J., & Jones, K. (2019). ${T}. Journal of Sleep Research.`, rec(T, [P('Jones', 'Kate')]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('control: a title starting with a number ("10 Simple Rules ...") is not a list number', async () => {
    const title = '10 Simple Rules for Better Sleep';
    expect(await look(`${title}. (2019). PLoS Computational Biology, 15, 1-9.`, rec(title, [P('Okafor', 'Zoe')]))).toEqual({ accepted: true, author: 'not_comparable' });
  });
});

// ---------------------------------------------------------------------------------------------
describe('d-60625c: splitAuthorList keeps a group author whole', () => {
  const one: string[] = [
    'Department of Health and Human Services',
    'U.S. Department of Health and Human Services',
    'National Academies of Sciences, Engineering, and Medicine',
    'Centers for Disease Control and Prevention',
    'Department of Health & Human Services',
  ];
  for (const g of one) {
    it(`"${g}" is one author`, () => {
      expect(lib.splitAuthorList(g)).toEqual([g]);
    });
  }
  it('a group, then a person, in one array: two authors', () => {
    expect(lib.splitAuthorList(['Department of Health and Human Services', 'Smith, J.'])).toEqual(['Department of Health and Human Services', 'Smith, J.']);
  });
  it('a group and a person in one string: two authors', () => {
    expect(lib.splitAuthorList('Department of Health and Human Services; Smith, J.')).toEqual(['Department of Health and Human Services', 'Smith, J.']);
  });
  it('a group head then a person after "and" ("Department of Health and Smith J"): two authors, not one', () => {
    expect(lib.splitAuthorList('Department of Health and Smith J')).toEqual(['Department of Health', 'Smith J']);
  });
  it('a surname then a person after "and" ("Smith and Jones J"): two authors, not one', () => {
    expect(lib.splitAuthorList('Smith and Jones J')).toEqual(['Smith', 'Jones J']);
  });
  // not watched failing: already 1 on 0.9.0 (both sides were split alike); kept as the dedup consumer check.
  it('dedup: the group against itself as a one-element array and as a string: 1', () => {
    expect(lib.compareAuthors(['National Academies of Sciences, Engineering, and Medicine'], 'National Academies of Sciences, Engineering, and Medicine')).toBe(1);
  });
  // controls
  const kept: Array<[string, string[]]> = [
    ['Institute of Medicine and National Research Council', ['Institute of Medicine', 'National Research Council']],
    ['Smith, J. and Jones, K.', ['Smith, J.', 'Jones, K.']],
    ['Royal Society of Chemistry, Smith, J.', ['Royal Society of Chemistry', 'Smith, J.']],
    ['Smith J and Jones K', ['Smith J', 'Jones K']],
    ['World Health Organization', ['World Health Organization']],
  ];
  for (const [text, out] of kept) {
    it(`control: "${text}"`, () => {
      expect(lib.splitAuthorList(text)).toEqual(out);
    });
  }
});

// ---------------------------------------------------------------------------------------------
const date2 = (y: number, m: number) => ({ 'date-parts': [[y, m]] });
const jhep = (issue: string, doi: string, title: string, people: any[] = [{ name: 'The CMS collaboration' }, P('Sirunyan', 'A. M.'), P('Tumasyan', 'A.')]) => ({
  DOI: doi, score: 90, type: 'journal-article', title: [title], 'container-title': ['Journal of High Energy Physics'],
  'short-container-title': ['J. High Energ. Phys.'], volume: '2019', issue, 'article-number': '82', author: people,
  issued: date2(2019, Number(issue)), published: date2(2019, Number(issue)),
});
const TOP = 'Search for top quark partners with charge 5/3 in the same-sign dilepton and single-lepton final states in proton-proton collisions at √s = 13 TeV';
const jhep3 = jhep('3', '10.1007/JHEP03(2019)082', TOP);

describe('d-4af8ee: "A. M. Sirunyan et al., JHEP ..." reads the author Sirunyan', () => {
  it('"A. M. Sirunyan et al., JHEP 03 (2019) 082": accepted, matched', async () => {
    expect(await look('A. M. Sirunyan et al., JHEP 03 (2019) 082', jhep3)).toEqual({ accepted: true, author: 'matched' });
  });
  it('"A. M. Sirunyan et al., J. High Energy Phys. 03 (2019) 082": accepted, matched', async () => {
    expect(await look('A. M. Sirunyan et al., J. High Energy Phys. 03 (2019) 082', jhep3)).toEqual({ accepted: true, author: 'matched' });
  });
  // not watched failing: already right on 0.9.0 (another reader read the name); kept as a member of the class.
  it('"A. M. Sirunyan, A. Tumasyan et al., JHEP 03 (2019) 082": accepted, matched', async () => {
    expect(await look('A. M. Sirunyan, A. Tumasyan et al., JHEP 03 (2019) 082', jhep3)).toEqual({ accepted: true, author: 'matched' });
  });
  it('"A. M. Sirunyan et al." against a record by other persons (ATLAS, G. Aad): rejected', async () => {
    expect(await look('A. M. Sirunyan et al., JHEP 03 (2019) 082', jhep('3', '10.1007/JHEP03(2019)082', TOP, [{ name: 'The ATLAS collaboration' }, P('Aad', 'G.')]))).toEqual({ accepted: false, author: 'mismatched' });
  });
  // control
  it('control: issue 11 cited, issue 3 offered: rejected (round 1)', async () => {
    expect((await look('A. M. Sirunyan et al., JHEP 11 (2019) 082', jhep3)).accepted).toBe(false);
  });
});

describe('d-6edcfa: collaboration author lists against a record whose first author is the collaboration', () => {
  it('"CMS Collaboration, A. M. Sirunyan et. al., <title>, JHEP 03 (2019) 082": accepted, matched', async () => {
    expect(await look(`CMS Collaboration, A. M. Sirunyan et. al., ${TOP}, JHEP 03 (2019) 082`, jhep3)).toEqual({ accepted: true, author: 'matched' });
  });
  it('"A. M. Sirunyan et al. [CMS], <title>, JHEP 03 (2019) 082": accepted, matched', async () => {
    expect(await look(`A. M. Sirunyan et al. [CMS], ${TOP}, JHEP 03 (2019) 082`, jhep3)).toEqual({ accepted: true, author: 'matched' });
  });
  it('"CMS Collaboration, JHEP 03 (2019) 082" (the group only, no title): accepted, matched', async () => {
    expect(await look('CMS Collaboration, JHEP 03 (2019) 082', jhep3)).toEqual({ accepted: true, author: 'matched' });
  });
  it('a record listing only the collaboration: "CMS Collaboration, A. M. Sirunyan et. al., <title>": matched', async () => {
    expect(await look(`CMS Collaboration, A. M. Sirunyan et. al., ${TOP}, JHEP 03 (2019) 082`, jhep('3', '10.1007/JHEP03(2019)082', TOP, [{ name: 'CMS Collaboration' }]))).toEqual({ accepted: true, author: 'matched' });
  });
  it('"CMS Collaboration, A. M. Sirunyan et. al., <title>" against a record listing the persons only: matched', async () => {
    expect(await look(`CMS Collaboration, A. M. Sirunyan et. al., ${TOP}, JHEP 03 (2019) 082`, jhep('3', '10.1007/JHEP03(2019)082', TOP, [P('Sirunyan', 'A. M.'), P('Tumasyan', 'A.')]))).toEqual({ accepted: true, author: 'matched' });
  });
  // control
  it('control: "ATLAS Collaboration, G. Aad et al., <title>" against the CMS record: rejected', async () => {
    expect(await look(`ATLAS Collaboration, G. Aad et al., ${TOP}, JHEP 03 (2019) 082`, jhep3)).toEqual({ accepted: false, author: 'mismatched' });
  });
});
