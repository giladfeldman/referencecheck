/**
 * d-86f4ca, d-56fec6 (0.12.0): the journal is read right before the volume and page, where every
 * style writes it, instead of from a word such as "Review" or "Science" anywhere in the text.
 * The references are real ones, in the styles of the articles that cite them; those marked
 * CONSTRUCTED are not. Measured on 849 references the rules were written on (right names
 * 670 -> 820, wrong 93 -> 24) and on 553 others (right 187 -> 405, wrong 190 -> 17).
 */
import { describe, it, expect } from '@jest/globals';
import { extractJournalMetadata } from '../../src/index.js';

const journal = async (raw_text: string) => (await extractJournalMetadata({ id: 'r', raw_text } as any, false)).journal;

describe('the journal before the volume and page', () => {
  it.each([
    ['APA', 'Petty, R. E., Wegener, D. T., & Fabrigar, L. R. (1997). Attitudes and attitude change. Annual Review of Psychology, 48(1), 609–647.', 'Annual Review of Psychology'],
    ['APA, a word such as "science" in the title', 'Lakens, D. (2013). Calculating and reporting effect sizes to facilitate cumulative science: A practical primer for t-tests and ANOVAs. Frontiers in Psychology, 4, 863.', 'Frontiers in Psychology'],
    ['Academy of Management', 'Ashford, S. J. 1986. Feedback-seeking in individual adaptation: A resource perspective. Academy of Management Journal, 29: 465–487.', 'Academy of Management Journal'],
    ['Vancouver', 'Hunter JD. Matplotlib: A 2D graphics environment. Comput Sci Eng. 2007;9(3):90–95.', 'Comput Sci Eng'],
    ['Vancouver, no commas', 'Yu Y Hao S Guo S et al. Motor torque distribution strategy for different tillage modes of agricultural electric tractors. Agriculture 2022; 12(9): 1373.', 'Agriculture'],
    ['IEEE', 'G. Kresse, and D. Joubert, “From ultrasoft pseudopotentials to the projector augmented-wave method,” Physical Review B, vol. 59, no. 3, pp. 1758–1775, 1999', 'Physical Review B'],
    ['Science', 'K. Kushnir, M. Wang, P. D. Fitzgerald, K. J. Koski, L. V. Titova, Ultrafast zero-bias photocurrent in GeS nanosheets: Promise for photovoltaics. ACS Energy Lett. 2, 1429–1434 (2017).', 'ACS Energy Lett'],
    ['Nature, abbreviated words with stops', 'Ostrom, E. Polycentric systems for coping with collective action and global environmental change. Glob. Environ. Change 20, 550–557 (2010).', 'Glob. Environ. Change'],
    ['Chicago, single quotation marks', 'Fingleton, B., and J. S. L. McCombie. 1998. ‘Increasing Returns and Economic Growth: Some Evidence for Manufacturing from the European Union Regions.’ Oxford Economic Papers 50 (1): 89–105.', 'Oxford Economic Papers'],
    ['a volume alone', 'Samuel, P., Khan, M.A., Nag, S., Inagami, T., and Hussain, T. (2013). Angiotensin AT(2) receptor contributes towards gender bias in weight gain. PLoS ONE, 8.', 'PLoS ONE'],
  ])('%s', async (_style, text, want) => {
    expect(await journal(text)).toBe(want);
  });

  // Found on 4,953 more real references: a name written in dotted abbreviations kept only its last
  // words ("Environ" for "Atmos. Environ"). 156 names became right, 4 worse. A section
  // letter before the volume ("Phys. Rev. D 10") is read as part of the volume, as before.
  it.each([
    ['Rathore, A. et al. Atmos. Environ 309 (2023) 119959', 'Atmos. Environ'],
    ['Kumar, R. et al. npj Clim. Atmos. Sci. 6, 164 (2023)', 'npj Clim. Atmos. Sci'],
    ['Pesnell, W.D., Thompson, B.J., Chamberlin, P.C.: 2012, The Solar Dynamics Observatory (SDO). Sol. Phys. 275, 3. DOI. ADS.', 'Sol. Phys'],
    ['Kanishke, G., Taeyoung, L. & Murray, S. Quadrotor state estimation with imu and delayed real-time kinematic gps. IEEE Trans. Aerosp. Electron. Syst. 57, 2661–2673. (2021).', 'IEEE Trans. Aerosp. Electron. Syst'],
    ['Foot, R., Lew, H., He, X. G. & Joshi, G. C. Seesaw neutrino masses induced by a triplet of leptons. Z. Phys. C 44, 441 (1989).', 'Z. Phys'],
    ['Pati, J. C. & Salam, A. Lepton number as the fourth color. Phys. Rev. D 10, 275–289 (1974) (Erratum: Phys. Rev. D 11, 703–703 (1975)).', 'Phys. Rev'],
    ['Chen, Z. Phys. Rev. Phys. Educ. Res. 18, 010126 (2022).', 'Phys. Rev. Phys. Educ. Res'],
  ])('a dotted abbreviated name is read whole: %s', async (text, want) => {
    expect(await journal(text)).toBe(want);
  });

  it('a one-word title is not joined to the journal', async () => {
    expect(await journal('Owen MJ, Sawa A, Mortensen PB. Schizophrenia. Lancet. 2016;388(10039):86-97.')).toBe('Lancet');
  });

  // CONSTRUCTED (the first two and the erratum are the consult's own probes, 2026-12-22).
  it.each([
    ['Smith J. Does sleep improve recall? A Replication. Nature. 2020;584:321-329.', 'Nature'],
    ['Smith J. The role of sleep in memory. Editorial. Nature. 2020;584:321-329.', 'Nature'],
    ['Smith J. The role of sleep in memory. Conclusions. Nature. 2020;584:321-329.', 'Nature'],
    ['Smith J. The role of sleep in old age. Evidence From Japan. Science. 2020;584:321-329.', 'Science'],
    ['Smith J. The role of sleep. Nature. 2020;584:321-329. Erratum in: Science. 2021;370:10-11.', 'Nature'],
  ])('CONSTRUCTED: a short last sentence of the title, or an erratum\'s journal, is not the name: %s', async (text, want) => {
    expect(await journal(text)).toBe(want);
  });

  it('a book, a chapter and a proceedings paper name no journal', async () => {
    // A real reference (to 10.1787/218525261154), as a citing article prints it.
    expect(await journal('Anaiadou, K., & Claro, M. (2009). 21st century skills and competencies for new millennium learners in OECD countries (OECD education working papers, no. 41). OECD publishing. Downloaded on Jan 9, 2017.')).toBeUndefined();
    // Real works; the citation strings are CONSTRUCTED in MLA, IEEE and APA form.
    expect(await journal('Gleick, James. Chaos: Making a New Science. Penguin, 1987.')).toBeUndefined();
    expect(await journal('Kahneman, Daniel. Thinking, Fast and Slow. New York: Farrar, Straus and Giroux, 2011.')).toBeUndefined();
    expect(await journal('K. He, X. Zhang, S. Ren, and J. Sun, “Deep residual learning for image recognition,” in Proc. IEEE Conf. Comput. Vis. Pattern Recognit., 2016, pp. 770–778.')).toBeUndefined();
  });

  // v0.12.0 review, round 1. Real works; the citation strings are CONSTRUCTED in Harvard and IEEE form.
  it.each([
    ['Fehr, E. and Schmidt, K.M. (1999) ‘A Theory of Fairness, Competition, and Cooperation’, The Quarterly Journal of Economics, 114(3), pp. 817–868.', 'The Quarterly Journal of Economics'],
    ["Fehr, E. and Schmidt, K.M. (1999) 'A Theory of Fairness, Competition, and Cooperation', The Quarterly Journal of Economics, 114(3), pp. 817-868.", 'The Quarterly Journal of Economics'],
    ["Smith, J. and Jones, K. (2019) 'Stress and sleep in adults', Brain, Behavior, and Immunity, 12(3), pp. 45–67.", 'Brain, Behavior, and Immunity'],
    ["Smith, J. and Jones, K. (2019) 'Does it last?', Journal of Experimental Psychology: Learning, Memory, and Cognition, 12(3), pp. 45–67.", 'Journal of Experimental Psychology: Learning, Memory, and Cognition'],
    ["Smith, J. (2019) 'Nurses' views of teachers' work', Science, Technology, & Human Values, 12(3), pp. 45–67.", 'Science, Technology, & Human Values'],
    ['J. Smith, K. Jones, Stress and sleep in adults, Brain, Behavior, and Immunity 12 (2019) 45-67.', 'Brain, Behavior, and Immunity'],
    ['J. Smith, K. Jones, Effects of a drug on rats, Agriculture, Ecosystems and Environment 12 (1980) 3-9.', 'Agriculture, Ecosystems and Environment'],
    ['Smith, J. (2020) ‘Deep Learning for Health’, npj Digital Medicine, 3(1), pp. 17–20.', 'npj Digital Medicine'],
    ['Smith, J. (2020) ‘Deep Learning for Health,’ Digital Medicine, 3(1), pp. 17–20.', 'Digital Medicine'],
    ['S. Ren, K. He, R. Girshick and J. Sun, "Faster R-CNN: Towards Real-Time Object Detection with Region Proposal Networks," in IEEE Transactions on Pattern Analysis and Machine Intelligence, vol. 39, no. 6, pp. 1137-1149, 1 June 2017.', 'IEEE Transactions on Pattern Analysis and Machine Intelligence'],
    ['Z. Wang, A. C. Bovik, H. R. Sheikh and E. P. Simoncelli, "Image quality assessment: from error visibility to structural similarity," in IEEE Transactions on Image Processing, vol. 13, no. 4, pp. 600-612, April 2004.', 'IEEE Transactions on Image Processing'],
    ['Y. LeCun, L. Bottou, Y. Bengio and P. Haffner, "Gradient-based learning applied to document recognition," in Proceedings of the IEEE, vol. 86, no. 11, pp. 2278-2324, Nov. 1998.', 'Proceedings of the IEEE'],
  ])('a single-quoted title ends before the journal, and a name with commas stays whole: %s', async (text, want) => {
    expect(await journal(text)).toBe(want);
  });
  it.each([
    'K. He, X. Zhang, S. Ren, and J. Sun, "Deep residual learning for image recognition," in 2016 IEEE Conference on Computer Vision and Pattern Recognition (CVPR), 2016, pp. 770-778.',
    'K. He, X. Zhang, S. Ren, and J. Sun, “Deep residual learning for image recognition,” in 29th Annual IEEE Conference on Computer Vision, 2016, pp. 770–778.',
    'Smith, J. (2016) ‘Deep Learning for Images’, in 2016 IEEE Conference on Vision, vol. 1, pp. 770–778.',
    'J. Smith, "Deep learning," in Advances in Neural Information Processing Systems Conf., vol. 25, 2012, pp. 1097-1105.',
  ])('a conference named by its year or number is no journal: %s', async (text) => {
    expect(await journal(text)).toBeUndefined();
  });

  it('a long input is read in bounded time (CONSTRUCTED)', async () => {
    const t0 = Date.now();
    for (const s of ['Smith, J. (2020). A title. ' + 'A. '.repeat(5000), 'Smith, J. (2020). ' + 'Journal 12 '.repeat(5000), 'Smith, J. (2020). x' + ' '.repeat(20000) + 'y']) await journal(s);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});
