/**
 * Batch 6 (v0.11.0): the retraction debt items, one describe per item, each test watched failing
 * on v0.10.0 first unless it says it is a control (a case that must keep its answer).
 *
 * "Real" bodies are live Crossref / Crossref Labs answers read on 2026-12-19, trimmed to the
 * fields the checker reads (titles cut where they are long, said so). "Constructed" bodies are
 * shapes with no real example found; each test says which it is.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { crossrefFixture as fixture } from '../fixtures/crossrefFixture.js';

const crossrefGetMock = jest.fn<any>();
const axiosGetMock = jest.fn<any>();
const httpError = (status?: number, code?: string) => {
  const e: any = new Error('request failed');
  e.isAxiosError = true;
  // A 404 is Crossref's own miss, its live body (d-7f4447: any other 404 is no answer).
  if (status !== undefined) e.response = { status, ...(status === 404 ? { data: 'Resource not found.' } : {}) };
  if (code) e.code = code;
  return e;
};
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  return { default: { get: (url: any, ...rest: any[]) =>
      // PubMed is not under test here: it holds none of the DOIs (an answer, not a failure).
      String(url).includes('eutils.ncbi.nlm.nih.gov')
        ? Promise.resolve({ status: 200, data: { esearchresult: { count: '0', idlist: [] } } })
        : axiosGetMock(url, ...rest), head: jest.fn(), isAxiosError }, isAxiosError };
});
jest.unstable_mockModule('../../src/http/crossref.js', () => ({ crossrefGet: crossrefGetMock }));
const mod: any = await import('../../src/retraction/retractionChecker.js');

const LABS = 'https://api.labs.crossref.org/works/';
const WORKS = 'https://api.crossref.org/works/';
const ok = (message: any) => ({ status: 200, data: { message } });
const clone = (x: any) => JSON.parse(JSON.stringify(x));

/**
 * Route crossrefGet: `works/<doi>` from `bodies[doi]`, Labs from `bodies['labs:' + doi]` (keys
 * lower-case). A body is a message, a recorded fixture ({status, data}) or an Error. An unknown
 * work 404s; an unknown Labs DOI answers with no block ("no record").
 */
function serve(bodies: Record<string, any>) {
  crossrefGetMock.mockImplementation(async (url: string) => {
    // 0.11.0: the replacement title search (a works query) finds nothing in these tests.
    if (url.startsWith('https://api.crossref.org/works?')) return ok({ items: [] });
    const labs = url.startsWith(LABS);
    const doi = decodeURIComponent(url.slice((labs ? LABS : WORKS).length).split('?')[0]);
    const b = bodies[(labs ? 'labs:' : '') + doi.toLowerCase()];
    if (b instanceof Error) throw b;
    if (b === undefined) {
      if (labs) return ok({ DOI: doi });
      throw httpError(404);
    }
    return b && typeof b === 'object' && 'data' in b && 'status' in b ? b : ok(b);
  });
}
const check = (doi: string, o: any = {}) => mod.checkRetraction(doi, o);

beforeEach(() => {
  crossrefGetMock.mockReset();
  axiosGetMock.mockReset();
});

const RW = (doi: string, date: [number, number, number], recordId: string) => ({
  DOI: doi, type: 'retraction', label: 'Retraction', source: 'retraction-watch',
  updated: { 'date-parts': [date], 'date-time': `${date[0]}-${String(date[1]).padStart(2, '0')}-${String(date[2]).padStart(2, '0')}T00:00:00Z` },
  'record-id': recordId,
});

// ------------------------------------------------------------------ d-8fafc2
describe('d-8fafc2: a recognised non-retraction type is never read as a retraction by its label', () => {
  it('constructed: type correction, label "Correction to Retraction Policy" -> clean', async () => {
    serve({
      '10.1111/a': {
        DOI: '10.1111/a', title: ['Ordinary article'],
        'updated-by': [{ type: 'correction', label: 'Correction to Retraction Policy', DOI: '10.1111/c', updated: { 'date-parts': [[2020, 1, 1]] } }],
      },
    });
    expect((await check('10.1111/a', { checkReplacement: false })).verdict).toBe('clean');
  });

  it('control (shape of the real 10.4048/jbc.2018.21.1.102 deposit): an unrecognised type "retracion" still flags', async () => {
    serve({
      '10.1111/a': {
        DOI: '10.1111/a', title: ['Ordinary article'],
        'updated-by': [{ type: 'retracion', label: 'Retracion', DOI: '10.1111/n', updated: { 'date-parts': [[2018, 1, 1]] } }],
      },
    });
    const r = await check('10.1111/a', { checkReplacement: false });
    expect(r.verdict).toBe('flagged');
    expect(r.retractionType).toBe('retraction');
  });
});

