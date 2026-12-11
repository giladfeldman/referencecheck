/**
 * Notices and the works they are about (0.8.0, consult round 1, Sol). Reading years as sets let a
 * correction notice pass for its article and an article for its erratum: same authors, nearly the
 * same title, a year within one. The search returned whichever came first. Records below are the
 * real Crossref metadata (titles, authors, dates) of the cited DOIs, fetched 2026-12-11; each test
 * here failed on 8c63554 except the controls.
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
const notices: any = await import('../../src/util/notices.js');

const date = (y: number, m: number, d: number) => ({ 'date-parts': [[y, m, d]] });
const rec = (DOI: string, title: string, author: Array<{ given: string; family: string }>, y: number, m: number, d: number) => ({
  DOI, score: 90, title: [title], author, published: date(y, m, d), issued: date(y, m, d), type: 'journal-article',
});

// JAMA: the article (Mokdad et al., 2004) and two correction records (2005, no authors deposited).
const mokdad = rec('10.1001/jama.291.10.1238', 'Actual Causes of Death in the United States, 2000',
  [{ given: 'Ali H.', family: 'Mokdad' }, { given: 'James S.', family: 'Marks' }, { given: 'Donna F.', family: 'Stroup' }, { given: 'Julie L.', family: 'Gerberding' }], 2004, 3, 10);
const mokdadCorrection = rec('10.1001/jama.293.3.293', 'Correction: Actual Causes of Death in the United States, 2000', [], 2005, 1, 19);
const mokdadCorrection2 = rec('10.1001/jama.293.3.298', 'Actual Causes of Death in the United States, 2000—Correction', [], 2005, 1, 19);
// ApJ: the article (2019) and its erratum (2025), whose title quotes the article's.
const robinson = [{ given: 'Connor E.', family: 'Robinson' }, { given: 'Catherine C.', family: 'Espaillat' }];
const apj = rec('10.3847/1538-4357/ab0d8d', 'Multiepoch Ultraviolet <i>HST</i> Observations of Accreting Low-mass Stars', robinson, 2019, 4, 1);
const apjErratum = rec('10.3847/1538-4357/adb96c', 'Erratum: “Multiepoch Ultraviolet HST Observations of Accreting Low-mass Stars” (2019, ApJ, 874, 129)', robinson, 2025, 3, 31);

const found = async (text: string, items: any[]) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items } } });
  return (await lib.findDOIFromReferenceDetailed(text)).result?.doi ?? null;
};

// The NLM "Citing Medicine" example of this article, with its erratum note.
const MOKDAD_NLM = 'Mokdad AH, Marks JS, Stroup DF, Gerberding JL. Actual causes of death in the United States, 2000. JAMA. 2004 Mar 10;291(10):1238-45. Erratum in: JAMA. 2005 Jan 19;293(3):293-4.';
const ROBINSON_ERRATUM = 'Robinson, C. E., & Espaillat, C. C. (2025). Erratum: “Multiepoch ultraviolet HST observations of accreting low-mass stars” (2019, ApJ, 874, 129). The Astrophysical Journal, 982(2), 207.';
const ROBINSON_ARTICLE = 'Robinson, C. E., & Espaillat, C. C. (2019). Multiepoch ultraviolet HST observations of accreting low-mass stars. The Astrophysical Journal, 874(2), 129.';

describe('a notice matches only a reference to a notice, and a work only a reference to a work', () => {
  beforeEach(() => {
    axiosGetMock.mockReset();
    axiosPostMock.mockReset();
    axiosPostMock.mockRejectedValue(new Error('simple text query unavailable'));
  });
  it('a correction listed first is not returned for the article (JAMA 2004)', async () => {
    expect(await found(MOKDAD_NLM, [mokdadCorrection, mokdadCorrection2, mokdad])).toBe('10.1001/jama.291.10.1238');
  });
  it('a correction alone is not returned for the article', async () => {
    expect(await found(MOKDAD_NLM, [mokdadCorrection])).toBe(null);
    expect(await found(MOKDAD_NLM, [mokdadCorrection2])).toBe(null);
  });
  it('the article listed first is not returned for its erratum (ApJ 2025)', async () => {
    expect(await found(ROBINSON_ERRATUM, [apj, apjErratum])).toBe('10.3847/1538-4357/adb96c');
  });
  it('a withdrawal notice is a notice (Elsevier "Withdrawal notice to ...", in the labelled set)', async () => {
    const work = rec('10.1000/kong', 'Relationship between coronary microvascular dysfunction (CMD) and left ventricular diastolic function in patients with symptoms of myocardial ischemia with non-obstructive coronary artery disease (INOCA) by cardiovascular magnetic resonance feature-tracking', [{ given: 'H.', family: 'Kong' }], 2024, 7, 1);
    const notice = rec('10.1000/kong-w', 'Withdrawal notice to ‘Relationship between coronary microvascular dysfunction (CMD) and left ventricular diastolic function in patients with symptoms of myocardial ischemia with non-obstructive coronary artery disease (INOCA) by cardiovascular magnetic resonance feature-tracking’ ClinRad Volume 79, Issue 7, July 2024, Pages 536-543', [{ given: 'H.', family: 'Kong' }], 2024, 9, 1);
    expect(await found('Kong, H. (2024). Relationship between coronary microvascular dysfunction (CMD) and left ventricular diastolic function in patients with symptoms of myocardial ischemia with non-obstructive coronary artery disease (INOCA) by cardiovascular magnetic resonance feature-tracking. Clinical Radiology.', [notice, work])).toBe('10.1000/kong');
  });
  // Consult round 2 (Sonnet, Sol; 2026-12-11).
  it('an AMA "Published correction appears in" note is not part of the reference (JAMA 2004)', async () => {
    const ama = 'Mokdad AH, Marks JS, Stroup DF, Gerberding JL. Actual causes of death in the United States, 2000. JAMA. 2004;291(10):1238-1245. Published correction appears in JAMA. 2005;293(3):293-294.';
    expect(await found(ama, [mokdadCorrection2, mokdad])).toBe('10.1001/jama.291.10.1238');
    expect(await found(ama, [mokdadCorrection2])).toBe(null);
  });
  it('"Notice of Retraction:" is the retracted IEEE paper itself, not a notice (10.1109/iccet.2010.5485993)', async () => {
    // Crossref's own record of the paper, with IEEE's title prefix and its author fields as given.
    const paper = rec('10.1109/iccet.2010.5485993', 'Notice of Retraction: Cockroach Swarm Optimization', [{ given: '', family: 'Chen ZhaoHui' }, { given: '', family: 'Tang HaiYan' }], 2010, 4, 1);
    expect(notices.isNoticeTitle('Notice of Retraction: Cockroach Swarm Optimization')).toBe(false);
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [paper] } } });
    const o = await lib.findDOIFromReferenceDetailed('Chen, Z., & Tang, H. (2010). Cockroach swarm optimization. In 2010 2nd International Conference on Computer Engineering and Technology (Vol. 6, pp. V6-652). IEEE.');
    expect(o.rejected.map((r: any) => r.reason).join(' | ')).not.toMatch(/Notice mismatch/);
  });
  it('a work whose title opens "Retraction of" / "Withdrawal of" is not a notice (10.1055/s-0038-1652164)', () => {
    expect(notices.isNoticeTitle('Retraction Of Fibrin Clots By Cultured Endothelial Cells')).toBe(false);
    expect(notices.isNoticeTitle('Withdrawal of antiepileptic drugs in seizure-free patients')).toBe(false);
    // controls: notices stay notices
    expect(notices.isNoticeTitle('Retraction Notice: News Recommendation Systems')).toBe(true);
    expect(notices.isNoticeTitle('Retraction—Ileal-lymphoid-nodular hyperplasia, non-specific colitis, and pervasive developmental disorder in children')).toBe(true);
    expect(notices.isNoticeTitle('RETRACTED: Ileal-lymphoid-nodular hyperplasia, non-specific colitis, and pervasive developmental disorder in children')).toBe(false);
  });
  it('the rejection says why', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [mokdadCorrection] } } });
    const o = await lib.findDOIFromReferenceDetailed(MOKDAD_NLM);
    expect(o.rejected[0].reason).toMatch(/^Notice mismatch: "Correction: Actual Causes/);
    expect(o.rejected[0].titleCheck).toBe('mismatched');
  });
  it('control: a reference to the correction gets the correction', async () => {
    expect(await found('Correction: Actual causes of death in the United States, 2000. JAMA. 2005;293(3):293.', [mokdad, mokdadCorrection])).toBe('10.1001/jama.293.3.293');
  });
  it('control: a reference to the article gets the article, the erratum listed first', async () => {
    expect(await found(ROBINSON_ARTICLE, [apjErratum, apj])).toBe('10.3847/1538-4357/ab0d8d');
  });
  it('control: ordinary titles opening with Correction or Retraction are works', async () => {
    const w = rec('10.1000/w', 'Correction for attenuation in psychological measurement', [{ given: 'J.', family: 'Smith' }], 2015, 1, 1);
    expect(await found('Smith, J. (2015). Correction for attenuation in psychological measurement. Journal of Things, 3(1), 1-2.', [w])).toBe('10.1000/w');
    const r = rec('10.1000/r', 'Retraction Watch and the sociology of scientific error', [{ given: 'J.', family: 'Smith' }], 2015, 1, 1);
    expect(await found('Smith, J. (2015). Retraction Watch and the sociology of scientific error. Journal of Things, 3(1), 1-2.', [r])).toBe('10.1000/r');
  });
});

describe('a quoted title ends at its closing quote (IEEE style; consult round 1)', () => {
  const faux = {
    DOI: '10.1109/icaccs60874.2024.10717184', score: 90, title: ['Retracted: Faux Reality Detector'], type: 'proceedings-article',
    author: [{ given: 'Shakthi Kiran', family: 'R' }, { given: 'Sugumar', family: 'A' }, { given: 'Vishnuprabhu', family: 'R' }, { given: 'Sanjeeva Kumar', family: 'M' }, { given: 'Sreemathy', family: 'J' }],
    published: date(2024, 3, 14), issued: date(2024, 3, 14),
  };
  beforeEach(() => {
    axiosGetMock.mockReset();
    axiosPostMock.mockReset();
    axiosPostMock.mockRejectedValue(new Error('simple text query unavailable'));
  });
  it('the venue after the quoted title is not read as title words', async () => {
    // Entry 598 of a real institutional publication list (line breaks joined).
    expect(await found('Shakthi Kiran R., Sugumar A., Vishnuprabhu R., Sanjeeva Kumar M., Sreemathy J., "Faux Reality Detector", 10th International Conference on Advanced Computing and Communication Systems, ICACCS 2024, 2024, DOI: 10.1109/ICACCS60874.2024.10717184', [faux])).toBe('10.1109/icaccs60874.2024.10717184');
  });
  it('the comma inside the quotes (IEEE) and curly quotes end it too', async () => {
    expect(await found('R. Shakthi Kiran, A. Sugumar, R. Vishnuprabhu, M. Sanjeeva Kumar, and J. Sreemathy, "Faux Reality Detector," in Proc. 10th International Conference on Advanced Computing and Communication Systems (ICACCS), 2024, pp. 1-6.', [faux])).toBe('10.1109/icaccs60874.2024.10717184');
    expect(await found('Shakthi Kiran R., Sugumar A., Vishnuprabhu R., Sanjeeva Kumar M., Sreemathy J., “Faux Reality Detector”, 10th International Conference on Advanced Computing and Communication Systems, ICACCS 2024, 2024', [faux])).toBe('10.1109/icaccs60874.2024.10717184');
  });
  it('control: a Vancouver reference to the same record matches', async () => {
    expect(await found('Shakthi Kiran R, Sugumar A, Vishnuprabhu R, Sanjeeva Kumar M, Sreemathy J. Retracted: Faux reality detector. In: 2024 10th International Conference on Advanced Computing and Communication Systems (ICACCS). IEEE; 2024. p. 1-6.', [faux])).toBe('10.1109/icaccs60874.2024.10717184');
  });
});

describe('access dates in other languages are not publication years (consult round 1)', () => {
  const smith = (y: number) => ({ DOI: '10.1000/s', score: 90, title: ['Priming effects in the field'], author: [{ given: 'J.', family: 'Smith' }], published: date(y, 1, 1) });
  beforeEach(() => {
    axiosGetMock.mockReset();
    axiosPostMock.mockReset();
    axiosPostMock.mockRejectedValue(new Error('simple text query unavailable'));
  });
  it.each([
    'Smith J. Priming effects in the field. J Things. 2015;3:1-2. Consulté le 23 mai 2020.',
    'Smith J. Priming effects in the field. J Things. 2015;3:1-2. Abgerufen am 01.07.2020.',
    'Smith J. Priming effects in the field. J Things. 2015;3:1-2. Consultado el 3 de marzo de 2020.',
  ])('%s', async (text) => {
    expect(await found(text, [smith(2020)])).toBe(null);
  });
  it('control: the publication year still matches', async () => {
    expect(await found('Smith J. Priming effects in the field. J Things. 2015;3:1-2. Abgerufen am 01.07.2020.', [smith(2015)])).toBe('10.1000/s');
  });
});

describe('isValidReference: figure and table labels, month ranges, IEEE list numbers (consult round 1)', () => {
  it.each([
    // UCSF bibliography entries (NLM allows month ranges).
    'El-Menyar A, Mekkodathil A, Al-Thani H. Traumatic injuries in the Arab world. Cardiol Rev. 2019 Jan/Feb;27(1):14-22.',
    'De Marchis GM, Jones K. Stroke outcomes. Curr Opin Neurol. 2019 Jan-Feb;32(1):69-78.',
    '[12] A. Smith and B. Jones, "Priming effects in the field," J. Things, vol. 3, no. 1, pp. 1-2, 2015.',
  ])('%s', (text) => {
    expect(lib.isValidReference({ id: 'r', raw_text: text })).toBe(true);
  });
  it.each([
    // The CDC caption.
    'Table A. Life expectancy at birth and at age 65, by sex: United States, 2019',
    'Figure S2. Survival by group: United States, 2019',
  ])('control: %s', (text) => {
    expect(lib.isValidReference({ id: 'r', raw_text: text })).toBe(false);
  });
});
