/**
 * d-b583a3 (review v0.11.0, extractor gate R2): every reason a reference that names a preprint is
 * not flagged published_version_of_cited_preprint is counted in DoiSearchOutcome
 * .citedPreprintNotFlagged. Real references and records from tests/parity/batch6citedPreprint.test.ts
 * and the DOI-pair corpus; the titleNotRead case is CONSTRUCTED (no real one at hand).
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const look = async (text: string, record: any) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [record] } } });
  const o = await lib.findDOIFromReferenceDetailed(text);
  return { doi: o.result?.doi?.toLowerCase() ?? null, flagged: (o.flags ?? []).some((f: any) => f.code === 'published_version_of_cited_preprint'), n: o.citedPreprintNotFlagged };
};
const PRL: [string, any] = ["K. Choi, D. Lee, J. Bonitati, Z. Qian, J. Watkins, Rodeo algorithm for quantum computing. Phys. Rev. Lett. 127(4), 040505 (2021). https://doi.org/10.1103/PhysRevLett.127.040505. arXiv:2009.04092 [quant-ph]", {"DOI": "10.1103/physrevlett.127.040505", "type": "journal-article", "title": ["Rodeo Algorithm for Quantum Computing"], "author": [{"family": "Choi", "given": "Kenneth"}, {"family": "Lee", "given": "Dean"}, {"family": "Bonitati", "given": "Joey"}, {"family": "Qian", "given": "Zhengrong"}, {"family": "Watkins", "given": "Jacob"}], "published": {"date-parts": [[2021, 7, 23]]}, "container-title": ["Physical Review Letters"], "score": 90}];
const SSRN: [string, any] = ["Stubben, S., and K. Welch. 2019. Are Secondhand Internal Whistleblowing Reports Credible? (October 29, 2019). Available at SSRN: https://ssrn.com/abstract=3477551 or https://doi.org/10.2139/ssrn.3477551.", {"DOI": "10.2139/ssrn.3477551", "type": "journal-article", "title": ["Are Secondhand Internal Whistleblowing Reports Credible?"], "author": [{"family": "Stubben", "given": "Stephen"}, {"family": "Welch", "given": "Kyle"}], "published": {"date-parts": [[2019]]}, "container-title": ["SSRN Electronic Journal"], "score": 90}];
const SCI: [string, any] = ["Beltagy, I., Lo, K. & Cohan, A. Scibert: A pretrained language model for scientific text. arXiv preprint arXiv:1903.10676 (2019).", {"DOI": "10.18653/v1/d19-1371", "type": "proceedings-article", "title": ["SciBERT: A Pretrained Language Model for Scientific Text"], "author": [{"family": "Beltagy", "given": "Iz"}, {"family": "Lo", "given": "Kyle"}, {"family": "Cohan", "given": "Arman"}], "published": {"date-parts": [[2019]]}, "container-title": ["Proceedings of the 2019 Conference on Empirical Methods in Natural Language Processing and the 9th International Joint Conference on Natural Language Processing (EMNLP-IJCNLP)"], "score": 90}];
const SCI_RECORD = SCI[1];
const only = (key: string) => ({ recordIsPreprint: 0, recordOnPreprintPrefix: 0, titleNotRead: 0, venueNamed: 0, [key]: 1 });

describe('a reference naming a preprint, not flagged: the reason is counted', () => {
  it('real venueNamed: the Physical Review Letters reference that adds its arXiv number (10.1103/PhysRevLett.127.040505)', async () => {
    const r = await look(...PRL);
    expect(r.doi).toBe('10.1103/physrevlett.127.040505');
    expect(r.flagged).toBe(false);
    expect(r.n).toEqual(only('venueNamed'));
  });
  it('real recordOnPreprintPrefix: the SSRN record typed journal-article (10.2139/ssrn.3477551)', async () => {
    const r = await look(...SSRN);
    expect(r.doi).toBe('10.2139/ssrn.3477551');
    expect(r.flagged).toBe(false);
    expect(r.n).toEqual(only('recordOnPreprintPrefix'));
  });
  it('real recordIsPreprint: a PsyArXiv reference matched to its own preprint record (10.31234/osf.io/mpvu8)', async () => {
    const r = await look('Skagerlund, K., Forsblad, M., Slovic, P., & Västfjäll, D. (2019). The affect heuristic and risk perception—Stability across elicitation methods and individual cognitive abilities. PsyArXiv [Preprint].', {
      DOI: '10.31234/osf.io/mpvu8', type: 'posted-content', subtype: 'preprint', score: 90,
      title: ['The Affect Heuristic and Risk Perception– Stability across elicitation methods and individual cognitive abilities'],
      author: [{ family: 'Skagerlund', given: 'Kenny' }, { family: 'Forsblad', given: 'Mattias' }, { family: 'Slovic', given: 'Paul' }, { family: 'Västfjäll', given: 'Daniel' }],
      published: { 'date-parts': [[2019]] }, posted: { 'date-parts': [[2019]] },
    });
    expect(r.doi).toBe('10.31234/osf.io/mpvu8');
    expect(r.flagged).toBe(false);
    expect(r.n).toEqual(only('recordIsPreprint'));
  });
  it('CONSTRUCTED titleNotRead: a reference written without punctuation', async () => {
    const r = await look('beltagy i lo k cohan a 2019 scibert a pretrained language model for scientific text arxiv preprint arxiv 1903 10676', SCI_RECORD);
    expect(r.doi).toBe('10.18653/v1/d19-1371');
    expect(r.flagged).toBe(false);
    expect(r.n).toEqual(only('titleNotRead'));
  });
  it('controls: a flagged reference counts nothing; a reference naming no preprint counts nothing', async () => {
    const f = await look(...SCI);
    expect(f.flagged).toBe(true);
    expect(f.n).toBeUndefined();
    const plain = await look('Beltagy, I., Lo, K. & Cohan, A. Scibert: A pretrained language model for scientific text. In Proceedings of EMNLP-IJCNLP (2019).', SCI_RECORD);
    expect(plain.doi).toBe('10.18653/v1/d19-1371');
    expect(plain.n).toBeUndefined();
  });
});