// ------------------------------------------------------------------ d-314226
describe('d-314226: title readers', () => {
  it('real: 10.3892/ol.2018.7943 "[Retracted] Pediatric sarcomas (Review)" is the NOTICE (update-to names 10.3892/ol.2017.7467): clean', async () => {
    serve({
      '10.3892/ol.2018.7943': {
        DOI: '10.3892/ol.2018.7943', title: ['[Retracted] Pediatric sarcomas (Review)'],
        'update-to': [{ DOI: '10.3892/ol.2017.7467', type: 'retraction', label: 'Retraction', source: 'retraction-watch',
          updated: { 'date-parts': [[2018, 2, 2]] }, 'record-id': '17177' }],
      },
    });
    expect((await check('10.3892/ol.2018.7943', { checkReplacement: false })).verdict).toBe('clean');
  });

  it('real control: the article it retracts, 10.3892/ol.2017.7467, is flagged by its updated-by', async () => {
    serve({
      '10.3892/ol.2017.7467': { DOI: '10.3892/ol.2017.7467', title: ['Pediatric sarcomas (Review)'], 'updated-by': [RW('10.3892/ol.2018.7943', [2018, 2, 2], '17177')] },
    });
    const r = await check('10.3892/ol.2017.7467', { checkReplacement: false });
    expect(r.verdict).toBe('flagged');
    expect(r.retractionNoticeUrl).toBe('https://doi.org/10.3892/ol.2018.7943');
  });

  it('real: the Hindawi notice 10.1155/2014/942352 "Retracted: Oral Haemangioma" (update-to 10.1155/2012/347939) is clean', async () => {
    serve({
      '10.1155/2014/942352': {
        DOI: '10.1155/2014/942352', title: ['Retracted: Oral Haemangioma'],
        'update-to': [
          { DOI: '10.1155/2012/347939', type: 'retraction', label: 'Retraction', source: 'retraction-watch', updated: { 'date-parts': [[2014, 9, 3]] }, 'record-id': '1901' },
          { DOI: '10.1155/2012/347939', type: 'retraction', label: 'Retraction', source: 'publisher', updated: { 'date-parts': [[2014, 9, 3]] } },
        ],
      },
    });
    expect((await check('10.1155/2014/942352', { checkReplacement: false })).verdict).toBe('clean');
  });

  it.each([
    // A corrigendum stamped RETRACTED is itself retracted: its update-to is an erratum, not a retraction.
    ['real control 10.1113/ep091585', 'RETRACTED: Corrigendum', [{ DOI: '10.1113/ep091162', type: 'erratum', label: 'Erratum', source: 'publisher' }]],
    // Springer in-place retraction: update-to names the work itself (tests/fixtures multi-retraction-dates.json).
    ['real control 10.1007/s11277-021-09072-0 shape', 'RETRACTED ARTICLE: Deep Reinforcement Learning', [{ DOI: 'SELF', type: 'retraction', label: 'Retraction', source: 'publisher' }]],
  ])('%s: a title marker with update-to that is not a retraction of another work still flags', async (_l, title, ut) => {
    const doi = '10.1113/ep091585';
    serve({ [doi]: { DOI: doi, title: [title], 'update-to': (ut as any[]).map((u) => ({ ...u, DOI: u.DOI === 'SELF' ? doi : u.DOI })) } });
    expect((await check(doi, { checkReplacement: false })).verdict).toBe('flagged');
  });

  it.each([
    // constructed: all-caps prose (an all-caps rendering of the real healthy title 10.57656/sc-2025-0013)
    ['RETRACTED PUBLICATIONS IN INDIAN SCIENCE: REASONS AND INSTITUTIONS', 'clean'],
    ['REMOVED FRACTION OF PHENOLS FROM WASTEWATER', 'clean'],
    ['WITHDRAWN PATIENTS IN CLINICAL TRIALS', 'clean'],
    // constructed: a hyphen joined to the next word is a compound, not a separator
    ['Retracted-article prevalence in biomedicine', 'clean'],
    // constructed: parenthesised and bracketed-with-"article" markers
    ['(Retracted) A study of something', 'flagged'],
    ['[Retracted Article] A study of something', 'flagged'],
    ['(Withdrawn) A study of something', 'flagged'],
  ])('constructed: %j -> %s', async (title, verdict) => {
    serve({ '10.1111/a': { DOI: '10.1111/a', title: [title] } });
    expect((await check('10.1111/a', { checkReplacement: false })).verdict).toBe(verdict);
  });

  it.each([
    // real, no updated-by: caught only by the title (sampled 2026-12-19)
    ['10.46793/kgjmat2105.721m', 'RETRACTED Warped Product Pointwise Semi-slant Submanifolds of Sasakian Manifol Retracted'],
    ['10.1016/j.ijrobp.2026.04.040', 'Retracted - not presented'],
    ['10.31234/osf.io/etvnm_v1', 'WITHDRAWN'],
    ['10.1093/biolreprod/85.s1.307', 'WITHDRAWN.'],
    ['10.21533/pen.v10.i1.555', 'RETRACTED:'],
    ['10.5387/fms.2022-06', 'RETRACTED ARTICLE'],
    ['10.17504/protocols.io.5qpvobq6xl4o/v1', '[RETRACTED] Kerassentials v1'],
    ['10.1177/0093650212446622', 'RETRACTED: “Boom, Headshot!”'],
    ['10.1007/978-3-319-57505-6_2', 'RETRACTED CHAPTER: Tryptophan'],
    ['10.1109/icaccs60874.2024.10717184', 'Retracted: Faux Reality Detector'],
  ])('real control %s %j stays flagged', async (doi, title) => {
    serve({ [doi]: { DOI: doi, title: [title] } });
    expect((await check(doi, { checkReplacement: false })).verdict).toBe('flagged');
  });
});

