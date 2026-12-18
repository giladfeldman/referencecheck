/**
 * Owner decisions on reading author names (2026-12-18), 0.10.0. One describe per item; one test
 * per member of each class; controls (shapes that must stay as they are) are marked "control".
 * The DOI matcher is driven through findDOIFromReferenceDetailed with the Crossref search mocked
 * to return one candidate record. Real cases come from the 2026-12-18 name-decisions evidence
 * (citing article and reference key given in each test name).
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const date = (y: number) => ({ 'date-parts': [[y]] });
const P = (family: string, given?: string) => (given === undefined ? { family } : { family, given });
const DOI = '10.5555/owner.1218';
const rec = (title: string, author: any[], y = 2019, extra: any = {}) => ({
  DOI, score: 90, type: 'journal-article', title: [title], 'container-title': ['Journal of Sleep Research'],
  author, issued: date(y), published: date(y), ...extra,
});
interface Look { accepted: boolean; author: string | undefined; reason: string | undefined; flags: any[] }
const look = async (text: string, record: any): Promise<Look> => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [record] } } });
  const o = await lib.findDOIFromReferenceDetailed(text);
  const checked = o.result ?? o.rejected[0];
  return { accepted: o.result !== null, author: checked?.authorCheck, reason: o.rejected[0]?.reason, flags: o.flags ?? [] };
};
const codes = (l: Look) => l.flags.map((f: any) => f.code);
const T = 'Sleep deprivation affects working memory in adults';
const KAREN = rec(T, [P('Smith', 'Karen')]);

// ---------------------------------------------------------------------------------------------
describe('d-67c771: compare back counts each record person for at most one cited person', () => {
  it('real: "Singh S, Roy D, Sinha K, ..." (2020) against 10.1177/0973134220200311 (Nitika Singh, Gupta, Kar): rejected', async () => {
    const wrong = rec('Mental health impact of COVID-19 lockdown in children and adolescents', [P('Singh', 'Nitika'), P('Gupta', 'Rajeev'), P('Kar', 'Sujita Kumar')], 2020, { DOI: '10.1177/0973134220200311' });
    const l = await look('Singh S, Roy D, Sinha K, Parveen S, Sharma G, Joshi G (2020) Impact of COVID-19 and lockdown on mental health of children and adolescents: a narrative review with recommendations. Psychiatry Res 293:113429', wrong);
    expect(l.accepted).toBe(false);
  });
  it('Vancouver: the near name (Sinha) is not counted on the record person (Singh) another cited person matches exactly', async () => {
    // The record's Singh agrees on the initial, so only the compare back is at work.
    expect((await look(`Singh S, Roy D, Sinha K. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('Singh', 'Sunil'), P('Gupta', 'Rajeev'), P('Kar', 'Sujita')])))).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('APA: the same with "Surname, I." pairs', async () => {
    expect((await look(`Singh, S., Roy, D., & Sinha, K. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Singh', 'Sunil'), P('Gupta', 'Rajeev'), P('Kar', 'Sujita')])))).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('a near name in the other order (Sinha matched exactly, Singh near): rejected', async () => {
    expect((await look(`Singh S, Roy D, Sinha K. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('Sinha', 'Kavita'), P('Gupta', 'Rajeev'), P('Kar', 'Sujita')])))).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('one record person confirming two cited persons through family and given name counts once: rejected', async () => {
    // Family "Smith", given "Jones" (a given field holding a surname): it confirms the cited
    // Smith by its family and the cited Jones by its given name; one person, one cited person.
    expect((await look(`Smith J, Jones K, Brown L. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('Smith', 'Jones'), P('Lee', 'Ann')])))).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  // controls
  it('control: Singh and Sinha both in the record: accepted', async () => {
    expect((await look(`Singh S, Roy D, Sinha K. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('Singh', 'Sunil'), P('Roy', 'Dev'), P('Sinha', 'Kavita')])))).toMatchObject({ accepted: true, author: 'matched' });
  });
  it('control: a misspelt co-author near a record person no one else matches still counts: accepted', async () => {
    expect((await look(`Smith J, Jonse K, Brown L. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('Smith', 'John'), P('Jones', 'Kate')])))).toMatchObject({ accepted: true, author: 'matched' });
  });
  it('control: "Smith J, Jones K, Brown L" against Smith and Lee (the evidence\'s equivalent record): rejected', async () => {
    expect((await look(`Smith J, Jones K, Brown L. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('Smith', 'John'), P('Lee', 'Ann'), P('Kar', 'Sujita')])))).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('control: two record persons in another script count for two cited persons: accepted', async () => {
    expect((await look(`Smith, J., Wang, X., & Li, H. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('王', '晓明'), P('李', '华')])))).toMatchObject({ accepted: true });
  });
});

// ---------------------------------------------------------------------------------------------
describe('d-84296a (owner: reject any conflict, flag a likely typo): a cited first initial that is no given initial of the record person rejects', () => {
  it('APA "Smith, J. A." against Karen Smith: rejected, reason "Initial mismatch", flagged with the initial, the given name and the DOI', async () => {
    const l = await look(`Smith, J. A. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, KAREN);
    expect(l).toMatchObject({ accepted: false, author: 'mismatched' });
    expect(l.reason).toMatch(/^Initial mismatch: /);
    expect(l.flags).toEqual([expect.objectContaining({ code: 'author_initial_conflict', doi: DOI, author: { surname: 'Smith', citedInitial: 'J', recordGiven: 'Karen' } })]);
    expect(l.flags[0].detail).toMatch(/Smith.*J.*Karen/);
  });
  it('Vancouver "Smith JA" against Karen Smith: rejected and flagged', async () => {
    const l = await look(`Smith JA. ${T}. J Sleep Res. 2019;12:1-9.`, KAREN);
    expect(l).toMatchObject({ accepted: false, author: 'mismatched' });
    expect(codes(l)).toEqual(['author_initial_conflict']);
  });
  it('Vancouver in capitals "SMITH JA" against Karen Smith: rejected', async () => {
    expect(await look(`SMITH JA. ${T}. J Sleep Res. 2019;12:1-9.`, KAREN)).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('Vancouver in capitals with particles "VAN DER BERG KH" against Jan H. van der Berg: rejected', async () => {
    expect(await look(`VAN DER BERG KH, SMITH K. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('van der Berg', 'Jan H.')]))).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('given-first initials "J. A. Smith" against Karen Smith: rejected', async () => {
    expect(await look(`J. A. Smith, "${T}," J. Sleep Res., vol. 12, pp. 1-9, 2019.`, KAREN)).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('the second author of a given-first list ("J. Lee, K. Smith") against Lee John and Smith Mary: rejected', async () => {
    expect(await look(`J. Lee, K. Smith, "${T}," J. Sleep Res., vol. 12, pp. 1-9, 2019.`, rec(T, [P('Lee', 'John'), P('Smith', 'Mary')]))).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('real: "Tsvetkov T, Coy S, Petrova B" against Peter Tsvetkov (10.1126/science.abf0529; co-authors agree): rejected (owner: strict)', async () => {
    const r = rec('Copper induces cell death by targeting lipoylated TCA cycle proteins', [P('Tsvetkov', 'Peter'), P('Coy', 'Shannon'), P('Petrova', 'Boryana')], 2022, { DOI: '10.1126/science.abf0529' });
    const l = await look('Tsvetkov T, Coy S, Petrova B, et al. Copper induces cell death by targeting lipoylated TCA cycle proteins. Science. 2022;375:1254-61.', r);
    expect(l).toMatchObject({ accepted: false, author: 'mismatched' });
    expect(l.flags).toEqual([expect.objectContaining({ code: 'author_initial_conflict', doi: '10.1126/science.abf0529', author: { surname: 'Tsvetkov', citedInitial: 'T', recordGiven: 'Peter' } })]);
  });
  it('real: "Kato, T., Ogawa, T." against Keiichi Kato (10.1007/s002080050345): rejected', async () => {
    const r = rec('Analyticity and smoothing effect for the Korteweg de Vries equation with a single point singularity', [P('Kato', 'Keiichi'), P('Ogawa', 'Takayoshi')], 2000, { DOI: '10.1007/s002080050345' });
    expect(await look('Kato, T., Ogawa, T.: Analyticity and smoothing effect for the Korteweg de Vries equation with a single point singularity. Math. Ann. 316, 577-608 (2000)', r)).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('real: "Yang, S. H., Li, J. & Yu, X. H." against Jun Yang, Shihua Li, Xinghuo Yu (10.1109/TIE.2012.2183841): rejected', async () => {
    const r = rec('Sliding-mode control for systems with mismatched uncertainties via a disturbance observer', [P('Yang', 'Jun'), P('Li', 'Shihua'), P('Yu', 'Xinghuo')], 2013, { DOI: '10.1109/TIE.2012.2183841' });
    expect(await look('Yang, S. H., Li, J. & Yu, X. H. Sliding-mode control for systems with mismatched uncertainties via a disturbance observer. IEEE Trans. Ind. Electron. 60, 160-169 (2013).', r)).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('real: "Reichenbach, H. (1929)" against translator Maria Reichenbach and Robert S. Cohen (10.1007/978-94-009-9761-5_24): rejected', async () => {
    const r = rec('New ways of physical knowledge', [P('Reichenbach', 'Maria'), P('Cohen', 'Robert S.')], 1978, { DOI: '10.1007/978-94-009-9761-5_24' });
    expect(await look('Reichenbach, H. (1978). New ways of physical knowledge. In Selected writings. Reidel.', r)).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('real: "Nyíri KJC (2002)" against Nyiri, J. C. (10.1023/A:1014438529050): rejected (K is no given initial of J. C.)', async () => {
    const r = rec('Post-literacy as a source of twentieth-century philosophy', [P('Nyiri', 'J. C.')], 2002, { DOI: '10.1023/A:1014438529050' });
    expect(await look('Nyíri KJC (2002) Post-literacy as a source of twentieth-century philosophy. Synthese 130:185-199', r)).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('a conflict on one occurrence of a surname, the other occurrence agreeing with the only record person ("Entwistle, N. J., & Entwistle, A."): rejected', async () => {
    expect(await look(`Entwistle, N. J., & Entwistle, A. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Entwistle', 'Abigail')]))).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('an accented initial is folded: "Novak, P." against Šárka Novák: rejected', async () => {
    expect(await look(`Novak, P. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Novák', 'Šárka')]))).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('a hyphenated given name: "Dupont, M." against Jean-Paul Dupont: rejected', async () => {
    expect(await look(`Dupont, M. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Dupont', 'Jean-Paul')]))).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('a given name in Cyrillic: "Ivanov, P." against Иванов Иван: rejected', async () => {
    expect(await look(`Ivanov, P. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Иванов', 'Иван')]))).toMatchObject({ accepted: false, author: 'mismatched' });
  });
  it('a year that also fails: rejected for the year, and NOT flagged (the initial is not the only failing check)', async () => {
    const l = await look(`Smith, J. A. (2010). ${T}. Journal of Sleep Research, 12, 1-9.`, KAREN);
    expect(l.accepted).toBe(false);
    expect(l.reason).toMatch(/^Year mismatch/);
    expect(l.flags).toEqual([]);
  });
  it('a title that also fails: rejected, NOT flagged', async () => {
    const l = await look('Smith, J. A. (2019). Cortisol rhythms in shift workers and their families. Journal of Sleep Research, 12, 1-9.', KAREN);
    expect(l.accepted).toBe(false);
    expect(l.flags).toEqual([]);
  });
  // controls
  it('control: "Sinclair J" against I.J. Sinclair (10.1016/S0034-5288(18)31891-5): J is his second given initial: accepted', async () => {
    const r = rec('Ovine parasites in the north of England', [P('Sinclair', 'I.J.'), P('Tarry', 'D.W.')], 1984, { DOI: '10.1016/S0034-5288(18)31891-5' });
    expect(await look('Sinclair J, Tarry DW (1984) Ovine parasites in the north of England. Res Vet Sci 36:1-9', r)).toMatchObject({ accepted: true, author: 'matched', flags: [] });
  });
  it('control: "Dupont, P." against Jean-Paul Dupont (each part of a hyphenated name is a given name): accepted', async () => {
    expect(await look(`Dupont, P. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Dupont', 'Jean-Paul')]))).toMatchObject({ accepted: true, author: 'matched' });
  });
  it('control: "Sartre, J.-P." against Jean-Paul Sartre: accepted', async () => {
    expect(await look(`Sartre, J.-P. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Sartre', 'Jean-Paul')]))).toMatchObject({ accepted: true, author: 'matched' });
  });
  it('control: "Novak, S." against Šárka Novák (accent folded): accepted', async () => {
    expect(await look(`Novak, S. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Novák', 'Šárka')]))).toMatchObject({ accepted: true, author: 'matched' });
  });
  it('control: "Ivanov, I." against Иванов Иван: accepted', async () => {
    expect(await look(`Ivanov, I. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Иванов', 'Иван')]))).toMatchObject({ accepted: true, author: 'matched' });
  });
  it('control: a record person with no given name is not comparable by initial: accepted', async () => {
    expect(await look(`Smith, J. A. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith')]))).toMatchObject({ accepted: true, author: 'matched', flags: [] });
  });
  it('control: two Smiths in the record, one of them J.: accepted', async () => {
    expect(await look(`Smith, J. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'Karen'), P('Smith', 'John')]))).toMatchObject({ accepted: true, author: 'matched' });
  });
  it('control: the matching initial on every shape (APA, Vancouver, given-first): accepted', async () => {
    const r = rec(T, [P('Smith', 'John A.')]);
    expect(await look(`Smith, J. A. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, r)).toMatchObject({ accepted: true, author: 'matched' });
    expect(await look(`Smith JA. ${T}. J Sleep Res. 2019;12:1-9.`, r)).toMatchObject({ accepted: true, author: 'matched' });
    expect(await look(`J. A. Smith, "${T}," J. Sleep Res., vol. 12, pp. 1-9, 2019.`, r)).toMatchObject({ accepted: true, author: 'matched' });
  });
  it('control: "John Smith" against Karen Smith stays rejected by the ambiguous-order veto (round 17)', async () => {
    expect(await look(`John Smith (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, KAREN)).toMatchObject({ accepted: false, author: 'mismatched' });
  });
});

// ---------------------------------------------------------------------------------------------
describe('d-8b663f (owner: flag as an issue): a comma-only list of single capitalised words is not judged and is flagged', () => {
  it('"Smith, John, Jones, Kate (2019)" against Smith Zoe and Brown Liam: author not_comparable, flagged ambiguous_author_list', async () => {
    const l = await look(`Smith, John, Jones, Kate (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'Zoe'), P('Brown', 'Liam')]));
    expect(l.author).toBe('not_comparable');
    expect(codes(l)).toEqual(['ambiguous_author_list']);
  });
  it('"Smith, Jones, Brown, Lee (2019)" against Jones Kate and Lee Ann: author not_comparable, flagged', async () => {
    const l = await look(`Smith, Jones, Brown, Lee (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Jones', 'Kate'), P('Lee', 'Ann')]));
    expect(l.author).toBe('not_comparable');
    expect(codes(l)).toEqual(['ambiguous_author_list']);
  });
  it('"Smith, Jones, Brown, & Lee (2019)": flagged', async () => {
    const l = await look(`Smith, Jones, Brown, & Lee (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'Ann')]));
    expect(l.author).toBe('not_comparable');
    expect(codes(l)).toEqual(['ambiguous_author_list']);
  });
  it('"Smith, John, Jones. 2019." (three pieces, period before the year): flagged', async () => {
    const l = await look(`Smith, John, Jones. 2019. ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'John')]));
    expect(l.author).toBe('not_comparable');
    expect(codes(l)).toEqual(['ambiguous_author_list']);
  });
  it('flagged even when no candidate is found (the flag is about the reference)', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [] } } });
    const o = await lib.findDOIFromReferenceDetailed(`Smith, John, Jones, Kate (2019). ${T}. Journal of Sleep Research, 12, 1-9.`);
    expect((o.flags ?? []).map((f: any) => f.code)).toEqual(['ambiguous_author_list']);
  });
  // controls
  it('control: APA "Smith, J., Jones, K. (2019)": matched, no flag', async () => {
    expect(await look(`Smith, J., Jones, K. (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'John'), P('Jones', 'Kate')]))).toMatchObject({ accepted: true, author: 'matched', flags: [] });
  });
  it('control: Vancouver "Smith J, Jones K, Brown L.": matched, no flag', async () => {
    expect(await look(`Smith J, Jones K, Brown L. ${T}. J Sleep Res. 2019;12:1-9.`, rec(T, [P('Smith', 'John'), P('Jones', 'Kate')]))).toMatchObject({ accepted: true, author: 'matched', flags: [] });
  });
  it('control: MLA "Smith, John, and Kate Jones. 2019.": matched, no flag', async () => {
    expect(await look(`Smith, John, and Kate Jones. 2019. ${T}. Journal of Sleep Research 12: 1-9.`, rec(T, [P('Smith', 'John'), P('Jones', 'Kate')]))).toMatchObject({ accepted: true, author: 'matched', flags: [] });
  });
  it('control: real MLA "Beadle, Ron, and Geoffrey Moore. 2008." (10.5840/pom2008711): matched, no flag', async () => {
    const r = rec('MacIntyre, neo-Aristotelianism and organization theory', [P('Beadle', 'Ron'), P('Moore', 'Geoff')], 2008, { DOI: '10.5840/pom2008711' });
    expect(await look('Beadle, Ron, and Geoffrey Moore. 2008. MacIntyre, neo-Aristotelianism and organization theory. Philosophy of Management 7: 1-12.', r)).toMatchObject({ accepted: true, author: 'matched', flags: [] });
  });
  it('control: "Smith, John (2019)" (one author, two pieces): matched, no flag', async () => {
    expect(await look(`Smith, John (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'John')]))).toMatchObject({ accepted: true, author: 'matched', flags: [] });
  });
  it('control: given-first "John Smith, Kate Jones (2019)": matched, no flag', async () => {
    expect(await look(`John Smith, Kate Jones (2019). ${T}. Journal of Sleep Research, 12, 1-9.`, rec(T, [P('Smith', 'John'), P('Jones', 'Kate')]))).toMatchObject({ accepted: true, author: 'matched', flags: [] });
  });
});

// ---------------------------------------------------------------------------------------------
describe('d-86f43a (owner: dedup follows the matcher): one word of a two-word surname with agreeing given names is the same author', () => {
  const CFG = { threshold: 0.85, authorWeighting: 0.4, titleWeighting: 0.4 };
  const ref = (id: string, authors: string[]) => ({ id, raw_text: '', normalized_authors: authors, normalized_title: T, normalized_year: '2003' });
  const merged = (a: string, b: string) => lib.calculateSimilarity(ref('a', [a]), ref('b', [b]), CFG) >= CFG.threshold;
  it.each([
    ['García D.', 'García Dauder, D.', 'real: 10.1177/09593543261450901 e_1_3_5_29_1 -> 10.5565/rev/athenea.89'],
    ['Vedor J. E.', 'Ereiras Vedor, J. E.', 'real: 10.1177/09593543261445014 e_1_3_5_107_1 -> 10.1016/j.biosystems.2025.105586'],
    ['Ruiz, M.', 'Hernandez Ruiz, M.', 'the second surname'],
    ['Hernández, M.', 'Hernández Ruiz, M.', 'the first surname'],
    ['Mehr MR', 'Rastegari Mehr, M. R.', 'real: 10138_CR61 -> 10.1007/s40201-020-00585-7'],
    ['Ruiz, María', 'Hernández Ruiz, María', 'full given names'],
  ])('%j and %j merge (%s)', (a, b) => {
    expect(lib.compareAuthors([a], [b])).toBe(1);
    expect(merged(a, b)).toBe(true);
  });
  // controls
  it.each([
    ['Ruiz, M.', 'Hernandez Ruiz, K.', 'conflicting initials'],
    ['Ruiz, M.', 'Hernandez Ruiz', 'one side without a given name'],
    ['De, M.', 'de la Cruz, M.', 'a particle is not a surname word'],
    ['Maria Garcia', 'Mario Garcia', 'labelled owner:given-first-one-letter'],
    ['Wang Li', 'Wang Lin', 'labelled owner:given-first-one-letter'],
    ['John Smith', 'Jon Smith', 'labelled owner:given-first-one-letter'],
    ['Anna Mueller', 'Anne Mueller', 'labelled owner:given-first-one-letter'],
  ])('control: %j and %j stay apart (%s)', (a, b) => {
    expect(merged(a, b)).toBe(false);
  });
});
