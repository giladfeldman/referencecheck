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

  it('a one-word title is not joined to the journal', async () => {
    expect(await journal('Owen MJ, Sawa A, Mortensen PB. Schizophrenia. Lancet. 2016;388(10039):86-97.')).toBe('Lancet');
  });

  it('a book, a chapter and a proceedings paper name no journal', async () => {
    // Real works; the citation strings are CONSTRUCTED in MLA, IEEE and APA form.
    expect(await journal('Gleick, James. Chaos: Making a New Science. Penguin, 1987.')).toBeUndefined();
    expect(await journal('Kahneman, Daniel. Thinking, Fast and Slow. New York: Farrar, Straus and Giroux, 2011.')).toBeUndefined();
    expect(await journal('K. He, X. Zhang, S. Ren, and J. Sun, “Deep residual learning for image recognition,” in Proc. IEEE Conf. Comput. Vis. Pattern Recognit., 2016, pp. 770–778.')).toBeUndefined();
  });

  it('a long input is read in bounded time (CONSTRUCTED)', async () => {
    const t0 = Date.now();
    for (const s of ['Smith, J. (2020). A title. ' + 'A. '.repeat(5000), 'Smith, J. (2020). ' + 'Journal 12 '.repeat(5000), 'Smith, J. (2020). x' + ' '.repeat(20000) + 'y']) await journal(s);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});