// ------------------------------------------------------------------ d-695b1a
describe('d-695b1a: an empty Crossref Labs block is no answer when Crossref itself names a Retraction Watch record', () => {
  // Real 2026-12-19: Crossref updated-by carries Retraction Watch record 75722; Labs serves `{}`.
  const ECAM = '10.1093/ecam/neq027';
  const ECAM_NOTICE = '10.1155/ecam/9850704';
  const ecam = (entries: any[]) => ({
    DOI: ECAM, title: ['Gastroprotective Properties of Karanjin from Karanja (Pongamia pinnata) Seeds (title trimmed)'],
    published: { 'date-parts': [[2011, 1]] }, relation: {}, 'updated-by': entries,
  });
  const publisherEntry = { DOI: ECAM_NOTICE, type: 'retraction', label: 'Retraction', source: 'publisher', updated: { 'date-parts': [[2026, 2, 10]] } };
  const notice = { DOI: ECAM_NOTICE, title: ['RETRACTION: “Gastroprotective Properties of Karanjin (title trimmed)”'], 'update-to': [{ DOI: ECAM, type: 'retraction' }] };

  it('real: 10.1093/ecam/neq027 with Labs `{}` -> replacement unknown / source_incomplete, never not_recorded', async () => {
    serve({ [ECAM]: ecam([publisherEntry, RW(ECAM_NOTICE, [2026, 2, 10], '75722')]), [ECAM_NOTICE]: notice, ['labs:' + ECAM]: { DOI: ECAM, 'cr-labs-updates': {} } });
    const r = await check(ECAM);
    expect(r.verdict).toBe('flagged');
    expect(r.replacement).toMatchObject({ status: 'unknown', unknownReason: 'source_incomplete' });
    expect(r.replacement.detail).toMatch(/75722/);
  });

  it('derived control: the same record with only the publisher entry (no Retraction Watch record named) -> not_recorded', async () => {
    serve({ [ECAM]: ecam([publisherEntry]), [ECAM_NOTICE]: notice, ['labs:' + ECAM]: { DOI: ECAM, 'cr-labs-updates': {} } });
    expect((await check(ECAM)).replacement).toEqual({ status: 'not_recorded', evidence: [] });
  });

  it('real control: JAMA 10.1001/jama.2018.17933, whose Labs block holds the Retraction Watch record -> not_recorded', async () => {
    serve({
      '10.1001/jama.2018.17933': fixture('retraction/retracted-rw-jama.json'),
      '10.1001/jama.2019.11954': fixture('retraction/jama-notice.json'),
      'labs:10.1001/jama.2018.17933': fixture('retraction/labs-jama.json'),
    });
    expect((await check('10.1001/jama.2018.17933')).replacement).toEqual({ status: 'not_recorded', evidence: [] });
  });

  it('real control: 10.1093/carcin/bgs140 (Labs `{}`) is still replaced on the title and notice evidence', async () => {
    serve({
      '10.1093/carcin/bgs140': fixture('retraction/rr-title-carcin.json'),
      '10.1093/carcin/bgaf065': fixture('retraction/rr-notice-carcin.json'),
      'labs:10.1093/carcin/bgs140': fixture('retraction/labs-empty-carcin.json'),
    });
    expect((await check('10.1093/carcin/bgs140')).replacement).toEqual({ status: 'replaced', evidence: ['title_marker', 'notice_title'], detail: 'replacement DOI not established: crossref-labs holds no Retraction Watch record; Crossref names one (record-id 71247)' });
  });
});

// ------------------------------------------------------------------ shared JAMA scaffolding
const JAMA = '10.1001/jama.2018.17933';
const JAMA_NOTICE = '10.1001/jama.2019.11954';
function jamaWithLabs(edit: (rec: any) => void, extra: Record<string, any> = {}, workEdit?: (m: any) => void) {
  const labs = clone(fixture('retraction/labs-jama.json'));
  edit(labs.data.message['cr-labs-updates'][0]);
  const work = clone(fixture('retraction/retracted-rw-jama.json'));
  if (workEdit) workEdit(work.data.message);
  serve({ [JAMA]: work, [JAMA_NOTICE]: fixture('retraction/jama-notice.json'), ['labs:' + JAMA]: labs, ...extra });
}
const workAt = (doi: string, more: any = {}) => ({ DOI: doi, title: ['A corrected study'], ...more });

