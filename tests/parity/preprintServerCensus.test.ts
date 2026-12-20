/**
 * Preprint servers found by a Crossref census of posted-content records (d-6daa91, 2026-12-21):
 * hosts of preprint records not read as a preprint link. A host is added only if it serves
 * preprints alone and a real reference cites it. The two below are cited in open-access papers
 * (PMC full text, read 2026-12-21); the other candidate hosts had no real citation found.
 */
import { describe, it, expect } from '@jest/globals';
import { detectKnownPreprintFromText, detectKnownPreprintFromDoi, doiWithoutVersion } from '../../src/index.js';

describe('preprint servers from the census', () => {
  it.each([
    // Real: reference B41 of 10.3389/fpsyg.2020.569744 (author's text; PMC added a DOI).
    ['Kang S.-D. (2020). A Critical Analysis of the WAQ: Development of a Korean Form. Available online at: https://advance.sagepub.com/articles/A_critical_analysis_of_the_WAQ_Development_of_a_Korean_Form/11876541 (accessed May 18, 2020).', 'Advance'],
    // Real: reference 16 of 10.1371/journal.pone.0303005.
    ['Cobb M. The prehistory of biology preprints: a forgotten experiment from the 1960s. PeerJ Preprints [Preprint]. 2017 PeerJ Preprints 5:e3174v1 [posted 2017 Aug 22; cited 2024 Apr 4]. https://peerj.com/preprints/3174v1/.', 'PeerJ Preprints'],
  ])('real reference -> %s', (text, server) => {
    expect(detectKnownPreprintFromText(text)).toBe(server);
  });

  it.each([
    // Real: the two preprints' own DOIs (Crossref posted-content, subtype preprint).
    ['10.31124/advance.11876541', 'Advance'],
    ['10.7287/peerj.preprints.3174v1', 'PeerJ Preprints'],
  ])('preprint DOI %s -> %s', (doi, server) => {
    expect(detectKnownPreprintFromDoi(doi)).toBe(server);
  });

  it.each([
    // CONSTRUCTED controls: a PeerJ journal article and a PeerJ peer-review DOI are not preprints.
    ['https://peerj.com/articles/1234/'],
    ['https://peerj.com/preprintsx/1'],
  ])('%s is no preprint link', (text) => {
    expect(detectKnownPreprintFromText(text)).toBeNull();
  });
  it.each([['10.7287/peerj.1234v0.1/reviews/1'], ['10.7717/peerj.1234']])('DOI %s is no preprint', (doi) => {
    expect(detectKnownPreprintFromDoi(doi)).toBeNull();
  });

  // Real: Crossref's record of 10.7287/peerj.preprints.1097v2 says it replaces ...1097v1 (read 2026-12-21).
  it('PeerJ Preprints versions name one work', () => {
    expect(doiWithoutVersion('10.7287/peerj.preprints.1097v2')).toBe(doiWithoutVersion('10.7287/peerj.preprints.1097v1'));
    expect(doiWithoutVersion('10.7287/peerj.preprints.1097v2')).toBe('10.7287/peerj.preprints.1097');
  });
});
