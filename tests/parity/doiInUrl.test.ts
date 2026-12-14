/**
 * 0.9.0 (d-0227f9, v0.6.0 consult round 1): a reference whose DOI is written only as a doi.org
 * link (the consumer's `url`, no `doi`) has the same DOI relation as one with that DOI in `doi`.
 * Red on 69ec5d6: doiRelation read `doi` only and gave null.
 */
import { describe, it, expect } from '@jest/globals';
import { doiRelation, calculateSimilarity } from '../../src/dedup/similarity.js';

const ref = (id: string, over: Record<string, unknown>) =>
  ({ id, raw_text: 'x', normalized_title: 'social norms in rural cooperatives', normalized_authors: ['okafor h'], normalized_year: '2019', ...over }) as any;
const CONFIG = { threshold: 0.85, authorWeighting: 0.4, titleWeighting: 0.4 };

describe('a DOI written only as a doi.org link', () => {
  it.each([
    ['https://doi.org/10.1000/abc', '10.1000/abc', 'same'],
    ['http://dx.doi.org/10.1000/ABC', '10.1000/abc', 'same'],
    ['https://doi.org/10.1000/abc', '10.1000/xyz', 'different'],
    ['https://www.doi.org/10.1000/abc', '10.1000/abc', 'same'],
    ['https://doi.org:443/10.1000/abc', '10.1000/abc', 'same'],
  ])('url %s against doi %s is %s', (url, doi, rel) => {
    expect(doiRelation(ref('a', { url }), ref('b', { doi }))).toBe(rel);
    expect(doiRelation(ref('b', { doi }), ref('a', { url }))).toBe(rel);
  });
  it('two links to two DOIs score under the threshold', () => {
    expect(calculateSimilarity(ref('a', { url: 'https://doi.org/10.1000/abc' }), ref('b', { url: 'https://doi.org/10.1000/xyz' }), CONFIG)).toBeLessThan(0.85);
  });
  it.each([
    ['a publisher page that holds a DOI', 'https://journals.example.org/doi/10.1000/abc'],
    ['no link', undefined],
  ])('control: %s gives no DOI relation', (_n, url) => {
    expect(doiRelation(ref('a', { url }), ref('b', { doi: '10.1000/abc' }))).toBeNull();
  });
  it('control: a doi field wins over a url', () => {
    expect(doiRelation(ref('a', { doi: '10.1000/abc', url: 'https://doi.org/10.1000/xyz' }), ref('b', { doi: '10.1000/abc' }))).toBe('same');
  });
});