// ------------------------------------------------------------------ d-166980 members
describe('d-166980: round-3 members', () => {
  it('Sol 7 / Sonnet 4 (fixed before v0.10.0, control): a year-only entry does not beat a precise same-type one', async () => {
    serve({
      '10.1111/a': {
        DOI: '10.1111/a', title: ['x'],
        'updated-by': [
          { type: 'retraction', DOI: '10.1111/rw', updated: { 'date-parts': [[2021]] } },
          { type: 'retraction', DOI: '10.1111/pub', updated: { 'date-parts': [[2021, 2, 3]] } },
        ],
      },
    });
    const r = await check('10.1111/a', { citing: { publishedDate: '2021-07' }, checkReplacement: false });
    expect(r.retractionDate).toBe('2021-02-03');
    expect(r.timing.timing).toBe('before_citing');
  });

  it('Sol 8 (fixed before v0.10.0, control): a notice dated only by date-time gives its day', async () => {
    serve({ '10.1111/a': { DOI: '10.1111/a', title: ['x'], 'updated-by': [{ type: 'retraction', DOI: '10.1111/n', updated: { 'date-time': '2021-02-03T12:00:00Z' } }] } });
    expect((await check('10.1111/a', { checkReplacement: false })).retractionDate).toBe('2021-02-03');
  });

  it('Sol 6 (fixed before v0.10.0 by the shared date reader, control): date-parts [[2021, "02", 3]] is 2021-02-03, never the year 2021', async () => {
    serve({ '10.1111/a': { DOI: '10.1111/a', title: ['x'], 'updated-by': [{ type: 'retraction', DOI: '10.1111/n', updated: { 'date-parts': [[2021, '02', 3]] } }] } });
    const r = await check('10.1111/a', { citing: { publishedDate: '2021-01' }, checkReplacement: false });
    expect(r.retractionDate).toBe('2021-02-03');
    expect(r.timing.timing).toBe('after_citing');
  });

  it('Sol 10 (constructed): a borrowed notice whose update-to names only another work gives no notice_title evidence', async () => {
    serve({
      '10.1111/work': {
        DOI: '10.1111/work', title: ['x'],
        'updated-by': [
          { type: 'retraction', DOI: '10.1111/work', source: 'retraction-watch', 'record-id': '1', updated: { 'date-parts': [[2021, 1, 1]] } },
          { type: 'retraction', DOI: '10.1111/notice', source: 'publisher', updated: { 'date-parts': [[2021, 3, 1]] } },
        ],
      },
      '10.1111/notice': { DOI: '10.1111/notice', title: ['Retraction and replacement of: another paper'], 'update-to': [{ DOI: '10.1111/other', type: 'retraction' }] },
      'labs:10.1111/work': { DOI: '10.1111/work', 'cr-labs-updates': [{ 'asserted-by': 'https://ror.org/005b4k264', reasons: ['rror in Analyses'], notes: '' }] },
    });
    const r = await check('10.1111/work');
    expect(r.replacement.evidence).not.toContain('notice_title');
    expect(r.replacement.status).toBe('not_recorded');
  });

  it('Sol 11 (constructed): a "Retraction and replacement" notice that is not the selected one is still read', async () => {
    serve({
      '10.1111/work': {
        DOI: '10.1111/work', title: ['x'],
        'updated-by': [
          { type: 'retraction', DOI: '10.1111/n1', source: 'publisher', updated: { 'date-parts': [[2021, 1, 1]] } },
          { type: 'retraction', DOI: '10.1111/n2', source: 'publisher', updated: { 'date-parts': [[2021, 3, 1]] } },
        ],
      },
      '10.1111/n1': { DOI: '10.1111/n1', title: ['Retraction of: x'], 'update-to': [{ DOI: '10.1111/work', type: 'retraction' }] },
      '10.1111/n2': { DOI: '10.1111/n2', title: ['Retraction and replacement of: x'], 'update-to': [{ DOI: '10.1111/work', type: 'retraction' }] },
    });
    const r = await check('10.1111/work');
    expect(r.retractionNoticeUrl).toBe('https://doi.org/10.1111/n1');
    expect(r.replacement).toEqual({ status: 'replaced', evidence: ['notice_title'] });
  });

  it('Sol 14 (constructed): a notice titled "Notice of Retraction and Re-publication: ..." is replacement evidence', async () => {
    serve({
      '10.1111/work': { DOI: '10.1111/work', title: ['x'], 'updated-by': [{ type: 'retraction', DOI: '10.1111/n', source: 'publisher', updated: { 'date-parts': [[2021, 1, 1]] } }] },
      '10.1111/n': { DOI: '10.1111/n', title: ['Notice of Retraction and Re-publication: The original study'] },
    });
    expect((await check('10.1111/work')).replacement).toEqual({ status: 'replaced', evidence: ['notice_title'] });
  });

  it.each([
    // Sol 15: a closing quote broke the "and" join, so B was not cued and A was taken alone
    ['Replaced by "10.1111/a" and "10.1111/b"', undefined],
    // Sol 15: a negation with an adverb between
    ['This article was not fully replaced by 10.1111/a', undefined],
    // Sol 15: "the replacement is available at"
    ['The replacement is available at https://doi.org/10.1111/a', '10.1111/a'],
    // Sonnet 6: trailing punctuation kept on the candidate
    ['Replaced by 10.1111/a: corrected analysis', '10.1111/a'],
    // Sonnet 6 related: a negation in an earlier clause does not negate a later cue
    ['Not replaced in PubMed, but replaced by 10.1111/a', '10.1111/a'],
  ])('Sol 15 / Sonnet 6 (constructed notes): %j -> %s', async (notes, expected) => {
    jamaWithLabs((rec) => { rec.reasons = ['etract and Replace']; rec.notes = notes; }, {
      '10.1111/a': workAt('10.1111/a'), '10.1111/b': workAt('10.1111/b'),
    });
    const r = await check(JAMA);
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI).toBe(expected);
  });

  // d-a97dd9: a SICI DOI holds < > and ; (real Crossref DOI, found 2026-12-20 by a Crossref search;
  // the note around it is constructed). The notes reader stopped at '<', so the candidate was cut.
  const SICI = '10.1002/(sici)1097-0142(19970101)79:1<188::aid-cncr29>3.0.co;2-#';
  it.each([
    [`Replaced by ${SICI}`],
    [`Replaced by https://doi.org/${SICI}.`],
    [`Replaced by doi:${SICI}; see the notice`],
  ])('d-a97dd9 (real SICI DOI, constructed note): %j names the whole SICI DOI', async (notes) => {
    jamaWithLabs((rec) => { rec.reasons = ['etract and Replace']; rec.notes = notes; }, { [SICI]: workAt(SICI) });
    const r = await check(JAMA);
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI).toBe(SICI);
  });

  it('Sol 16 (constructed): a full notes DOI that failed (429) is not replaced by its shorter form', async () => {
    jamaWithLabs((rec) => { rec.reasons = ['etract and Replace']; rec.notes = 'Replaced by 10.1111/a/123'; }, {
      '10.1111/a/123': httpError(429), '10.1111/a': workAt('10.1111/a'),
    });
    const r = await check(JAMA);
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.replacementDOI).toBeUndefined();
  });

  it('Sol 16 control (real, recorded): the OUP article-id URL still resolves to 10.1093/infdis/jiae357', async () => {
    serve({
      '10.1093/infdis/jiae178': fixture('retraction/rr-plain-infdis.json'),
      '10.1093/infdis/jiae358': fixture('retraction/rr-notice-infdis.json'),
      'labs:10.1093/infdis/jiae178': fixture('retraction/labs-rr-infdis.json'),
      '10.1093/infdis/jiae357': fixture('retraction/rr-replacement-infdis.json'),
    });
    expect((await check('10.1093/infdis/jiae178')).replacement.replacementDOI).toBe('10.1093/infdis/jiae357');
  });

  it('Sol 19 (constructed): an OpenRetractions positive does not report Crossref covered when Crossref was asked and failed', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { retracted: true, retraction_date: '2019-10-08' } });
    serve({ [JAMA]: httpError(429) });
    const r = await mod.checkRetractionDetailed(JAMA, { sources: ['openretractions', 'crossref'] });
    expect(r.retraction.verdict).toBe('flagged');
    expect(r.complete).toBe(false);
    expect(r.sourcesUnavailable).toEqual([expect.objectContaining({ source: 'crossref', reason: 'rate_limited' })]);
  });

  it('Sol 19 (constructed): when Crossref answers too, its record feeds the replacement lookup', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { retracted: true, retraction_date: '2019-10-08' } });
    serve({ [JAMA]: fixture('retraction/retracted-rw-jama.json'), [JAMA_NOTICE]: fixture('retraction/jama-notice.json'), ['labs:' + JAMA]: fixture('retraction/labs-jama.json') });
    const r = await check(JAMA, { sources: ['openretractions', 'crossref'] });
    expect(r.source).toBe('openretractions');
    expect(r.checked).toBe(true);
    expect(r.sourcesChecked.sort()).toEqual(['crossref', 'openretractions']);
    expect(r.replacement).toEqual({ status: 'not_recorded', evidence: [] });
  });

  it('Sonnet 7 (constructed): a transient citing-date failure is not kept for the rest of the batch', async () => {
    const CITING = '10.1111/citing';
    let citingCalls = 0;
    const flaggedWork = (doi: string) => ({ DOI: doi, title: ['x'], 'updated-by': [{ type: 'retraction', DOI: '10.1111/n', updated: { 'date-parts': [[2010, 1, 1]] } }] });
    const bodies: Record<string, any> = {};
    const dois = ['10.1111/w1', '10.1111/w2', '10.1111/w3', '10.1111/w4', '10.1111/w5', '10.1111/w6'];
    for (const d of dois) bodies[d] = flaggedWork(d);
    serve(bodies);
    const base = crossrefGetMock.getMockImplementation() as any;
    crossrefGetMock.mockImplementation(async (url: string, ...rest: any[]) => {
      if (decodeURIComponent(url) === WORKS + CITING) {
        citingCalls += 1;
        if (citingCalls === 1) throw httpError(429);
        return ok({ DOI: CITING, published: { 'date-parts': [[2015, 3, 1]] } });
      }
      return base(url, ...rest);
    });
    const res = await mod.checkMultipleRetractions(dois, { citing: { doi: CITING }, checkReplacement: false });
    expect(res.get('10.1111/w1').timing.unknownReason).toBe('citing_date_unavailable');
    expect(res.get('10.1111/w6').timing.timing).toBe('before_citing');
  }, 15000);
});

