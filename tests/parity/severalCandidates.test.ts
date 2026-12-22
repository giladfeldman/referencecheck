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

  // Real reference and Crossref's own order and scores (read 2026-12-22): the article ranks under
  // a letter and an image challenge that repeat its title and list no authors.
  const HEV = 'Long-Term Efficacy of a Hepatitis E Vaccine';
  const N = 'New England Journal of Medicine';
  const LETTER = rec('10.1056/nejmc1504302', HEV, N, '372', '23', '2265-2266', [2015, 6, 4], [], { score: 56.998802, author: undefined });
  const IMAGE = rec('10.1056/nejmx150008', HEV, N, '372', '15', '1478-1478', [2015, 4, 9], [], { score: 56.91775, author: undefined });
  const TRIAL = rec('10.1056/nejmoa1406011', HEV, N, '372', '10', '914-922', [2015, 3, 5], [['Jun', 'Zhang'], ['Xue-Feng', 'Zhang'], ['Shou-Jie', 'Huang']], { score: 44.949512 });
  it('an article under the score threshold is taken when it is at the cited volume and page', async () => {
    const r = await find('Zhang, J. et al. Long-term efficacy of a hepatitis E vaccine. N. Engl. J. Med. 372, 914–922 (2015).', [LETTER, IMAGE, TRIAL]);
    expect(r.result?.doi).toBe(TRIAL.DOI);
    expect(others(r)).toEqual([]);
    expect(r.belowScoreThreshold).toBe(0);
  });
  it('one under the threshold and not at the cited place, or failing a check, is still dropped', async () => {
    const away = await find('Zhang, J. et al. Long-term efficacy of a hepatitis E vaccine. N. Engl. J. Med. (2015).', [TRIAL]);
    expect([away.result, away.belowScoreThreshold]).toEqual([null, 1]);
    const other = await find('Miller, K. et al. Long-term efficacy of a hepatitis E vaccine. N. Engl. J. Med. 372, 914–922 (2015).', [TRIAL]);
    // At the cited place it is checked like any other, and the refusal shows.
    expect([other.result, other.belowScoreThreshold]).toEqual([null, 0]);
    expect(other.rejected).toEqual([expect.objectContaining({ doi: TRIAL.DOI, reason: expect.stringContaining('Author mismatch') })]);
  });

  // Real reference and record (trimmed): the structure's data bank entry repeats the article's title and authors.
  const DDB1 = 'Structure of the DDB1-CRBN E3 ubiquitin ligase in complex with thalidomide';
  const PDB = rec('10.2210/pdb4ci1/pdb', DDB1, 'Worldwide Protein Data Bank', undefined, undefined, undefined, [2014, 7, 16], [['E.S.', 'Fischer']], { type: 'dataset' });
  it('a data bank entry about the article is not the article', async () => {
    const r = await find('Fischer, E. S. et al. Structure of the DDB1–CRBN E3 ubiquitin ligase in complex with thalidomide. Nature 512, 49–53 (2014).', [PDB]);
    expect(r.result).toBeNull();
    expect(r.rejected).toEqual([{ doi: PDB.DOI, stage: 'search', reason: expect.stringContaining('dataset') }]);
  });
  // Real records (read 2026-12-22): the working paper ranks first for the article's reference.
  it('a working paper is not the journal article cited, and is found when it is cited itself', async () => {
    const NBER = rec('10.3386/w4509', 'Minimum Wages and Employment: A Case Study of the Fast Food Industry in New Jersey and Pennsylvania', '', undefined, undefined, undefined, [1993, 10], [['David', 'Card'], ['Alan', 'Krueger']], { type: 'report' });
    const article = await find('Card, D., & Krueger, A. B. (1994). Minimum wages and employment: A case study of the fast-food industry in New Jersey and Pennsylvania. American Economic Review, 84(4), 772–793.', [NBER]);
    expect(article.result).toBeNull();
    const own = await find('Card, D., & Krueger, A. B. (1993). Minimum wages and employment: A case study of the fast-food industry in New Jersey and Pennsylvania (Working Paper No. 4509). National Bureau of Economic Research.', [NBER]);
    expect(own.result?.doi).toBe(NBER.DOI);
    for (const tail of ['NBER Working Paper No. 4509, 1993.', 'NBER Working Paper 4509, 1993.', 'NBER Working Paper No. 4509, pp. 1-42.']) {
      const r = await find(`Card, D., & Krueger, A. B. Minimum wages and employment: A case study of the fast-food industry in New Jersey and Pennsylvania. ${tail}`, [{ ...NBER }]);
      expect([tail, r.result?.doi]).toEqual([tail, NBER.DOI]);
    }
  });
  it('a report cited by its own series and number is found; a review is not taken for an article in "... Reports"', async () => {
    // Real record (read 2026-12-22, trimmed) and the publisher's own suggested citation; the type is
    // CONSTRUCTED (Crossref has report-component, which the rule does not read).
    const USGS = rec('10.3133/cir1376', 'Streamflow depletion by wells--Understanding and managing the effects of groundwater pumping on streamflow', 'Circular', undefined, undefined, undefined, [2012], [['Paul M.', 'Barlow'], ['Stanley A.', 'Leake']], { type: 'report', publisher: 'US Geological Survey' });
    const cite = 'Barlow, P.M., and Leake, S.A., 2012, Streamflow depletion by wells—Understanding and managing the effects of groundwater pumping on streamflow: U.S. Geological Survey';
    for (const tail of ['Circular 1376, 84 p.', 'Bulletin 1376, 84 p.']) expect([tail, (await find(`${cite} ${tail}`, [USGS])).result?.doi]).toEqual([tail, USGS.DOI]);
    // CONSTRUCTED: the review record; page 2095 looks like a year.
    const REVIEW = rec('10.1234/review', 'Sleep and memory consolidation in older adults', '', undefined, undefined, undefined, [2012], [['Rafael', 'Lozano']], { type: 'peer-review' });
    for (const at of ['Scientific Reports. 2012;8:1234.', 'Lancet. 2012;380:2095-128.']) {
      const r = await find(`Lozano R. Sleep and memory consolidation in older adults. ${at}`, [REVIEW]);
      expect([at, r.result, r.rejected[0]?.reason.slice(0, 11)]).toEqual([at, null, 'Record type']);
    }
  });

  // Real references and records, in Crossref's order: the notice first.
  it.each([
    ['Pati, J. C. & Salam, A. Lepton number as the fourth color. Phys. Rev. D 10, 275–289 (1974) (Erratum: Phys. Rev. D 11, 703–703 (1975)).',
      rec('10.1103/physrevd.11.703.2', 'Erratum: Lepton number as the fourth "color"', 'Physical Review D', '11', '3', '703-703', [1975, 2, 1], [['Jogesh C.', 'Pati'], ['Abdus', 'Salam']]),
      rec('10.1103/physrevd.10.275', 'Lepton number as the fourth "color"', 'Physical Review D', '10', '1', '275-289', [1974, 7, 1], [['Jogesh C.', 'Pati'], ['Abdus', 'Salam']])],
    ['Crivellin, A., Müller, D. & Schnell, L. Combined constraints on first generation leptoquarks. Phys. Rev. D 103, 115023 (2021) (Addendum: Phys. Rev. D 104, 055020 (2021)).',
      rec('10.1103/physrevd.104.055020', 'Addendum to “Combined constraints on first generation leptoquarks”', 'Physical Review D', '104', '5', undefined, [2021, 9, 15], [['Andreas', 'Crivellin'], ['Dario', 'Müller'], ['Luc', 'Schnell']], { 'article-number': '055020' }),
      rec('10.1103/physrevd.103.115023', 'Combined constraints on first generation leptoquarks', 'Physical Review D', '103', '11', undefined, [2021, 6, 16], [['Andreas', 'Crivellin'], ['Dario', 'Müller'], ['Luc', 'Schnell']], { 'article-number': '115023' })],
  ])('an erratum noted after the work in round brackets is not the work: %s', async (text, notice, work) => {
    const r = await find(text as string, [notice, work]);
    expect(r.result?.doi).toBe((work as any).DOI);
    // The same note as INSPIRE, JHEP and Elsevier write it (CONSTRUCTED from the real one).
    const t = text as string;
    for (const form of [t.replace(/ \((Erratum|Addendum): (.*)\)\.$/u, ' [$1: $2].'), t.replace(/ \((Erratum|Addendum): Phys\. Rev\. D (.*)\)\.$/u, ' [$1 ibid. $2] [INSPIRE].'), t.replace(/ \((Erratum|Addendum): (.*)\)\.$/u, ', $1: $2.')]) {
      expect(form).not.toBe(t);
      expect([form, (await find(form, [notice, work])).result?.doi]).toEqual([form, (work as any).DOI]);
    }
    expect((await find(text as string, [notice])).result).toBeNull();
  });
  it('CONSTRUCTED: a reference to the erratum itself still finds it', async () => {
    const e = rec('10.1103/physrevd.11.703.2', 'Erratum: Lepton number as the fourth "color"', 'Physical Review D', '11', '3', '703-703', [1975, 2, 1], [['Jogesh C.', 'Pati'], ['Abdus', 'Salam']]);
    expect((await find('Pati, J. C. & Salam, A. Erratum: Lepton number as the fourth color. Phys. Rev. D 11, 703–703 (1975).', [e])).result?.doi).toBe(e.DOI);
  });
  it('CONSTRUCTED: a reference to the entry itself still finds it', async () => {
    const r = await find('Fischer, E. S. (2014). Structure of the DDB1-CRBN E3 ubiquitin ligase in complex with thalidomide [Data set]. Worldwide Protein Data Bank.', [PDB]);
    expect(r.result?.doi).toBe(PDB.DOI);
  });

  // Real reference and record (trimmed), a misspelt author in it.
  it('with no author to compare, another form of a title word is no other title', async () => {
    const SKILLS = rec('10.1787/218525261154', '21st Century Skills and Competences for New Millennium Learners in OECD Countries', 'OECD Education Working Papers', undefined, undefined, undefined, [2009, 12, 8], [], { type: 'report', author: undefined, publisher: 'Organisation for Economic Co-Operation and Development (OECD)' });
    const r = await find('Anaiadou, K., & Claro, M. (2009). 21st century skills and competencies for new millennium learners in OECD countries (OECD education working papers, no. 41). OECD publishing. Downloaded on Jan 9, 2017.', [SKILLS]);
    expect(r.result?.doi).toBe(SKILLS.DOI);
  });
  // Real reference and records (trimmed): studies of one programme share most of their titles.
  it('with no author to compare, a record with other title words is another study', async () => {
    const text = 'GBD 2016 Neurology Collaborators (2019) Global, regional, and national burden of neurological disorders, 1990–2016: a systematic analysis for the Global Burden of Disease Study 2016. Lancet Neurol 18:459–480.';
    const suicide = rec('10.1136/bmj.l94', 'Global, regional, and national burden of suicide mortality 1990 to 2016: systematic analysis for the Global Burden of Disease Study 2016', 'BMJ', undefined, undefined, 'l94', [2019, 2, 6], [['Mohsen', 'Naghavi']], { score: 84.71215 });
    const own = rec('10.1016/s1474-4422(18)30499-x', 'Global, regional, and national burden of neurological disorders, 1990–2016: a systematic analysis for the Global Burden of Disease Study 2016', 'The Lancet Neurology', '18', '5', '459-480', [2019, 5], [['Valery L', 'Feigin']]);
    expect((await find(text, [suicide])).result).toBeNull();
    expect((await find(text, [suicide, own])).result?.doi).toBe(own.DOI);
  });

  it('CONSTRUCTED: a year is no volume and page run together', async () => {
    // Volume 19, page 48 in "(1948)": the erratum-like second record is not "at the cited place".
    const year = rec('10.1234/year', SHANNON, 'Another Journal', '19', undefined, '48-50', [1948], [['C. E.', 'Shannon']]);
    const r = await find('Shannon, C. E. (1948). A mathematical theory of communication.', [I, year]);
    expect(r.result?.doi).toBe(I.DOI);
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
