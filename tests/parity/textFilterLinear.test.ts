/**
 * d-9bc42b (consult 0.6.0 round 13): the preprint text filter read the whole rest of a word at
 * every delimiter, so a long word cost quadratic time (measured 2026-12-20 on dist: 32,000
 * characters of "/a" took 661 ms; four-fold per doubling). Constructed input. The bound is loose
 * (a busy machine), the quadratic cost at 128,000 characters is about ten seconds.
 * Rejected links are still cut (control).
 */
import { describe, it, expect } from '@jest/globals';
import { detectKnownPreprintFromText } from '../../src/index.js';

describe('the preprint text filter is linear in the word length', () => {
  it.each([['/a', 128000], ['(a', 128000]])('%j x %d chars', (unit, n) => {
    const t = Date.now();
    detectKnownPreprintFromText(unit.repeat(n / 2));
    expect(Date.now() - t).toBeLessThan(3000);
  });
  it('control: a doi.org link that gives no DOI still hides an arXiv host in its path', () => {
    expect(detectKnownPreprintFromText('https://doi.org/help/arxiv.org/abs/1706.03762')).toBeNull();
    expect(detectKnownPreprintFromText('https://arxiv.org/abs/1706.03762')).toBe('arXiv');
  });
});