// ------------------------------------------------------------------ d-5e5724
describe('d-5e5724: a cued notes DOI that is a new_version in updated-by is the replacement', () => {
  it('constructed: updated-by new_version 10.1111/v2, notes "Replaced by 10.1111/v2"', async () => {
    jamaWithLabs((rec) => { rec.reasons = ['etract and Replace']; rec.notes = 'Replaced by 10.1111/v2'; },
      { '10.1111/v2': workAt('10.1111/v2') },
      (m) => { m['updated-by'].push({ type: 'new_version', DOI: '10.1111/v2', source: 'publisher', updated: { 'date-parts': [[2019, 11, 1]] } }); });
    const r = await check(JAMA);
    expect(r.replacement.replacementDOI).toBe('10.1111/v2');
  });

  it('constructed control: a cued DOI that is a correction notice in updated-by is still excluded', async () => {
    jamaWithLabs((rec) => { rec.reasons = ['etract and Replace']; rec.notes = 'Replaced by 10.1111/corr'; },
      { '10.1111/corr': workAt('10.1111/corr') },
      (m) => { m['updated-by'].push({ type: 'correction', DOI: '10.1111/corr', source: 'publisher', updated: { 'date-parts': [[2019, 11, 1]] } }); });
    expect((await check(JAMA)).replacement.replacementDOI).toBeUndefined();
  });
});

// ------------------------------------------------------------------ d-39f164
describe('d-39f164: one unreadable Labs record does not hide a readable Retract-and-Replace record', () => {
  it('constructed: [{reasons: null}, {reasons: ["etract and Replace"]}] -> replaced on the Retraction Watch reason', async () => {
    const labs = clone(fixture('retraction/labs-jama.json'));
    const good = labs.data.message['cr-labs-updates'][0];
    good.reasons = ['etract and Replace'];
    labs.data.message['cr-labs-updates'] = [{ ...good, reasons: null }, good];
    serve({ [JAMA]: fixture('retraction/retracted-rw-jama.json'), [JAMA_NOTICE]: fixture('retraction/jama-notice.json'), ['labs:' + JAMA]: labs });
    expect((await check(JAMA)).replacement).toMatchObject({ status: 'replaced', evidence: ['retraction_watch_reason'] });
  });

  it('constructed control: an unreadable record and a readable one with no such reason -> unknown / malformed_response', async () => {
    const labs = clone(fixture('retraction/labs-jama.json'));
    const good = labs.data.message['cr-labs-updates'][0];
    labs.data.message['cr-labs-updates'] = [{ ...good, reasons: null }, good];
    serve({ [JAMA]: fixture('retraction/retracted-rw-jama.json'), [JAMA_NOTICE]: fixture('retraction/jama-notice.json'), ['labs:' + JAMA]: labs });
    expect((await check(JAMA)).replacement).toMatchObject({ status: 'unknown', unknownReason: 'malformed_response' });
  });
});

// ------------------------------------------------------------------ d-e539ba
describe('d-e539ba: no Crossref lookup made is not "lookup_failed"', () => {
  it('constructed: sources [openretractions] only, OpenRetractions flags it -> replacement unknown / not_requested', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { retracted: true } });
    const r = await check(JAMA, { sources: ['openretractions'] });
    expect(r.replacement).toMatchObject({ status: 'unknown', unknownReason: 'not_requested' });
    expect(crossrefGetMock).not.toHaveBeenCalled();
  });
});

