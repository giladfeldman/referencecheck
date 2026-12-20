/**
 * d-f299d6 (consult 0.6.0 round 13, Sol #2): a doi.org link broken by a tab or line break in its
 * scheme or host is one link to the field reader (as to a browser), so the citation text must judge
 * it whole: a link that gives no DOI is cut, and nothing in its path is read as preprint evidence.
 * CONSTRUCTED shapes (no real reference with a split resolver host was found); the round-13 input
 * itself stopped misreading in v0.11.0, when server names began to be read as a link's host.
 */
import { describe, it, expect } from '@jest/globals';
import { checkReferenceForPreprint, detectKnownPreprintFromText } from '../../src/index.js';

const T = String.fromCharCode(9);
const N = String.fromCharCode(10);
const R = String.fromCharCode(13);

describe('a resolver link split by a tab or line break is judged whole', () => {
  const cases: Array<[string, string]> = [];
  for (const [name, sp] of [['tab', T], ['line break', N], ['CR LF', R + N]] as const) {
    cases.push([`${name} in the host, comma`, `https://d${sp}oi.org/10.1037/x,arxiv.org/../y`]);
    cases.push([`${name} in the host, colon`, `https://doi.${sp}org/10.1037/x:arxiv.org/../y`]);
    cases.push([`${name} in the host, bracket`, `https://doi.org${sp}/10.1037/x(arxiv.org/abs/1)/../y`]);
    cases.push([`${name} in the scheme`, `ht${sp}tps://doi.org/10.1037/x,arxiv.org/../y`]);
    cases.push([`${name} after the scheme`, `https:/${sp}/doi.org/10.1037/x,arxiv.org/../y`]);
  }
  it.each(cases)('%s: no preprint read from the rejected link', async (_n, link) => {
    expect(detectKnownPreprintFromText('Available: ' + link)).toBeNull();
    expect(await checkReferenceForPreprint({ url: link, raw_text: 'Available: ' + link })).toEqual([]);
  });

  it.each([
    // Controls: a real arXiv link after the split one, a split host that is not the resolver's,
    // and a line break after a whole link, still name arXiv.
    [`https://d${T}oi.org/10.1037/x/../y https://arxiv.org/abs/1706.03762`],
    [`https://doi.org${T}arxiv.org/abs/1706.03762`],
    [`https://doi.org/help${N}https://arxiv.org/abs/1706.03762`],
  ])('control %j still names arXiv', (text) => {
    expect(detectKnownPreprintFromText(text)).toBe('arXiv');
  });
});
