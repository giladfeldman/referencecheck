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
  ])('%s -> %s', (text, server) => {
    expect(detectKnownPreprintFromText(text)).toBe(server);
  });
  it.each([
    ['https://example.org/page?ref=arxiv.org'],
    ['https://osf.io/preprints/osf-x/abc'],
    ['https://notarxiv.org/abs/1'],
    ['https://example.org/go/arxiv.org/abs/1'],
    ['https://example.org/?u=https://arxiv.org'],
  ])('constructed: %s is no preprint link', (text) => {
    expect(detectKnownPreprintFromText(text)).toBeNull();
  });
});