// ------------------------------------------------------------------ d-42399a
describe('d-42399a: replacement cue with an article word; OpenRetractions notice self-link', () => {
  it.each([
    ['This paper was replaced by the article 10.1111/a', '10.1111/a'],
    ['Replaced by the corrected article at https://doi.org/10.1111/a', '10.1111/a'],
  ])('constructed notes %j -> %s', async (notes, expected) => {
    jamaWithLabs((rec) => { rec.reasons = ['etract and Replace']; rec.notes = notes; }, { '10.1111/a': workAt('10.1111/a') });
    expect((await check(JAMA)).replacement.replacementDOI).toBe(expected);
  });

  it('constructed control: "replacement policy" is still no cue', async () => {
    jamaWithLabs((rec) => { rec.reasons = ['etract and Replace']; rec.notes = 'See the replacement policy 10.1111/a'; }, { '10.1111/a': workAt('10.1111/a') });
    expect((await check(JAMA)).replacement.replacementDOI).toBeUndefined();
  });

  it('constructed: an OpenRetractions retraction_notice_url that is the work itself is no notice link', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { retracted: true, retraction_notice_url: `https://doi.org/${JAMA.toUpperCase()}` } });
    const r = await check(JAMA, { sources: ['openretractions'], checkReplacement: false });
    expect(r.verdict).toBe('flagged');
    expect(r.retractionNoticeUrl).toBeUndefined();
  });

  it('constructed control: an OpenRetractions notice link to another DOI is kept', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { retracted: true, retraction_notice_url: 'https://doi.org/10.1001/jama.2019.11954' } });
    const r = await check(JAMA, { sources: ['openretractions'], checkReplacement: false });
    expect(r.retractionNoticeUrl).toBe('https://doi.org/10.1001/jama.2019.11954');
  });
});

// ------------------------------------------------------------------ d-e79f6a
describe('d-e79f6a: replacement evidence edge cases', () => {
  const work = (title = 'x') => ({ DOI: '10.1111/work', title: [title], 'updated-by': [{ type: 'retraction', DOI: '10.1111/n', source: 'publisher', updated: { 'date-parts': [[2021, 1, 1]] } }] });

  it('constructed: a "Retraction and replacement of Y" notice whose update-to names another paper is no evidence for this one', async () => {
    serve({ '10.1111/work': work(), '10.1111/n': { DOI: '10.1111/n', title: ['Retraction and replacement of: Y'], 'update-to': [{ DOI: '10.1111/y', type: 'retraction' }] } });
    expect((await check('10.1111/work')).replacement).toEqual({ status: 'not_recorded', evidence: [] });
  });

  it('constructed control: the same notice naming this work in update-to is evidence', async () => {
    serve({ '10.1111/work': work(), '10.1111/n': { DOI: '10.1111/n', title: ['Retraction and replacement of: x'], 'update-to': [{ DOI: '10.1111/WORK', type: 'retraction' }] } });
    expect((await check('10.1111/work')).replacement).toEqual({ status: 'replaced', evidence: ['notice_title'] });
  });

  it('constructed: a notice titled "Retraction and replacement policy" is no evidence', async () => {
    serve({ '10.1111/work': work(), '10.1111/n': { DOI: '10.1111/n', title: ['Retraction and replacement policy'] } });
    expect((await check('10.1111/work')).replacement.status).toBe('not_recorded');
  });

  it.each([
    ['Do not Retract and Replace', false],
    ['etract and Replace', true], // the real Labs spelling (first character cut)
    ['+Retract and Replace', true], // the Retraction Watch CSV spelling
  ])('constructed Labs reason %j -> Retract and Replace: %s', async (reason, rr) => {
    jamaWithLabs((rec) => { rec.reasons = [reason]; });
    expect((await check(JAMA)).replacement.evidence.includes('retraction_watch_reason')).toBe(rr);
  });

  it('constructed: a sole cued notes DOI whose record is a retraction notice is not the replacement', async () => {
    jamaWithLabs((rec) => { rec.reasons = ['etract and Replace']; rec.notes = 'Replaced by 10.1111/othernotice'; }, {
      '10.1111/othernotice': workAt('10.1111/othernotice', { 'update-to': [{ DOI: '10.1111/else', type: 'retraction' }] }),
    });
    expect((await check(JAMA)).replacement.replacementDOI).toBeUndefined();
  });
});

// ------------------------------------------------------------------ bare titles (owner 2026-12-19)
describe('a title that is only the word Retracted or Withdrawn is a marker (owner decision 2026-12-19)', () => {
  it.each([
    // real, no updated-by and no update-to (Crossref, 2026-12-19)
    ['10.52783/cienceng.v11i1.164', 'Retracted', 'retraction'],
    ['10.1016/j.ijrobp.2018.07.1143', 'Withdrawn', 'withdrawal'],
    ['10.1016/j.fertnstert.2017.07.1184', 'Withdrawn', 'withdrawal'],
  ])('real %s %j -> flagged as %s', async (doi, title, type) => {
    serve({ [doi]: { DOI: doi, title: [title] } });
    const r = await check(doi, { checkReplacement: false });
    expect(r.verdict).toBe('flagged');
    expect(r.retractionType).toBe(type);
  });
  it.each([
    'Withdrawn from treatment: a cohort study',
    'Retracted publications in psychology',
    'Withdrawal',
  ])('constructed control: %j stays clean', async (title) => {
    serve({ '10.1111/b': { DOI: '10.1111/b', title: [title] } });
    expect((await check('10.1111/b', { checkReplacement: false })).verdict).toBe('clean');
  });
});

