/**
 * d-d92542 (0.12.0): a WITHDRAWN CORRECTION deposited as a retraction of the corrected article does
 * not make the article retracted; and a withdrawn expression of concern is said to be withdrawn.
 * Real records: Crossref, read 2026-12-22, trimmed to the fields read. On the 100 works named by
 * the 164 such notices found, the live check now clears 46 plain articles (22 of the 23 PubMed holds
 * are not retracted in PubMed; the other carries only that same notice) and keeps the rest flagged.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const crossrefGetMock = jest.fn<any>();
const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  return { default: { get: axiosGetMock, head: jest.fn(), isAxiosError }, isAxiosError };
});
jest.unstable_mockModule('../../src/http/crossref.js', () => ({ crossrefGet: crossrefGetMock }));
const { checkRetraction } = await import('../../src/retraction/retractionChecker.js');
const { checkReferenceForEOCDetailed } = await import('../../src/expressionOfConcern/expressionOfConcernService.js');
const { isWithdrawnCorrectionTitle, isNoticeTitle } = await import('../../src/util/notices.js');

const by = (DOI: string, type: string, source: string, day: number[]) => ({ DOI, type, source, label: type, updated: { 'date-parts': [day] } });
const work = (DOI: string, title: string, issued: number[], updatedBy: any[] = []) => ({ DOI, title: [title], issued: { 'date-parts': [issued] }, ...(updatedBy.length ? { 'updated-by': updatedBy } : {}) });
const RECORDS = [
  work('10.1016/j.toxrep.2021.04.002', 'Apoptotic endocrinal toxic effects of perchlorate in human placental cells', [2021], [
    by('10.1016/j.toxrep.2026.102211', 'erratum', 'publisher', [2026, 2, 3]),
    by('10.1016/j.toxrep.2026.102228', 'erratum', 'publisher', [2026, 2, 26]),
    by('10.1016/j.toxrep.2026.102211', 'withdrawal', 'publisher', [2026, 2, 3]),
    by('10.1016/j.toxrep.2026.102211', 'retraction', 'publisher', [2026, 6, 1]),
  ]),
  work('10.1016/j.toxrep.2026.102211', 'WITHDRAWN: Corrigendum to “Apoptotic endocrinal toxic effects of perchlorate in human placental cells” [Toxicol. Rep. 8 (2021) 863–870]', [2026]),
  work('10.1016/j.jtbi.2012.01.003', 'Improved haplotype assembly using Xor genotypes', [2012, 4], [by('10.1016/j.jtbi.2012.02.001', 'retraction', 'retraction-watch', [2012, 2, 8])]),
  work('10.1016/j.jtbi.2012.02.001', 'RETRACTED: Corrigendum to “Improved haplotype assembly using Xor genotypes” [J. Theor. Biol. 298 (2012) 122–130]', [2012]),
  work('10.1016/j.amp.2015.05.007', 'Association psychose et épilepsie : quels liens ? À propos d’un cas', [2015, 7], [by('10.1016/j.amp.2015.10.015', 'retraction', 'publisher', [2015, 11, 12])]),
  work('10.1016/j.amp.2015.10.015', 'WITHDRAWN: Erratum à l’article : « Association psychose et épilepsie : quels liens ? À propos d’un cas » [Ann. Med. Psychol. 173 (6) (2015) 531–535', [2015]),
  work('10.1016/j.lfs.2007.11.006', 'RETRACTED: Resveratrol induces apoptosis involving mitochondrial pathways in mouse skin tumorigenesis', [2008, 2], [
    by('10.1016/j.lfs.2019.116691', 'retraction', 'retraction-watch', [2019, 8, 19]),
    by('10.1016/j.lfs.2019.116691', 'erratum', 'publisher', [2019, 9, 15]),
    by('10.1016/j.lfs.2016.05.038', 'retraction', 'publisher', [2016, 7, 15]),
  ]),
  work('10.1016/j.lfs.2016.05.038', 'RETRACTED: Erratum to “Resveratrol induces apoptosis involving mitochondrial pathways in mouse skin tumorigenesis” [Life Sciences (2008) 348–358]', [2016]),
  work('10.1016/j.lfs.2019.116691', 'Retraction notice to “Resveratrol induces apoptosis involving mitochondrial pathways in mouse skin tumorigenesis” [Life Sci. 82/7–8 (2008) 348–358]', [2019]),
  work('10.3389/fgene.2024.1360528', 'Corrigendum: Cytokinins: a genetic target for increasing yield potential in the CRISPR era', [2024], [by('10.3389/fgene.2026.1875921', 'retraction', 'publisher', [2026, 1, 1])]),
  work('10.3389/fgene.2026.1875921', 'Retraction: Corrigendum: Cytokinins: a genetic target for increasing yield potential in the CRISPR era', [2026]),
  // CONSTRUCTED: a retraction notice with an article's title, known by its update-to alone.
  { ...work('10.1016/j.constructed.2021.01.001', 'Statement from the editors', [2021], [by('10.1016/j.toxrep.2026.102211', 'retraction', 'publisher', [2026, 6, 1])]),
    'update-to': [{ DOI: '10.1016/j.lfs.2007.11.006', type: 'retraction' }] },
  work('10.1016/j.crohns.2014.01.010', 'Adalimumab versus infliximab for the treatment of moderate to severe ulcerative colitis in adult patients naïve to anti-TNF therapy: An indirect treatment comparison meta-analysis', [2014], [by('10.1093/ecco-jcc/jjab227', 'expression_of_concern', 'retraction-watch', [2022, 1, 24])]),
  work('10.1093/ecco-jcc/jjab227', 'Withdrawn: Expression of Concern', [2022]),
];
let down: string[] = [];
beforeEach(() => {
  down = [];
  crossrefGetMock.mockReset();
  axiosGetMock.mockReset();
  // PubMed (asked since 0.13.0 about these works) holds none of them; Europe PMC neither.
  axiosGetMock.mockImplementation(async (url: string) => ({
    status: 200,
    data: url.includes('eutils') ? { esearchresult: { idlist: [] } } : { hitCount: 0, resultList: { result: [] } },
  }));
  crossrefGetMock.mockImplementation(async (url: string) => {
    const doi = decodeURIComponent(url.split('/works/')[1].split('?')[0]);
    const record = RECORDS.find((r) => r.DOI === doi);
    if (down.includes(doi)) throw Object.assign(new Error('503'), { isAxiosError: true, response: { status: 503 } });
    if (!record) throw Object.assign(new Error('404'), { isAxiosError: true, response: { status: 404, data: 'Resource not found.' } });
    return { status: 200, data: { message: JSON.parse(JSON.stringify(record)) } };
  });
});
const check = (doi: string) => checkRetraction(doi, { checkReplacement: false });

describe('a withdrawn correction is no retraction of the article', () => {
  it('publisher entries only (10.1016/j.toxrep.2021.04.002)', async () => {
    const r = await check('10.1016/j.toxrep.2021.04.002');
    expect(r).toMatchObject({ isRetracted: false, checked: true, verdict: 'clean' });
    expect(r.withdrawnCorrections).toEqual([{
      noticeDOI: '10.1016/j.toxrep.2026.102211', title: RECORDS[1].title[0], depositedAs: 'retraction', sources: ['publisher'],
    }]);
  });
  it('a Retraction Watch entry naming the same notice repeats it (10.1016/j.jtbi.2012.01.003)', async () => {
    const r = await check('10.1016/j.jtbi.2012.01.003');
    expect(r.verdict).toBe('clean');
    expect(r.withdrawnCorrections?.[0].sources).toEqual(['retraction-watch']);
  });
  it('a French erratum (10.1016/j.amp.2015.05.007)', async () => {
    expect((await check('10.1016/j.amp.2015.05.007')).verdict).toBe('clean');
  });
  it('a later retraction notice still counts, with its own date and link (10.1016/j.lfs.2007.11.006)', async () => {
    const r = await check('10.1016/j.lfs.2007.11.006');
    expect(r).toMatchObject({ verdict: 'flagged', retractionDate: '2019-08-19', retractionNoticeUrl: 'https://doi.org/10.1016/j.lfs.2019.116691' });
    expect(r.withdrawnCorrections).toHaveLength(1);
  });
  it('control: a retracted correction is itself flagged (10.3389/fgene.2024.1360528)', async () => {
    const r = await check('10.3389/fgene.2024.1360528');
    expect(r.verdict).toBe('flagged');
    expect(r.withdrawnCorrections).toBeUndefined();
  });
  it('CONSTRUCTED: a notice known by its update-to alone keeps its own deposited status', async () => {
    expect((await check('10.1016/j.constructed.2021.01.001')).verdict).toBe('flagged');
  });
  it('a notice that cannot be read leaves the deposit as it stands, and says so', async () => {
    down = ['10.1016/j.toxrep.2026.102211'];
    const r = await check('10.1016/j.toxrep.2021.04.002');
    expect(r.verdict).toBe('flagged');
    expect(r.noticesNotRead?.join()).toContain('10.1016/j.toxrep.2026.102211');
  });
});

describe('a withdrawn expression of concern', () => {
  const concern = async () => (await checkReferenceForEOCDetailed({ id: 'r', raw_text: 'x', doi: '10.1016/j.crohns.2014.01.010' } as any)).issues[0];
  it('is reported as withdrawn (10.1093/ecco-jcc/jjab227)', async () => {
    const i = await concern();
    expect(i.metadata?.withdrawn).toBe(true);
    expect(i.description).toContain('has withdrawn it');
  });
  it('a notice that cannot be read leaves the concern as it stands, and says so', async () => {
    down = ['10.1093/ecco-jcc/jjab227'];
    const i = await concern();
    expect(i.metadata?.withdrawn).toBeUndefined();
    expect(i.metadata?.details).toContain('not read');
  });
});

describe('isWithdrawnCorrectionTitle', () => {
  it.each([
    ['WITHDRAWN:\u00a0Corrigendum to “Complement activation sustains neuroinflammation and', true], // 10.1016/j.bbi.2026.106787
    ['“WITHDRAWN: Erratum to “Internal calibration as an emerging approach for endogen', true], // 10.1016/j.talanta.2022.123288
    ['TEMPORARY REMOVAL: Corrigendum to ‘Implications of Vitamin D Research in Chicken', true], // 10.1016/j.cdnut.2024.102125
    ['Retracted: Corrigendum', true], // 10.1111/joa.12146
    ['WITHDRAWN: Correction of Trapdoor Deformity on the Nose Using Carbon Dioxide Laser', false], // 10.1016/j.adengl.2021.11.008, an article
    ['Retraction: Corrigendum: Cytokinins: a genetic target for increasing yield potential', false], // the notice retracting it
    ['WITHDRAWN: Retraction notice to “A study”', false], // constructed
    ['Corrigendum to “A study”', false],
    ['RETRACTED: Resveratrol induces apoptosis involving mitochondrial pathways', false],
  ])('%s -> %s', (title, want) => {
    expect(isWithdrawnCorrectionTitle(title)).toBe(want);
  });
  it('French errata are notices (10.1016/j.pratan.2011.06.004, 10.1016/j.evopsy.2019.03.007)', () => {
    expect(isNoticeTitle('Erratum à l’article « Dantrolène/émulsion lipidique, au cas où, dans le bloc opératoire… »')).toBe(true);
    expect(isNoticeTitle('Erratum au volume 1-2019 – Soi/non soi')).toBe(true);
  });
});
