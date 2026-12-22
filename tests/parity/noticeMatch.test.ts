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
  // Consult round 3 (Sol; 2026-12-11): notices told only by Crossref's update-to, with real metadata.
  const upd = (r: any, DOI: string) => ({ ...r, 'update-to': [{ DOI, type: 'retraction', label: 'Retraction' }] });
  const qian = [{ given: 'Yi-Ping', family: 'Qian' }, { given: 'Yu-Jun', family: 'Cai' }, { given: 'Gui-Juan', family: 'Fan' }, { given: 'Qing-Yi', family: 'Wei' }];
  const acs = rec('10.1021/jm8015415', 'Antioxidant-Based Lead Discovery for Cancer Chemoprevention: The Case of Resveratrol', qian, 2009, 4, 2);
  const acsW = upd(rec('10.1021/jm901413p', 'Withdrawal of Antioxidant-Based Lead Discovery for Cancer Chemoprevention: The Case of Resveratrol', qian, 2009, 10, 15), '10.1021/jm8015415');
  const schulz = [{ given: 'Jörg B.', family: 'Schulz' }, { given: 'Björn H.', family: 'Falkenburger' }];
  const sArt = rec('10.1007/s00441-004-0954-y', 'Neuronal pathology in Parkinson’s disease', schulz, 2004, 9, 8);
  const sRet = upd(rec('10.1007/s00441-005-1081-0', 'Neuronal pathology in Parkinson’s disease', [schulz[0]], 2005, 3, 1), '10.1007/s00441-004-0954-y');
  const wei = [{ given: 'Ping', family: 'Wei' }, { given: 'Jia-Wei', family: 'Yang' }, { given: 'Hai-Wen', family: 'Lu' }, { given: 'Bei', family: 'Mao' }];
  const MT = 'Combined inhaled corticosteroid and long-acting β2-adrenergic agonist therapy for noncystic fibrosis bronchiectasis with airflow limitation';
  const mArt = rec('10.1097/md.0000000000005116', MT, wei, 2016, 10, 1);
  const mRet = upd(rec('10.1097/md.0000000000006039', MT, [], 2017, 1, 1), '10.1097/md.0000000000005116');
  it('a withdrawal titled "Withdrawal of <title>" is not returned for the article (ACS 2009)', async () => {
    const ref = 'Qian YP, Cai YJ, Fan GJ, Wei QY, Yang J, Zheng LF, Li XZ, Fang JG, Zhou B. Antioxidant-based lead discovery for cancer chemoprevention: the case of resveratrol. J Med Chem. 2009 Apr 9;52(7):1963-74.';
    expect(await found(ref, [acsW, acs])).toBe('10.1021/jm8015415');
  });
  it('a retraction repeating its article title is not returned for the article (Schulz 2004, NLM)', async () => {
    const ref = 'Schulz JB, Falkenburger BH. Neuronal pathology in Parkinson’s disease. Cell Tissue Res. 2004 Oct;318(1):135-47. Retraction in: Schulz JB. Cell Tissue Res. 2005 Apr;320(1):211.';
    expect(await found(ref, [sRet, sArt])).toBe('10.1007/s00441-004-0954-y');
  });
  it('the retraction\'s own NLM reference ("Retraction of: ...") is not given the article', async () => {
    const ref = 'Schulz JB. Neuronal pathology in Parkinson’s disease. Cell Tissue Res. 2005 Apr;320(1):211. Retraction of: Schulz JB, Falkenburger BH. Cell Tissue Res. 2004 Oct;318(1):135-47.';
    expect(await found(ref, [sArt, sRet])).toBe('10.1007/s00441-005-1081-0');
  });
  it('a retraction with no authors and the article title is not returned for the article (Medicine 2016)', async () => {
    const ref = `Wei P, Yang JW, Lu HW, et al. ${MT}. Medicine (Baltimore) 2016;95:e5116.`;
    expect(await found(ref, [mRet, mArt])).toBe('10.1097/md.0000000000005116');
  });
  const cao = [{ given: 'Junhua', family: 'Cao' }, { given: 'Qi', family: 'An' }, { given: 'Lei', family: 'Wang' }];
  const spArt = rec('10.3892/ol.2017.7467', 'Pediatric sarcomas (Review)', cao, 2017, 11, 21);
  const spRet = upd(rec('10.3892/ol.2018.7943', '[Retracted] Pediatric sarcomas (Review)', cao, 2018, 2, 2), '10.3892/ol.2017.7467');
  it('a notice titled "[Retracted] <title>" still matches its own reference, and not the article\'s (Spandidos 2018)', async () => {
    const own = 'Cao J, An Q, Wang L. [Retracted] Pediatric sarcomas (Review). Oncol Lett. 2018.';
    expect(await found(own, [spRet])).toBe('10.3892/ol.2018.7943');
    const art = 'Cao J, An Q, Wang L. Pediatric sarcomas (Review). Oncol Lett. 2018;15:23-30.';
    expect(await found(art, [spRet, spArt])).toBe('10.3892/ol.2017.7467');
  });
  it('an update-to naming the record itself does not make it a notice (IEEE)', async () => {
    const paper = upd(rec('10.1109/iccet.2010.5485993', 'Notice of Retraction: Cockroach Swarm Optimization', [{ given: '', family: 'Chen ZhaoHui' }], 2010, 4, 1), '10.1109/iccet.2010.5485993');
    expect(notices.recordIsNotice(paper)).toBe(false);
    expect(notices.recordIsNotice(acsW)).toBe(true);
    expect(notices.recordIsNotice({ ...acs, 'update-to': [{ DOI: '10.1000/x', type: 'correction' }] })).toBe(false);
  });
  it('a bracketed AMA note between title and journal is dropped, the journal kept', () => {
    expect(notices.withoutLinkedNotes('Mokdad AH, Marks JS, Stroup DF, Gerberding JL. Actual causes of death in the United States, 2000 [published correction appears in JAMA. 2005;293(3):293-294]. JAMA. 2004;291(10):1238-1245.'))
      .toBe('Mokdad AH, Marks JS, Stroup DF, Gerberding JL. Actual causes of death in the United States, 2000. JAMA. 2004;291(10):1238-1245.');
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

describe('notices: consult round 4 (real records and citations)', () => {
  const upd = (r: any, DOI: string, type = 'retraction') => ({ ...r, 'update-to': [{ DOI, type, label: type }] });
  it('a bracketed translated title opening "Retraction of" is not a notice (PubMed 3390581)', () => {
    expect(notices.referenceIsNotice('[Retraction of processes of remaining cells of the leech nervous system caused by neuron destruction]. 1988.')).toBe(false);
    expect(notices.referenceIsNotice('Wakefield AJ, et al. Ileal-lymphoid-nodular hyperplasia. Lancet. 2010;375(9713):445 (Retraction of 351, 637, 1998).')).toBe(true);
  });
  it('a bracketed translated title opening "Correction in article by" is kept (10.1016/j.recesp.2020.09.041)', () => {
    const ref = '[Correction in article by Bonanad et al. "Coronavirus: the geriatric emergency of 2020"]. Rev Esp Cardiol (Engl Ed). 2021 Feb;74(2):205-206.';
    expect(notices.withoutLinkedNotes(ref)).toContain('Correction in article by Bonanad');
  });
  const fc = [{ given: 'Ferric C.', family: 'Fang' }, { given: 'Arturo', family: 'Casadevall' }];
  const mArt = rec('10.1128/mbio.00422-16', 'Research Funding: the Case for a Modified Lottery', fc, 2016, 5, 4);
  const mErr = upd(rec('10.1128/mbio.00694-16', 'Erratum for Fang and Casadevall, Research Funding: the Case for a Modified Lottery', fc, 2016, 7, 6), '10.1128/mbio.00422-16', 'correction');
  it('an "Erratum for <authors>, <title>" erratum matches its own citation and not the article\'s (mBio 2016)', async () => {
    const own = 'Fang FC, Casadevall A. 2016. Erratum for Fang and Casadevall, Research funding: the case for a modified lottery. mBio 7:e00694-16.';
    expect(await found(own, [mArt, mErr])).toBe('10.1128/mbio.00694-16');
    const art = 'Fang FC, Casadevall A. 2016. Research funding: the case for a modified lottery. mBio 7:e00422-16.';
    expect(await found(art, [mErr, mArt])).toBe('10.1128/mbio.00422-16');
  });
  const mdk = [{ given: 'Mandeep R.', family: 'Mehra' }, { given: 'Sapan S.', family: 'Desai' }, { given: 'SreyRam', family: 'Kuy' }];
  const nArt = rec('10.1056/nejmoa2007621', 'RETRACTED: Cardiovascular Disease, Drug Therapy, and Mortality in Covid-19', mdk, 2020, 6, 18);
  const nRet = upd(rec('10.1056/nejmc2021225', 'Retraction: Cardiovascular Disease, Drug Therapy, and Mortality in Covid-19. N Engl J Med. DOI: 10.1056/NEJMoa2007621.', mdk, 2020, 6, 25), '10.1056/nejmoa2007621');
  it('"(retracted)" after an article title does not make the retraction notice a match (NEJM 2020, Turabian)', async () => {
    const ref = 'Mehra, Mandeep R., Sapan S. Desai, SreyRam Kuy, et al. "Cardiovascular Disease, Drug Therapy, and Mortality in Covid-19 (retracted)." New England Journal of Medicine 382, no. 25 (2020): e102.';
    expect(await found(ref, [nRet])).toBeNull();
  });
  it('an article title holding "retractor" is not a reference to the retraction notice (Paediatr Anaesth 2015)', () => {
    const notice = upd({ DOI: '10.1111/pan.13304', title: ['Retraction'], author: [], issued: { 'date-parts': [[2017, 12, 28]] } }, '10.1111/pan.12656');
    const ref = 'Nakayama R, Mihara T, Miyamoto Y, Ka K. The association of hypotension with the insertion of an abdominal retractor during lower abdominal surgery in pediatric patients: a retrospective observational study. Paediatr Anaesth. 2015;25(8):824-8.';
    expect(notices.noticeMismatch(ref, notice)).toBe(true);
  });
});

describe('notices: consult round 5 (real records and citations)', () => {
  it('"Correctional" in a journal name is not the word "correction" (Rowell-Cunsolo 2020 against its 2023 correction)', () => {
    const correction = {
      DOI: '10.1089/jchc.2022.29022.correx', author: [], issued: { 'date-parts': [[2023, 4, 1]] },
      title: ['<i>Correction to:</i> Improving Medication Adherence Among Drug-Using HIV-Infected Formerly Incarcerated Individuals: A Pilot Test of Two Interventions, by Rowell-Cunsolo et al. <i>J Correct Health Care</i> (2020). 26(1), 42–54. doi: 10.1177/1078345819897634'],
    };
    const ref = 'Rowell-Cunsolo, T. L., Hong, H. K., Mkuu, R., & Britton, A. (2020). Improving medication adherence among drug-using HIV-infected formerly incarcerated individuals: A pilot test of two interventions. Journal of Correctional Health Care, 26(1), 42–54.';
    expect(notices.noticeMismatch(ref, correction)).toBe(true);
  });
  it('the ICMJE "[retraction of Garey CE, ...]" entry is a reference to the notice (1997 Uniform Requirements, example 13)', () => {
    const ref = 'Garey CE, Schwarzman AL, Rise ML, Seyfried TN. Ceruloplasmin gene defect associated with epilepsy in EL mice [retraction of Garey CE, Schwarzman AL, Rise ML, Seyfried TN. In: Nat Genet 1994;6:426-31]. Nat Genet 1995;11:104.';
    expect(notices.referenceIsNotice(ref)).toBe(true);
    expect(notices.referenceIsNotice('[Retraction of processes of remaining cells of the leech nervous system caused by neuron destruction]. 1988.')).toBe(false);
  });
  it('a physics "[Erratum: <journal> (year)]" note is not part of the reference (EPJ C 2024, ref. 52)', () => {
    const ref = "M. Bañados, P.G. Ferreira, Eddington's theory of gravity and its progeny. Phys. Rev. Lett. 105, 011101 (2010). [Erratum: Phys. Rev. Lett. 113, 119901 (2014)]";
    const kept = notices.withoutLinkedNotes(ref);
    expect(kept).toContain('(2010)');
    expect(kept).not.toContain('2014');
    expect(notices.withoutLinkedNotes('[Correction in article by Bonanad et al. "Coronavirus"]. Rev Esp Cardiol. 2021;74:205-206.')).toContain('Correction in article');
  });
});

describe('notices: consult round 6 (real records and citations)', () => {
  const yaf = [{ given: 'Abolfazl', family: 'Younesi' }, { given: 'Mohsen', family: 'Ansari' }, { given: 'Mohammadamin', family: 'Fazli' }, { given: 'Alireza', family: 'Ejlali' }];
  const T = 'A Comprehensive Survey of Convolutions in Deep Learning: Applications, Challenges, and Future Trends';
  const iArt = rec('10.1109/access.2024.3376441', T, yaf, 2024, 1, 1);
  const iCor = rec('10.1109/access.2024.3430149', `Corrections to “${T}”`, yaf, 2024, 1, 1);
  it('IEEE "Corrections to ..." is a notice: not returned for the article, returned for its own citation (IEEE Access 2024)', async () => {
    const art = `A. Younesi, M. Ansari, M. Fazli, A. Ejlali, M. Shafique, and J. Henkel, "${T}," IEEE Access, vol. 12, pp. 41180–41218, 2024.`;
    expect(await found(art, [iCor, iArt])).toBe('10.1109/access.2024.3376441');
    const own = `A. Younesi, M. Ansari, M. Fazli, A. Ejlali, M. Shafique, and J. Henkel, "Corrections to “${T}”," IEEE Access, vol. 12, p. 112180, 2024.`;
    expect(await found(own, [iArt, iCor])).toBe('10.1109/access.2024.3430149');
  });
  it('a closing physics ". Erratum: <journal> <vol>, <page> (<year>)" note is not part of the reference (EPJ C 2022, ref. 13)', () => {
    const ref = "M. Bañados, P.G. Ferreira, Eddington's theory of gravity and its progeny. Phys. Rev. Lett. 105, 011101 (2010). Erratum: Phys. Rev. Lett. 113, 119901 (2014)";
    expect(notices.withoutLinkedNotes(ref)).not.toContain('2014');
    expect(notices.referenceIsNotice(ref)).toBe(false);
    // The erratum's own reference keeps its title.
    const own = "M. Bañados, P.G. Ferreira, Erratum: Eddington's theory of gravity and its progeny, Phys. Rev. Lett. 113, 119901 (2014)";
    expect(notices.withoutLinkedNotes(own)).toContain('Erratum: Eddington');
  });
});

describe('notices: consult round 7 (real records and citations)', () => {
  it('Wegner\'s "Corrections to Scaling Laws" (Phys Rev B 1972) is an article, not a notice', async () => {
    const w = rec('10.1103/physrevb.5.4529', 'Corrections to Scaling Laws', [{ given: 'Franz J.', family: 'Wegner' }], 1972, 6, 1);
    expect(notices.recordIsNotice(w)).toBe(false);
    const ref = 'Wegner, F. J. (1972). Corrections to scaling laws. Physical Review B, 5(11), 4529–4536.';
    expect(notices.referenceIsNotice(ref)).toBe(false);
    expect(await found(ref, [w])).toBe('10.1103/physrevb.5.4529');
  });
  it('closing physics errata in other orders are linked notes (PNAS "Erratum- ibid.", EPJ C PDF "Erratum: <journal> <vol> (<year>) <page>")', () => {
    const pnas = 'T. Mora, C.M. Will, Post-Newtonian diagnostic of quasiequilibrium binary configurations of compact objects. Phys Rev D 69:104021 (2004). Erratum- ibid. 71:129901(2005).';
    expect(notices.withoutLinkedNotes(pnas)).not.toContain('2005');
    const epj = "M. Bañados, P.G. Ferreira, Eddington's theory of gravity and its progeny. Phys. Rev. Lett. 105, 011101 (2010). Erratum: Phys. Rev. Lett. 113 (2014) 119901.";
    expect(notices.withoutLinkedNotes(epj)).not.toContain('2014');
    expect(notices.referenceIsNotice(epj)).toBe(false);
  });
});

describe('notices: consult round 8 (real records and citations)', () => {
  it('an erratum titled just "Erratum" keeps its own citation (Nature 381, 562, 1996)', async () => {
    const ref = 'WYSESSION, M. Erratum. Nature 381, 562 (1996).';
    expect(notices.withoutLinkedNotes(ref)).toBe(ref);
    expect(notices.referenceIsNotice(ref)).toBe(true);
  });
  it('the same erratum cited year first keeps its citation: a bracketed year before "Erratum" cites nothing (round 9)', async () => {
    for (const ref of ['Wysession M (1996). Erratum. Nature 381, 562 (1996).', 'Wysession, M. (1996). Erratum. Nature, 381, 562.']) {
      expect(notices.withoutLinkedNotes(ref)).toBe(ref);
      expect(notices.referenceIsNotice(ref)).toBe(true);
    }
  });
  it('plural "Corrections to:" / "Corrections to :" are notices (Springer 2018, an IEEE citation export)', () => {
    expect(notices.isNoticeTitle('Corrections to: Enhanced lincomycin production by co‑overexpression of <i>metK1</i> and <i>metK2</i> in <i>Streptomyces lincolnensis</i>')).toBe(true);
    expect(notices.referenceIsNotice('Alanazi F, Bilal M, Armghan A. Corrections to :A Metaheuristic Approach Based Feasibility Assessment and Design of Solar, Wind, and Grid Powered Charging of Electric Vehicles. IEEE Access. 2026;14:126199.')).toBe(true);
    expect(notices.isNoticeTitle('Corrections to Scaling Laws')).toBe(false);
  });
  it('the 0.2.x year pick does not read an erratum note (Bañados and Ferreira 2010, erratum 2014)', async () => {
    const years: any = await import('../../src/util/years.js');
    expect(years.referenceYears("M. Bañados and P. G. Ferreira, Eddington's theory of gravity and its progeny, Phys. Rev. Lett. 105, 011101, 2010. Erratum: Phys. Rev. Lett. 113, 119901 (2014).")).toEqual([2010]);
    expect(years.referenceYears("M. Bañados and P. G. Ferreira, Eddington's theory of gravity and its progeny, Phys. Rev. Lett. 105, 011101, 2010 [Erratum: Phys. Rev. Lett. 113, 119901 (2014)].")).toEqual([2010]);
  });
});

describe('notices: consult round 9 (real records and citations)', () => {
  it('"Corrections:" opening a journal or book title is a work (Corrections: Policy, Practice and Research; Stohr and Walsh textbook)', async () => {
    expect(notices.isNoticeTitle('Corrections: From Research, to Policy, to Practice')).toBe(false);
    const ref = 'McNeeley, S. (2023). Racial disparities in use of force against incarcerated people. Corrections: Policy, Practice and Research, 8(5), 435-454.';
    expect(notices.referenceIsNotice(ref)).toBe(false);
    const art = rec('10.1080/23774657.2021.1900757', 'Racial disparities in use of force against incarcerated people', [{ given: 'Susan', family: 'McNeeley' }], 2023, 1, 1);
    expect(notices.noticeMismatch(ref, art)).toBe(false);
  });
  it('an erratum note after the page with no period, in brackets, with "no." (EPJ C 2018, ref. 15) is not part of the reference', () => {
    const ref = "M. Bañados and P. G. Ferreira, Phys. Rev. Lett. 105 (2010) 011101 Erratum: [Phys. Rev. Lett. 113 (2014) no.11, 119901]";
    expect(notices.withoutLinkedNotes(ref)).toBe('M. Bañados and P. G. Ferreira, Phys. Rev. Lett. 105 (2010) 011101');
    expect(notices.referenceIsNotice(ref)).toBe(false);
  });
});

describe('notices: consult round 10 (real records and citations)', () => {
  const upd = (r: any, doi: string, type = 'correction') => ({ ...r, 'update-to': [{ DOI: doi, type }] });
  it('a "Corrections: <title>" record with a correction update-to is a notice, so the article lookup returns the article (Wiley IJRNC)', async () => {
    const zt = [{ given: 'Yao', family: 'Zhang' }, { given: 'Shengjing', family: 'Tang' }, { given: 'Jie', family: 'Guo' }];
    const T = 'Adaptive terminal angle constraint interception against maneuvering targets with fast fixed-time convergence';
    const art = rec('10.1002/rnc.4067', T, zt, 2018, 3, 1);
    const cor = upd(rec('10.1002/rnc.4799', `Corrections: ${T}`, [{ given: 'Yao', family: 'Zhang' }], 2019, 10, 30), '10.1002/rnc.4067');
    expect(notices.recordIsNotice(cor)).toBe(true);
    const ref = `Zhang Y, Tang S, Guo J. ${T}. Int J Robust Nonlinear Control. 2018;28(8):2996-3014.`;
    expect(await found(ref, [cor, art])).toBe('10.1002/rnc.4067');
  });
  it('bare "Corrections" with an update-to is a notice (Nature 2015, Hepatology 2019); without one it is not (a textbook)', () => {
    expect(notices.recordIsNotice(upd(rec('10.1038/525439a', 'Corrections', [], 2015, 9, 1), '10.1038/525289a'))).toBe(true);
    expect(notices.recordIsNotice(upd(rec('10.1002/hep.31021', 'Corrections', [], 2019, 11, 15), '10.1002/hep.30228'))).toBe(true);
    expect(notices.recordIsNotice(upd(rec('10.1378/chest.141.6.1645', 'Corrections to Table Title and Text: Perioperative Management of Antithrombotic Therapy', [], 2012, 6, 1), '10.1378/chest.11-2296', 'erratum'))).toBe(true);
    expect(notices.recordIsNotice({ ...rec('x', 'Corrections: From Research, to Policy, to Practice', [], 2012, 1, 1), type: 'book' })).toBe(false);
    expect(notices.isNoticeTitle('Corrections to Clayton et al.')).toBe(true);
  });
  it('a sub-entry "(b) Erratum (1997) ..." keeps its citation (Fournier and Boroukhovskaia 2004, ref. 11)', () => {
    const ref = '(a) Perdew JP, Burke K, Ernzerhof M (1996) Phys Rev Lett 77: 3865; (b) Erratum (1997) Phys Rev Lett 78: 1396';
    expect(notices.withoutLinkedNotes(ref)).toBe(ref);
  });
});

describe('notices: consult round 11 (real records and citations)', () => {
  it('a grouped "(a) article; (b) Erratum ..." reference is a reference to the article in (a) (Fournier and Boroukhovskaia 2004, ref. 11)', () => {
    const ref = '(a) Perdew JP, Burke K, Ernzerhof M (1996) Phys Rev Lett 77: 3865; (b) Erratum (1997) Phys Rev Lett 78: 1396';
    expect(notices.referenceIsNotice(ref)).toBe(false);
    const art = rec('10.1103/physrevlett.77.3865', 'Generalized Gradient Approximation Made Simple', [{ given: 'John P.', family: 'Perdew' }, { given: 'Kieron', family: 'Burke' }, { given: 'Matthias', family: 'Ernzerhof' }], 1996, 10, 28);
    expect(notices.noticeMismatch(ref, art)).toBe(false);
  });
});

describe('notices: consult round 12 (a sub-entry label before a notice)', () => {
  it('reads "(a) Erratum: ..." as citing a notice, as it reads the same reference without the label', () => {
    expect(notices.referenceIsNotice('Erratum: Phys. Rev. Lett. 78, 1396 (1997)')).toBe(true);
    expect(notices.referenceIsNotice('(a) Erratum: Phys. Rev. Lett. 78, 1396 (1997)')).toBe(true);
  });
  it('still reads a labelled article with a (b) erratum as citing the article', () => {
    expect(notices.referenceIsNotice('(a) Perdew JP, Burke K, Ernzerhof M (1996) Phys Rev Lett 77: 3865; (b) Erratum (1997) Phys Rev Lett 78: 1396')).toBe(false);
  });
});

describe('notices: physics references (real, Crossref deposits of Eur. Phys. J. C and JHEP articles)', () => {
  it.each([
    'M. Gomes, T. Mariz, J.R. Nascimento, A.Y. Petrov, J.M. Queiruga, A.J. da Silva, Phys. Rev. D 92(6), 065028 (2015). Erratum: [Phys. Rev. D 92, no. 12, 129902 (2015)] \n                    arXiv:1504.04506\n                    \n                   [hep-th]',
    'J. Beltran Jimenez, L. Heisenberg, G. J. Olmo, D. Rubiera-Garcia, JCAP 1710(10), 029 (2017). Erratum: [JCAP 1808, no. 08, E01 (2018)] arXiv:1707.08953 [hep-th]',
    'N. J. Poplawski, Phys. Lett. B 690, 73 (2010) Erratum: [Phys. Lett. B 727, 575 (2013)]. arXiv:0910.1181 [gr-qc]',
    'N.J. Poplaswski, Phys. Lett. B 694, 181 (2010) Erratum: [Phys. Lett. B 701, 672 (2011)]. arXiv:1007.0587 [astro-ph.CO]',
    'T. Clifton, J.D. Barrow, Phys. Rev. D 72(10), 103005 (2005) Erratum: Phys. Rev. D 72, 103005 (2005) Erratum: [Phys. Rev. D 90, 029902 (2014) [arXiv:gr-qc/0509059]',
  ])('an arXiv id after the erratum leaves it a note: %s', (ref) => {
    expect(notices.referenceIsNotice(ref)).toBe(false);
    expect(notices.withoutLinkedNotes(ref)).not.toMatch(/Erratum/);
  });
  it('"correction to" running on after a formula\'s bracket is the title, not a notice (10.1016/0550-3213(94)90592-4)', () => {
    expect(notices.referenceIsNotice('B.A. Kniehl and M. Spira, Two loop O(α s G F m 2 t) correction to the H → b decay rate, Nucl. Phys. B 432 (1994) 39 [hep-ph/9410319] [INSPIRE].')).toBe(false);
    expect(notices.referenceIsNotice('Smith, J. (2020) correction to: Sleep and memory. Sleep, 43, 1.')).toBe(true); // CONSTRUCTED: lower case after the year
  });
});

describe('notices: long inputs are read in bounded time (CONSTRUCTED)', () => {
  it.each([['a run of spaces', ' '.repeat(40000) + 'x'], ['many errata', '1 Erratum: '.repeat(4000)]])('%s', (_name, text) => {
    const start = Date.now();
    notices.referenceIsNotice(text);
    expect(Date.now() - start).toBeLessThan(3000);
  });
});