// ------------------------------------------------------------------ d-1b1787
describe('d-1b1787: a date that is the work\'s own (issue stamp, publication date) is never reported as the notice date', () => {
  // Real Crossref records (read 2026-12-20), trimmed to the fields the checker reads (titles cut);
  // the notice date each test expects comes from Retraction Watch's own entry or PubMed, named per case.
  const parts = (p: number[]) => ({ 'date-parts': [p] });
  const entry = (doi: string, type: string, source: string, date: number[]) =>
    ({ DOI: doi, type, label: type[0].toUpperCase() + type.slice(1), source, updated: parts(date) });
  const work = (doi: string, title: string, dates: Record<string, number[]>, updatedBy: any[]) => {
    const w: any = { DOI: doi, title: [title], 'updated-by': updatedBy };
    for (const [k, v] of Object.entries(dates)) w[k] = parts(v);
    return w;
  };
  type Case = { name: string; body: any; want: string | undefined; type: string };
  const month = (y: number, m: number) => ({ issued: [y, m], published: [y, m], 'published-print': [y, m] });
  const year = (y: number) => ({ issued: [y], published: [y], 'published-print': [y] });
  const cases: Case[] = [
    {
      // retraction x publisher in-place x month-only, day 1; notice 2021-09-20 per PubMed.
      name: 'real 10.1016/j.jobcr.2020.10.013 (retraction, month-only work, day-1 stamp)', type: 'retraction', want: '2021-09-20',
      body: work('10.1016/j.jobcr.2020.10.013', 'RETRACTED: article', month(2020, 10), [
        RW('10.1016/j.jobcr.2021.09.014', [2021, 9, 20], '1'),
        entry('10.1016/j.jobcr.2021.09.014', 'erratum', 'publisher', [2021, 10, 1]),
        entry('10.1016/j.jobcr.2020.10.013', 'retraction', 'publisher', [2020, 10, 1]),
      ]),
    },
    {
      // same, Retraction Watch 2024-10-16.
      name: 'real 10.1016/j.obhdp.2016.07.004 (retraction, month-only work, day-1 stamp)', type: 'retraction', want: '2024-10-16',
      body: work('10.1016/j.obhdp.2016.07.004', 'RETRACTED: article', month(2016, 11), [
        RW('10.1016/j.obhdp.2024.104377', [2024, 10, 16], '1'),
        entry('10.1016/j.obhdp.2024.104377', 'erratum', 'publisher', [2024, 11, 1]),
        entry('10.1016/j.obhdp.2016.07.004', 'retraction', 'publisher', [2016, 11, 1]),
      ]),
    },
    {
      // retraction x publisher in-place x month-only, other day (issue cover date 15 Jan 2020); RW record 59495.
      name: 'real 10.1016/j.scitotenv.2019.134867 (retraction, month-only work, cover-date stamp on day 15)', type: 'retraction', want: '2024-12-16',
      body: work('10.1016/j.scitotenv.2019.134867', 'RETRACTED: Developmental toxicity in zebrafish', month(2020, 1), [
        RW('10.1016/j.scitotenv.2024.177955', [2024, 12, 16], '59495'),
        entry('10.1016/j.scitotenv.2024.177955', 'erratum', 'publisher', [2024, 12, 20]),
        entry('10.1016/j.scitotenv.2019.134867', 'retraction', 'publisher', [2020, 1, 15]),
      ]),
    },
    {
      // same, stamp on day 30 (vol 48 issue 55); RW record 73502.
      name: 'real 10.1016/j.ijhydene.2022.07.152 (retraction, month-only work, cover-date stamp on day 30)', type: 'retraction', want: '2026-10-09',
      body: work('10.1016/j.ijhydene.2022.07.152', 'RETRACTED: Synthesis of novel activated carbon', month(2023, 6), [
        entry('10.1016/j.ijhydene.2022.07.152', 'retraction', 'publisher', [2023, 6, 30]),
        entry('10.1016/j.ijhydene.2026.157749', 'erratum', 'publisher', [2026, 10, 5]),
        RW('10.1016/j.ijhydene.2026.157749', [2026, 10, 9], '73502'),
      ]),
    },
    {
      // retraction x publisher in-place x year-only, Jan 1; RW record 18386 (2018-03-01).
      name: 'real 10.1016/j.mspro.2014.07.133 (retraction, year-only work, Jan-1 stamp)', type: 'retraction', want: '2018-03-01',
      body: work('10.1016/j.mspro.2014.07.133', 'RETRACTED: Microstructure and Mechanical Properties', year(2014), [
        RW('10.1016/j.mspro.2014.07.133', [2018, 3, 1], '18386'),
        entry('10.1016/j.mspro.2014.07.133', 'retraction', 'publisher', [2014, 1, 1]),
      ]),
    },
    {
      // withdrawal x publisher in-place x month-only, day 1; the withdrawal notice 10.1016/j.anl.2024.03.004 is issued 2024-06.
      name: 'real 10.1016/j.anl.2022.01.001 (withdrawal, month-only work, day-1 stamp)', type: 'withdrawal', want: undefined,
      body: work('10.1016/j.anl.2022.01.001', 'WITHDRAWN: Authors’ reply to: Comment on the article', month(2022, 2), [
        entry('10.1016/j.anl.2022.01.001', 'withdrawal', 'publisher', [2022, 2, 1]),
        entry('10.1016/j.anl.2024.03.004', 'erratum', 'publisher', [2024, 6, 1]),
      ]),
    },
    {
      // removal x publisher in-place x month-only, day 1; its retraction notice 10.1016/j.chest.2025.11.008 is issued 2025-10.
      name: 'real 10.1016/j.chest.2024.06.1296 (removal, month-only work, day-1 stamp)', type: 'removal', want: undefined,
      body: work('10.1016/j.chest.2024.06.1296', 'A CHALLENGING CASE OF A 4-WEEK-LONG DELIRIUM TREMENS', month(2024, 10), [
        entry('10.1016/j.chest.2024.06.1296', 'removal', 'publisher', [2024, 10, 1]),
        entry('10.1016/j.chest.2025.11.008', 'erratum', 'publisher', [2025, 10, 1]),
      ]),
    },
    {
      // removal x publisher in-place x year-only, Jan 1; the removal notice is 10.1016/j.procir.2025.09.001 (a DOI minted in September).
      name: 'real 10.1016/j.procir.2025.02.027 (removal, year-only work, Jan-1 stamp)', type: 'removal', want: undefined,
      body: work('10.1016/j.procir.2025.02.027', 'REMOVED: Performance evaluation of an oil-free cutting fluid in tapping', year(2025), [
        entry('10.1016/j.procir.2025.09.001', 'erratum', 'publisher', [2025, 1, 1]),
        entry('10.1016/j.procir.2025.02.027', 'removal', 'publisher', [2025, 1, 1]),
      ]),
    },
  ];
  it.each(cases.map((c) => [c.name, c] as [string, Case]))('%s: the date reported is not the work\'s own', async (_name, c) => {
    const doi = c.body.DOI as string;
    serve({ [doi.toLowerCase()]: c.body });
    const r = await check(doi, { checkReplacement: false });
    expect(r.verdict).toBe('flagged');
    expect(r.retractionType).toBe(c.type);
    expect(r.retractionDate).toBe(c.want);
  });

  it('constructed: an OpenRetractions date that is day 1 of the work\'s month-only issue date is dropped', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { retracted: true, retraction_date: '2020-10-01' } });
    serve({ '10.1111/or': work('10.1111/or', 'x', month(2020, 10), []) });
    const r = await check('10.1111/or', { sources: ['openretractions', 'crossref'], checkReplacement: false });
    expect(r.source).toBe('openretractions');
    expect(r.retractionDate).toBeUndefined();
  });
  it('control (constructed): an OpenRetractions date after the work\'s dates is kept', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { retracted: true, retraction_date: '2021-09-20' } });
    serve({ '10.1111/or': work('10.1111/or', 'x', month(2020, 10), []) });
    expect((await check('10.1111/or', { sources: ['openretractions', 'crossref'], checkReplacement: false })).retractionDate).toBe('2021-09-20');
  });
  it('control: a day-precise work keeps a day-1 entry that is not its own date', async () => {
    serve({ '10.1111/m': { DOI: '10.1111/m', title: ['x'], issued: { 'date-parts': [[2020, 10, 5]] }, 'updated-by': [{ DOI: '10.1111/m', type: 'retraction', label: 'Retraction', source: 'publisher', updated: { 'date-parts': [[2021, 3, 1]] } }] } });
    expect((await check('10.1111/m', { checkReplacement: false })).retractionDate).toBe('2021-03-01');
  });
  it('control: a separate notice dated inside the work\'s issue month (not day 1) keeps its date', async () => {
    serve({ '10.1111/s': work('10.1111/s', 'x', month(2020, 10), [entry('10.1111/s-notice', 'retraction', 'publisher', [2020, 10, 20])]) });
    expect((await check('10.1111/s', { checkReplacement: false })).retractionDate).toBe('2020-10-20');
  });
  it('control: an in-place entry inside a month-only PRINT date is kept when the work has a day-precise date', async () => {
    // Real shape of 10.1007/s11277-021-09072-0 (published-online 2021-09-11, published-print 2022-12,
    // Retraction Watch entry naming the work dated 2022-12-06, which the publisher's page confirms).
    serve({ '10.1111/p': work('10.1111/p', 'x', { issued: [2021, 9, 11], 'published-online': [2021, 9, 11], 'published-print': [2022, 12] }, [RW('10.1111/p', [2022, 12, 6], '1')]) });
    expect((await check('10.1111/p', { checkReplacement: false })).retractionDate).toBe('2022-12-06');
  });
  it('control: a year-only work keeps an in-place entry dated later in its year', async () => {
    serve({ '10.1111/y': work('10.1111/y', 'x', year(2014), [entry('10.1111/y', 'retraction', 'publisher', [2014, 6, 3])]) });
    expect((await check('10.1111/y', { checkReplacement: false })).retractionDate).toBe('2014-06-03');
  });
});

