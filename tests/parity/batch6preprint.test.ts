/**
 * v0.11.0 batch 6: preprint server addresses are read as a link's host (d-6668a6, d-e03228).
 * The negative shapes are constructed (no real reference in 22,364 read had one); the positives
 * are the written forms of real references.
 */
import { describe, it, expect } from '@jest/globals';
import { detectKnownPreprintFromText } from '../../src/index.js';

describe('preprint addresses are read as the link host', () => {
  it.each([
    ['https://arxiv.org/abs/2101.00001', 'arXiv'],
    ['Available at https://www.biorxiv.org/content/10.1101/2020.01.01.000001v1', 'bioRxiv'],
    ['(psyarxiv.com/abcde)', 'PsyArXiv'],
    ['https://papers.ssrn.com/sol3/papers.cfm?abstract_id=123', 'SSRN'],
    ['https://osf.io/preprints/psyarxiv/abcde', 'PsyArXiv'],
    ['<https://export.arxiv.org/abs/1234.5678>', 'arXiv'],
    // Real written forms the first v0.11.0 draft missed (link glued after ")" or ":").
    ['(https://doi.org/help)https://arxiv.org/abs/1706.03762', 'arXiv'],
    ['Available:https://arxiv.org/abs/1706.03762', 'arXiv'],
    // Real deposited references (consult 2026-12-20 round 2, Sol): a link glued after a word or a
    // full stop. 10.1111/mila.12226 ref e_1_2_9_85_1 and 10.1111/pops.12093 ref e_1_2_8_7_1.
    ['Tobia K. P. Newman G. E. &Knobe J. (2017). Water is and is not H2O. Unpublished manuscript. Yale University. Retrieved fromhttps://papers.ssrn.com/sol3/papers.cfm?abstract_id=2933100', 'SSRN'],
    ['Eriksson K. &Funcke A.(2012).Humble self‐enhancement: Religiosity and the better‐than‐average effect.http://ssrn.com/abstract=2160752', 'SSRN'],
    // Constructed siblings: a year, or "www." glued to the text before it.
    ['(2019)https://arxiv.org/abs/1706.03762', 'arXiv'],
    ['Retrieved fromwww.ssrn.com/abstract=2160752', 'SSRN'],
    // Real: Crossref's own record of 10.35543/indiarxiv14 points to this address (read 2026-12-20).
    ['https://indiarxiv.org/index.php/ops/preprint/view/14', 'IndiaRxiv'],
  ])('%s -> %s', (text, server) => {
    expect(detectKnownPreprintFromText(text)).toBe(server);
  });
  it.each([
    ['https://example.org/page?ref=arxiv.org'],
    ['https://osf.io/preprints/osf-x/abc'],
    ['https://notarxiv.org/abs/1'],
    ['https://example.org/go/arxiv.org/abs/1'],
    ['https://example.org/?u=https://arxiv.org'],
    ['https://example.org/go/https://arxiv.org/abs/1'],
    ['https://example.org/?u=www.arxiv.org'],
    ['https://notwww.arxiv.org.example.org/abs/1'],
    // d-d7adb1's three examples (consult 0.6.0 rounds 9, 14, 17), kept by the v0.11.0 host rule.
    ['https://example.com/arxiv.org/x'],
    ['https://example.org/?next=https://arxiv.org/abs/1'],
    ['https://doi.org/10.1126/science.1256151?from=arxiv.org'],
  ])('constructed: %s is no preprint link', (text) => {
    expect(detectKnownPreprintFromText(text)).toBeNull();
  });
});
