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

describe('real physics references are references (Crossref deposits of Eur. Phys. J. C and JHEP articles)', () => {
  it.each([
    'A. Van Proeyen, Tools for supersymmetry, Ann. U. Craiova Phys. 9 (1999) 1 [hep-th/9910030] [INSPIRE].',
    'W.D. van Suijlekom, Perturbations and operator trace functions. J. Funct. Anal. 260, 2483–2496 (2011)',
    'I. Cortes Maldonado, A. Fernandez Tellez, G. Tavares-Velasco, J. Phys. 39, 015003 (2012).',
    'J Beltran Jimenez, L. Heisenberg, G.J. Olmo, JCAP 1506, 026 (2015). arXiv:1504.00295 [gr-qc]',
    'S. Weinberg, Gravitation and Cosmology: Principles and Applications of the General Theory of Relativity (Wiley, New York, 1972)',
    'FCC collaboration, A. Abada et al., FCC physics opportunities: Future Circular Collider conceptual design report volume 1, Eur. Phys. J. C 79 (2019) 474.',
    'Particle Data Group collaboration, Review of particle physics, PTEP 2022 (2022) 083C01 [INSPIRE].',
    'CMS Collaboration, Search for single production of a vector-like T quark decaying to a Z boson and a top quark in proton–proton collisions, Phys. Lett. B 781, 574 (2018)',
    'S. Choi, J. Kim, S. Kim and J. Nahmgoong, Large AdS black holes from QFT, arXiv:1810.12067 [INSPIRE].',
    'HPQCD and UKQCD collaborations, Highly improved staggered quarks on the lattice, with applications to charm physics, Phys. Rev. D 75 (2007) 054502 [hep-lat/0610092] [INSPIRE].',
    'ATLAS, CDF, CMS, and D0 collaborations, First combination of Tevatron and LHC measurements of the top-quark mass, arXiv:1403.4427 [INSPIRE].',
    'G. ’t Hooft and M.J.G. Veltman, One loop divergencies in the theory of gravitation, Ann. Inst. H. Poincare Phys. Theor. A 20 (1974) 69 [INSPIRE].',
    'N. Abgrall et al. (NA61/SHINE Collaboration), Phys. Rev. C 84, 034604 (2011). https://doi.org/10.1103/PhysRevC.84.034604',
    'J. Alimena et. al., Searching for long-lived particles beyond the Standard Model at the Large Hadron Collider. arXiv:1903.04497',
    // a plain list number, as the entry stands in the article (10.1001/jamanetworkopen.2023.39337, 10.1038/s41598-023-50401-z)
    '16. White H. A heteroskedasticity-consistent covariance matrix estimator and a direct test for heteroskedasticity. Econometrica. 1980;48(4):817-838.',
    '1. Cormier, J. N. & Pollock, R. E. Soft tissue sarcomas. CA Cancer J. Clin. 54(2), 34 (2004).',
    'W. Jaco and J.H. Rubinstein, Layered-triangulations of 3-manifolds, math/0603601.',
  ])('%s', (text) => {
    expect(ok(text)).toBe(true);
  });
  it.each([
    'The ATLAS collaboration, whose results we discuss below, reported an excess (2012) in this channel.',
    '3. Participants completed the survey (2019) and were then paid for their time in full.',
    // real sentence shape, 10.1017/s1930297500003193
    'In the 1980s, researchers began to assess self-evaluations in relation to peers (Weinstein, 1980, 1983).',
    'In the 1980s, researchers began to assess self-evaluations in relation to peers (Weinstein, Klein, & Lyon, 1983).',
    'A Swedish Registry, opened in the spring (2019), gave the same answer for older adults.',
    'The data and code are available at https://doi.org/10.17605/osf.io/abcde for all of the studies.',
    'A preprint of the first study was posted as arXiv:1810.12067 before the data were collected.',
  ])('CONSTRUCTED prose stays prose: %s', (text) => {
    expect(ok(text)).toBe(false);
  });
});
