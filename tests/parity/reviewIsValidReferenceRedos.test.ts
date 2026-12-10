/**
 * v0.7.0 review (referencecheck-review, 2026-12-10): the author-pattern regex of isValidReference
 * was quadratic on a long run of letters with no comma (32,000 letters took 2.8 s; v0.6.0's
 * `[\p{Ll}'-]+,` was linear). Control: real surnames still read.
 */
import { isValidReference } from '../../src/predatory/journalMetadata.js';

const ref = (raw_text: string) => ({ id: 'r', raw_text, parsed_data: { year: 2020 } } as any);

describe('isValidReference author pattern', () => {
  it('is linear on a long run of letters with no comma', () => {
    const t = Date.now();
    isValidReference(ref('A' + 'a'.repeat(40000)));
    expect(Date.now() - t).toBeLessThan(250);
  });
  it('still reads real surnames (control)', () => {
    expect(isValidReference({ id: 'r', raw_text: "McDonald, J. (2019). A title of a paper.", parsed_data: {} } as any)).toBe(true);
    expect(isValidReference({ id: 'r', raw_text: "van Dijk, A. (2019). A title of a paper.", parsed_data: {} } as any)).toBe(true);
  });
});
