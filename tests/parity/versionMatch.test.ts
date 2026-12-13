/**
 * A preprint and its published version are different works (0.9.0, d-08c0ea; the owner's default,
 * labelled set class doi/owner:preprint-for-published). Records are the real Crossref metadata of
 * the DOIs (type, venue fields, titles, first three authors, issued), fetched 2026-12-13. Each
 * rejection here failed on de8f09b (v0.8.0); the acceptances are the controls. The SSRN paper
 * 10.2139/ssrn.3205035 (a journal-article record) is left to the open reverse direction.
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
const axiosPostMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: axiosGetMock, head: jest.fn(), post: axiosPostMock, isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const issued = (y: number, m?: number, d?: number) => ({ 'date-parts': [[y, m, d].filter((x) => x !== undefined)] });
const klein = [{ given: 'Richard Anthony', family: 'Klein' }, { given: 'Michelangelo', family: 'Vianello' }, { given: 'Fred', family: 'Hasselman' }];
const ml2Preprint = {
  DOI: '10.31234/osf.io/9654g', score: 90, type: 'posted-content', subtype: 'preprint', publisher: 'Center for Open Science', 'group-title': 'PsyArXiv',
  title: ['Many Labs 2: Investigating Variation in Replicability Across Sample and Setting'], author: klein, issued: issued(2018, 11, 19), published: issued(2018, 11, 19),
};
const ml2Article = {
  DOI: '10.1177/2515245918810225', score: 90, type: 'journal-article', publisher: 'SAGE Publications', 'container-title': ['Advances in Methods and Practices in Psychological Science'],
  title: ['Many Labs 2: Investigating Variation in Replicability Across Samples and Settings'], author: [{ given: 'Richard A.', family: 'Klein' }, ...klein.slice(1)], issued: issued(2018, 12), published: issued(2018, 12),
};
const gordon = [{ given: 'David E.', family: 'Gordon' }, { given: 'Gwendolyn M.', family: 'Jang' }, { given: 'Mehdi', family: 'Bouhaddou' }];
const gordonPreprint = {
  DOI: '10.1101/2020.03.22.002386', score: 90, type: 'posted-content', subtype: 'preprint', publisher: 'openRxiv', institution: [{ name: 'bioRxiv' }], 'group-title': 'Systems Biology',
  title: ['A SARS-CoV-2-Human Protein-Protein Interaction Map Reveals Drug Targets and Potential Drug-Repurposing'], author: gordon, issued: issued(2020, 3, 22), published: issued(2020, 3, 22),
};

const outcome = async (text: string, items: any[]) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items } } });
  return lib.findDOIFromReferenceDetailed(text);
};
const found = async (text: string, items: any[]) => (await outcome(text, items)).result?.doi ?? null;

const ML2_ARTICLE_REF = 'Klein, R. A., Vianello, M., & Hasselman, F. (2018). Many Labs 2: Investigating variation in replicability across samples and settings. Advances in Methods and Practices in Psychological Science, 1(4), 443-490.';
const ML2_PREPRINT_REF = 'Klein, R. A., Vianello, M., & Hasselman, F. (2018). Many Labs 2: Investigating variation in replicability across sample and setting. PsyArXiv.';

describe('a preprint record is not the DOI of a reference to the published work', () => {
  it('rejects the PsyArXiv preprint for the AMPPS article reference, and says why', async () => {
    const o = await outcome(ML2_ARTICLE_REF, [ml2Preprint]);
    expect(o.result).toBeNull();
    expect(o.rejected.map((r: any) => r.reason).join(' ')).toMatch(/^Version mismatch: the record is a preprint/);
  });
  it('rejects the bioRxiv preprint for the Nature article reference', async () => {
    const ref = 'Gordon, D. E., Jang, G. M., & Bouhaddou, M. (2020). A SARS-CoV-2-human protein-protein interaction map reveals drug targets and potential drug-repurposing. Nature.';
    expect(await found(ref, [gordonPreprint])).toBeNull();
  });
  it('takes the article, not the preprint, when the search returns the preprint first', async () => {
    expect(await found(ML2_ARTICLE_REF, [ml2Preprint, ml2Article])).toBe('10.1177/2515245918810225');
  });
  it('controls: the preprint is still found for a reference to the preprint', async () => {
    expect(await found(ML2_PREPRINT_REF, [ml2Preprint])).toBe('10.31234/osf.io/9654g');
    const bio = 'Gordon, D. E., Jang, G. M., & Bouhaddou, M. (2020). A SARS-CoV-2-human protein-protein interaction map reveals drug targets and potential drug-repurposing. bioRxiv.';
    expect(await found(bio, [gordonPreprint])).toBe('10.1101/2020.03.22.002386');
    expect(await found(bio.replace('bioRxiv.', '[Preprint].'), [gordonPreprint])).toBe('10.1101/2020.03.22.002386');
    expect(await found(bio.replace('bioRxiv.', 'Systems Biology.'), [gordonPreprint])).toBe('10.1101/2020.03.22.002386');
    expect(await found(bio.replace(' bioRxiv.', ''), [gordonPreprint])).toBe('10.1101/2020.03.22.002386');
  });
  it('controls: a reference with a URL or DOI is not judged by its venue', async () => {
    const url = 'Gordon, D. E., Jang, G. M., & Bouhaddou, M. (2020). A SARS-CoV-2-human protein-protein interaction map reveals drug targets and potential drug-repurposing. Nature. https://www.biorxiv.org/content/10.1101/2020.03.22.002386';
    expect(await found(url, [gordonPreprint])).toBe('10.1101/2020.03.22.002386');
  });
});

describe('a record title ending in a single letter', () => {
  // Withdrawn Cochrane review 10.1002/14651858.CD007604.pub2 (fixture withdrawn-cochrane.json),
  // its record re-typed as a preprint: "hepatitis B." reads as an initial, so the journal after it
  // was taken as part of the title and the version check saw no venue.
  const cochrane = { DOI: '10.31234/osf.io/pre0', score: 90, type: 'posted-content', title: ['Adefovir dipivoxil versus other antiviral drugs for chronic hepatitis B'], author: [{ family: 'Njei', given: 'Basile' }, { family: 'Kumar', given: 'Sanjay' }], issued: issued(2011, 12, 7), published: issued(2011, 12, 7), publisher: 'Center for Open Science', 'group-title': 'PsyArXiv' };
  const ref = 'Njei, B., & Kumar, S. (2011). Adefovir dipivoxil versus other antiviral drugs for chronic hepatitis B. Cochrane Database of Systematic Reviews.';
  it('a preprint record is not the DOI of the review cited in its journal', async () => {
    expect(await found(ref, [cochrane])).toBeNull();
  });
  it('the same title cited with no venue keeps the preprint', async () => {
    expect(await found('Njei, B., & Kumar, S. (2011). Adefovir dipivoxil versus other antiviral drugs for chronic hepatitis B.', [cochrane])).toBe('10.31234/osf.io/pre0');
  });
});

describe('what the rule leaves alone', () => {
  it('a journal record for a reference to a preprint is not judged (owner decision open)', async () => {
    expect(await found(ML2_PREPRINT_REF, [ml2Article])).toBe('10.1177/2515245918810225');
  });
  it('the journal article is found for its own reference', async () => {
    expect(await found(ML2_ARTICLE_REF, [ml2Article])).toBe('10.1177/2515245918810225');
  });
  it('a posted-content record that is not a preprint (a report) keeps its own venue', async () => {
    const report = { ...gordonPreprint, subtype: 'report' };
    const ref = 'Gordon, D. E., Jang, G. M., & Bouhaddou, M. (2020). A SARS-CoV-2-human protein-protein interaction map reveals drug targets and potential drug-repurposing. Quantitative Biosciences Institute.';
    expect(await found(ref, [report])).toBe('10.1101/2020.03.22.002386');
  });
  it('a preprint record that itself names the journal the reference cites is kept', async () => {
    const ref = 'Gordon, D. E., Jang, G. M., & Bouhaddou, M. (2020). A SARS-CoV-2-human protein-protein interaction map reveals drug targets and potential drug-repurposing. Nature.';
    expect(await found(ref, [{ ...gordonPreprint, 'container-title': ['Nature'] }])).toBe('10.1101/2020.03.22.002386');
  });
});