// ------------------------------------------------------------------ d-e6bbd6
// Consult 2026-12-09 v0.5.0 round 3, Sol A (constructed shapes).
describe('d-e6bbd6: replacement evidence is not lost to an unreadable sibling', () => {
  const NOTICE_N = { DOI: '10.1111/n', title: ['Retraction: A study'], 'update-to': [{ DOI: '10.1111/r', type: 'retraction' }] };
  const retracted = (more: any = {}) => ({
    DOI: '10.1111/r', title: ['A study'],
    'updated-by': [{ type: 'retraction', DOI: '10.1111/n', source: 'publisher', updated: { 'date-parts': [[2020, 1, 2]] } }],
    ...more,
  });
  it('Labs [null, Retract and Replace]: replaced, by its readable record (fixed by d-39f164; control)', async () => {
    serve({ '10.1111/n': NOTICE_N, '10.1111/r': retracted(), 'labs:10.1111/r': { DOI: '10.1111/r', 'cr-labs-updates': [null, { reasons: ['Retract and Replace'] }] } });
    const r = await check('10.1111/r');
    expect(r.replacement.status).toBe('replaced');
    expect(r.replacement.evidence).toContain('retraction_watch_reason');
  });
  it.each([[[{}]], [[null]], [['x']], [[{ 'id-type': 'doi' }]]])(
    'is-replaced-by %j with Labs {}: could not tell (unknown), never not_recorded', async (rel) => {
      serve({ '10.1111/n': NOTICE_N, '10.1111/r': retracted({ relation: { 'is-replaced-by': rel } }), 'labs:10.1111/r': { DOI: '10.1111/r', 'cr-labs-updates': {} } });
      const r = await check('10.1111/r');
      expect(r.replacement.status).toBe('unknown');
      expect(r.replacement.unknownReason).toBe('malformed_response');
    });
  it('control: is-replaced-by naming a URI (not a DOI) is no evidence and no failure', async () => {
    serve({ '10.1111/n': NOTICE_N, '10.1111/r': retracted({ relation: { 'is-replaced-by': [{ 'id-type': 'uri', id: 'https://example.org/v2' }] } }), 'labs:10.1111/r': { DOI: '10.1111/r', 'cr-labs-updates': {} } });
    const r = await check('10.1111/r');
    expect(r.replacement.status).toBe('not_recorded');
  });
});
