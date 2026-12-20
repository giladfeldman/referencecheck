/**
 * isValidReference, both directions (0.12.0).
 *  - d-519e24 (consult 2026-12-10 v0.7.0 round 1, Sol 11): main-text prose opening "Word, Capital"
 *    with a bracketed year was taken as a reference. CONSTRUCTED prose.
 *  - Found measuring it: real references were not taken as references (120 of 967 in the
 *    DOI-pair corpus; 0 of 967 now): a year written bare after the authors, a year as its own
 *    field after a full stop or a month, and author sections of other shapes (groups, two-word
 *    and particle surnames, initials without full stops). The REAL rows below are reference
 *    entries from that corpus (citing article's DOI named), DOI links removed.
 */
import { describe, it, expect } from '@jest/globals';
import { isValidReference } from '../../src/index.js';

const ok = (raw_text: string) => isValidReference({ raw_text } as any);

describe('main-text prose is not a reference', () => {
  it.each([
    'However, Patients improved after Smith et al. (2019) reported their first results in detail.',
    'Moreover, Participants who read the vignette (2019) rated the harm as more severe overall.',
    'Smith and Jones (2019) showed that the effect replicates in larger samples of adults.',
    'Patients improved after Smith et al. (2019). The effect was larger in older adults overall.',
  ])('CONSTRUCTED %s', (text) => {
    expect(ok(text)).toBe(false);
  });
});

describe('real references of every author and year shape are references', () => {
  it.each([
    // cited in 10.5465/annals.2018.0057 (year after the authors, Academy of Management)
    ['Lee, M. K., Kusbit, D., Metsky, E., & Dabbish, L. 2015. Working with machines: The impact of algorithmic and data-driven management on human workers. Proceedings of the 33rd Annual ACM Conference on Human Factors in Computing Systems: 1603–1612.'],
    ['Strohkorb Sebo, S., Traeger, M., Jung, M., & Scassellati, B. 2018. The Ripple effects of vulnerability: The effects of a robot’s vulnerable behavior on trust in human-robot teams. Proceedings of the 2018 ACM/IEEE International Conference on Human-Robot Interaction: 178–186.'],
    // cited in 10.1098/rsos.250908 (Royal Society: year with no full stop)
    ['Feldman G. 2017 Making sense of agency: belief in free will as a unique and important construct. Soc. Personal. Psychol. Compass 11, e12293.'],
    ['Johnson JT, Robinson MD, Mitchell EB. 2004 Inferences about the authentic self: when do actions say more than mental states? J. Personal. Soc. Psychol. 87, 615-630.'],
    // group authors (cited in 10.1525/collabra.37122, 10.1525/collabra.57785, 10.1016/j.jesp.2020.104052)
    ['Open Science Collaboration. (2015). Estimating the reproducibility of psychological science. Science, 349(6251), aac4716.'],
    ['Open Science Collaboration. (2015) Estimating the reproducibility of psychological science. Science, 349(6251), aac4716.'],
    ['Collaborative Open-science REsearch (CORE). (2020). Replications and extensions of classic findings in social psychology and judgment and decision making.'],
    ['CIFOR. (2005). Payments for environmental services: Some nuts and bolts. Center for International Forestry Research (CIFOR).'],
    ['CORE Team, & Feldman, G. (2023). Comparing charities: Psychological science factors in charitable giving.'],
    // cited in 10.1371/journal.pmed.1004323 (Vancouver)
    ['American College of Emergency Physicians. Clinical Policy for Procedural Sedation and Analgesia in the Emergency Department. Ann Emerg Med. 1998; 31:663–677.'],
    ['Garewal D, Powell S, Milan SJ, Nordmeyer J, Waikar P. Sedative techniques for endoscopic retrograde cholangiopancreatography. Cochrane Database Syst Rev. 2012.'],
    // particle and hyphenated surnames (cited in 10.1525/collabra.23443, 10.1525/collabra.32572)
    ['Kordes-de Vaal, J. H. (1996). Intention and the omission bias: Omissions perceived as nondecisions. Acta Psychologica, 93(1–3), 161–172.'],
    ['Van’t Veer, A. E., & Giner-Sorolla, R. (2016). Pre-registration in social psychology—A discussion and suggested template. Journal of Experimental Social Psychology, 67, 2–12.'],
    // initials without full stops joined by "and" (cited in 10.1017/S0007123424000024)
    ['Baccini L and Sattler T (2021) Austerity, Economic Vulnerability, and Populism; Unpublished Manuscript, Available from SSRN'],
    // IEEE, month and year (cited in 10.1109/ACCESS.2025.3645087)
    ['[3] P. Castagno, S. Pernice, G. Ghetti, M. Povero, L. Pradelli, D. Paolotti, G. Balbo, M. Sereno, and M. Beccuti, ‘‘A computational framework for modeling and studying pertussis epidemiology and vaccination,’’ BMC Bioinf., vol. 21, no. S8, p. 344, Sep. 2020.'],
  ])('REAL %s', (text) => {
    expect(ok(text)).toBe(true);
  });
});
