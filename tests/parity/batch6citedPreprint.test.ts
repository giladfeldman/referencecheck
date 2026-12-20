/**
 * v0.11.0 (d-05eb50, owner decision 2026-12-19: "Keep DOI, flag it"): a reference that cites a
 * preprint and no other venue, matched to the journal (or proceedings) version, keeps the DOI and
 * carries the flag published_version_of_cited_preprint. Every case is a real reference from a
 * published article's reference list (citing DOI named) with the Crossref record its DOI names,
 * trimmed to the fields read. Over 4,027 such real pairs the flag fires on exactly the 3 below.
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
  return { doi: o.result?.doi ?? null, flags: (o.flags ?? []).filter((f: any) => f.code === 'published_version_of_cited_preprint') };
};

describe('a reference citing only a preprint, matched to the published version: DOI kept, flagged', () => {
  it("real (cited in 10.1038/s41597-025-04377-2): 10.18653/v1/D19-1371", async () => {
    const r = await look("Beltagy, I., Lo, K. & Cohan, A. Scibert: A pretrained language model for scientific text. arXiv preprint arXiv:1903.10676 (2019).", {"DOI": "10.18653/v1/d19-1371", "type": "proceedings-article", "title": ["SciBERT: A Pretrained Language Model for Scientific Text"], "author": [{"family": "Beltagy", "given": "Iz"}, {"family": "Lo", "given": "Kyle"}, {"family": "Cohan", "given": "Arman"}], "published": {"date-parts": [[2019]]}, "container-title": ["Proceedings of the 2019 Conference on Empirical Methods in Natural Language Processing and the 9th International Joint Conference on Natural Language Processing (EMNLP-IJCNLP)"], "score": 90});
    expect(r.doi?.toLowerCase()).toBe("10.18653/v1/d19-1371");
    expect(r.flags).toHaveLength(1);
    expect(r.flags[0].doi.toLowerCase()).toBe("10.18653/v1/d19-1371");
  });
  it("real (cited in 10.1038/s41598-022-24164-y): 10.1088/1361-6560/abe2eb", async () => {
    const r = await look("Alam, S.R., Li, T., Zhang, S.Y., Zhang, P. & Nadeem, S. Generalizable cone beam ct esophagus segmentation using in silico data augmentation. Preprint at arXiv: 200615713 (2020).", {"DOI": "10.1088/1361-6560/abe2eb", "type": "journal-article", "title": ["Generalizable cone beam CT esophagus segmentation using physics-based data augmentation"], "author": [{"family": "Alam", "given": "Sadegh R"}, {"family": "Li", "given": "Tianfang"}, {"family": "Zhang", "given": "Pengpeng"}, {"family": "Zhang", "given": "Si-Yuan"}, {"family": "Nadeem", "given": "Saad"}], "published": {"date-parts": [[2021, 3, 3]]}, "container-title": ["Physics in Medicine &amp; Biology"], "score": 90});
    expect(r.doi?.toLowerCase()).toBe("10.1088/1361-6560/abe2eb");
    expect(r.flags).toHaveLength(1);
    expect(r.flags[0].doi.toLowerCase()).toBe("10.1088/1361-6560/abe2eb");
  });
  it("real (cited in 10.1140/epja/s10050-025-01750-y): 10.1002/qute.202300219", async () => {
    const r = await look("J.E. García-Ramos, A. Sáiz, J.M. Arias, L. Lamata, P. Pérez-Fernández, Nuclear physics in the era of quantum computing and quantum machine learning (2023). arXiv:2307.07332 [quant-ph]", {"DOI": "10.1002/qute.202300219", "type": "journal-article", "title": ["Nuclear Physics in the Era of Quantum Computing and Quantum Machine Learning"], "author": [{"family": "García‐Ramos", "given": "José‐Enrique"}, {"family": "Sáiz", "given": "Álvaro"}, {"family": "Arias", "given": "José M."}, {"family": "Lamata", "given": "Lucas"}, {"family": "Pérez‐Fernández", "given": "Pedro"}], "published": {"date-parts": [[2024, 5, 3]]}, "container-title": ["Advanced Quantum Technologies"], "score": 90});
    expect(r.doi?.toLowerCase()).toBe("10.1002/qute.202300219");
    expect(r.flags).toHaveLength(1);
    expect(r.flags[0].doi.toLowerCase()).toBe("10.1002/qute.202300219");
  });
});

describe('controls: no flag', () => {
  it("real (cited in 10.1140/epja/s10050-025-01750-y): 10.1103/PhysRevLett.127.040505 names the journal and adds the arXiv number", async () => {
    const r = await look("K. Choi, D. Lee, J. Bonitati, Z. Qian, J. Watkins, Rodeo algorithm for quantum computing. Phys. Rev. Lett. 127(4), 040505 (2021). https://doi.org/10.1103/PhysRevLett.127.040505. arXiv:2009.04092 [quant-ph]", {"DOI": "10.1103/physrevlett.127.040505", "type": "journal-article", "title": ["Rodeo Algorithm for Quantum Computing"], "author": [{"family": "Choi", "given": "Kenneth"}, {"family": "Lee", "given": "Dean"}, {"family": "Bonitati", "given": "Joey"}, {"family": "Qian", "given": "Zhengrong"}, {"family": "Watkins", "given": "Jacob"}], "published": {"date-parts": [[2021, 7, 23]]}, "container-title": ["Physical Review Letters"], "score": 90});
    expect(r.doi?.toLowerCase()).toBe("10.1103/physrevlett.127.040505");
    expect(r.flags).toEqual([]);
  });
  it("real (cited in 10.1038/s42254-024-00703-6): 10.22323/1.411.0090 names the proceedings it appeared in", async () => {
    const r = await look("Buras, A. J. $${\\varepsilon }^{{\\prime} }/\\varepsilon $$ in the standard model and beyond: 2021. In 11th International Workshop on the CKM Unitarity Triangle. Preprint at https://arxiv.org/abs/2203.12632 (2022).", {"DOI": "10.22323/1.411.0090", "type": "proceedings-article", "title": ["$\\varepsilon^\\prime/\\varepsilon$ in the SM &amp; beyond: 2021"], "author": [{"family": "Buras", "given": "Andrzej"}, {"family": "Regards", "given": "Kind"}], "published": {"date-parts": [[2023, 1, 13]]}, "container-title": ["Proceedings of 11th International Workshop on the CKM Unitarity Triangle — PoS(CKM2021)"], "score": 90});
    expect(r.doi?.toLowerCase()).toBe("10.22323/1.411.0090");
    expect(r.flags).toEqual([]);
  });
  it("real (cited in 10.1007/s40926-022-00199-z): 10.2139/ssrn.3477551 the DOI is the SSRN record itself (typed journal-article)", async () => {
    const r = await look("Stubben, S., and K. Welch. 2019. Are Secondhand Internal Whistleblowing Reports Credible? (October 29, 2019). Available at SSRN: https://ssrn.com/abstract=3477551 or https://doi.org/10.2139/ssrn.3477551.", {"DOI": "10.2139/ssrn.3477551", "type": "journal-article", "title": ["Are Secondhand Internal Whistleblowing Reports Credible?"], "author": [{"family": "Stubben", "given": "Stephen"}, {"family": "Welch", "given": "Kyle"}], "published": {"date-parts": [[2019]]}, "container-title": ["SSRN Electronic Journal"], "score": 90});
    expect(r.doi?.toLowerCase()).toBe("10.2139/ssrn.3477551");
    expect(r.flags).toEqual([]);
  });
  // Consult 2026-12-20 round 6 (Sol): the venue follows the title in its own sentence, after a
  // comma (JHEP/INSPIRE style). References 4 and 5 of 10.1007/JHEP12(2013)027, as Crossref holds them.
  it.each([
    ["M. Gutperle and P. Kraus, Higher spin black holes, JHEP 05 (2011) 022 [\narXiv:1103.4304\n\n] [\nINSPIRE\n\n].", {"DOI": "10.1007/jhep05(2011)022", "type": "journal-article", "title": ["Higher spin black holes"], "author": [{"family": "Gutperle", "given": "Michael"}, {"family": "Kraus", "given": "Per"}], "published": {"date-parts": [[2011, 5]]}, "container-title": ["Journal of High Energy Physics"], "score": 90}],
    ["P. Kraus and E. Perlmutter, Partition functions of higher spin black holes and their CFT duals, JHEP 11 (2011) 061 [\narXiv:1108.2567\n\n] [\nINSPIRE\n\n].", {"DOI": "10.1007/jhep11(2011)061", "type": "journal-article", "title": ["Partition functions of higher spin black holes and their CFT duals"], "author": [{"family": "Kraus", "given": "Per"}, {"family": "Perlmutter", "given": "Eric"}], "published": {"date-parts": [[2011, 11]]}, "container-title": ["Journal of High Energy Physics"], "score": 90}],
  ])("real (cited in 10.1007/JHEP12(2013)027): %s names JHEP in the title sentence", async (text, record) => {
    const r = await look(text as string, record);
    expect(r.doi?.toLowerCase()).toBe((record as any).DOI);
    expect(r.flags).toEqual([]);
  });
  it("constructed: the same style citing only arXiv is still flagged", async () => {
    const r = await look("M. Gutperle and P. Kraus, Higher spin black holes, arXiv:1103.4304 [INSPIRE].", {"DOI": "10.1007/jhep05(2011)022", "type": "journal-article", "title": ["Higher spin black holes"], "author": [{"family": "Gutperle", "given": "Michael"}, {"family": "Kraus", "given": "Per"}], "published": {"date-parts": [[2011, 5]]}, "container-title": ["Journal of High Energy Physics"], "score": 90});
    expect(r.flags).toHaveLength(1);
  });
});

describe('old-style arXiv numbers and two-word server names are no venue (consult 2026-12-20 round 7)', () => {
  const MALDACENA = {"DOI": "10.4310/atmp.1998.v2.n2.a1", "type": "journal-article", "title": ["The large $N$ limit of superconformal field theories and supergravity"], "author": [{"family": "Maldacena", "given": "Juan"}], "published": {"date-parts": [[1998]]}, "container-title": ["Advances in Theoretical and Mathematical Physics"], "score": 90};
  it("real (a physics course reading list): \"..., arXiv:hep-th/9711200\" matched to 10.4310/ATMP.1998.v2.n2.a1 is flagged", async () => {
    const r = await look("J.M. Maldacena, The Large N Limit of Superconformal Field Theories and Supergravity, arXiv:hep-th/9711200", MALDACENA);
    expect(r.doi?.toLowerCase()).toBe("10.4310/atmp.1998.v2.n2.a1");
    expect(r.flags).toHaveLength(1);
  });
  it.each([
    ["J.M. Maldacena. The Large N Limit of Superconformal Field Theories and Supergravity. arXiv preprint hep-th/9711200 (1997)."],
    ["Maldacena, J. 1997, The Large N Limit of Superconformal Field Theories and Supergravity, arXiv e-prints, arXiv:hep-th/9711200"],
    ["Maldacena, J. The Large N Limit of Superconformal Field Theories and Supergravity. Preprint at Research Square (1997)."],
  ])("constructed: %s is flagged", async (text) => {
    const r = await look(text, MALDACENA);
    expect(r.flags).toHaveLength(1);
  });
});

describe('a journal before a seven-digit article number is still a venue', () => {
  it('constructed control: "..., Physical Review Letters 1234567, arXiv:hep-th/9711200" is not flagged', async () => {
    const r = await look("Maldacena, J. The Large N Limit of Superconformal Field Theories and Supergravity. Physical Review Letters 1234567 (1998). arXiv:hep-th/9711200", {"DOI": "10.4310/atmp.1998.v2.n2.a1", "type": "journal-article", "title": ["The large $N$ limit of superconformal field theories and supergravity"], "author": [{"family": "Maldacena", "given": "Juan"}], "published": {"date-parts": [[1998]]}, "container-title": ["Advances in Theoretical and Mathematical Physics"], "score": 90});
    expect(r.flags).toEqual([]);
  });
});

describe('round 8 (consult 2026-12-20): "page" and an arXiv version are no venue', () => {
  const SCIBERT = {"DOI": "10.18653/v1/d19-1371", "type": "proceedings-article", "title": ["SciBERT: A Pretrained Language Model for Scientific Text"], "author": [{"family": "Beltagy", "given": "Iz"}, {"family": "Lo", "given": "Kyle"}, {"family": "Cohan", "given": "Arman"}], "published": {"date-parts": [[2019]]}, "container-title": ["Proceedings of the 2019 Conference on Empirical Methods in Natural Language Processing and the 9th International Joint Conference on Natural Language Processing (EMNLP-IJCNLP)"], "score": 90};
  it('real (SwissText 2024 proceedings, p. 212): "arXiv e-prints, page arXiv:1903.10676" is flagged', async () => {
    const r = await look("Iz Beltagy, Kyle Lo, and Arman Cohan. 2019. SciBERT: A Pretrained Language Model for Scientific Text. arXiv e-prints, page arXiv:1903.10676.", SCIBERT);
    expect(r.doi?.toLowerCase()).toBe("10.18653/v1/d19-1371");
    expect(r.flags).toHaveLength(1);
  });
  it('constructed: "arXiv preprint hep-th/9711200v3" is flagged', async () => {
    const r = await look("J.M. Maldacena. The Large N Limit of Superconformal Field Theories and Supergravity. arXiv preprint hep-th/9711200v3 (1997).", {"DOI": "10.4310/atmp.1998.v2.n2.a1", "type": "journal-article", "title": ["The large $N$ limit of superconformal field theories and supergravity"], "author": [{"family": "Maldacena", "given": "Juan"}], "published": {"date-parts": [[1998]]}, "container-title": ["Advances in Theoretical and Mathematical Physics"], "score": 90});
    expect(r.flags).toHaveLength(1);
  });
});

describe('round 9 (consult 2026-12-20): bibliographic field labels are no venue', () => {
  // The written form is real (a BibTeX "arXiv e-prints, Article arXiv:1903.01342" entry), but its
  // DOI 10.4230/LIPIcs.ICALP.2019.93 is DataCite's, which a Crossref search never returns; so
  // constructed with the SciBERT record.
  const SCIBERT = {"DOI": "10.18653/v1/d19-1371", "type": "proceedings-article", "title": ["SciBERT: A Pretrained Language Model for Scientific Text"], "author": [{"family": "Beltagy", "given": "Iz"}, {"family": "Lo", "given": "Kyle"}, {"family": "Cohan", "given": "Arman"}], "published": {"date-parts": [[2019]]}, "container-title": ["Proceedings of the 2019 Conference on Empirical Methods in Natural Language Processing and the 9th International Joint Conference on Natural Language Processing (EMNLP-IJCNLP)"], "score": 90};
  it.each([
    ["Iz Beltagy, Kyle Lo, and Arman Cohan. 2019. SciBERT: A Pretrained Language Model for Scientific Text. arXiv e-prints, Article arXiv:1903.10676 (Mar 2019), arXiv:1903.10676 pages."],
    ["Iz Beltagy, Kyle Lo, and Arman Cohan. 2019. SciBERT: A Pretrained Language Model for Scientific Text. arXiv e-prints, art. arXiv:1903.10676, eid arXiv:1903.10676."],
  ])('constructed: %s is flagged', async (text) => {
    const r = await look(text, SCIBERT);
    expect(r.flags).toHaveLength(1);
  });
});
