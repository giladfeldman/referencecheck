/**
 * d-a76b65 (consult 0.6.0 round 5, Sol): is "https://doi.org/10.1000/a%2F..%2Fb" the DOI
 * 10.1000/a/../b, or 10.1000/b? Measured 2026-12-21 on a real DOI, 10.1111/ECIN.13244:
 * doi.org reads an encoded "/../" literally (handle API: "10.1111/x/../ECIN.13244", responseCode
 * 100, not registered; the link answers 404), so it never reaches 10.1111/ECIN.13244. The link
 * stays one that gives no DOI, as the raw dot-segment form already does (docs/relation-links.md).
 */
import { describe, it, expect } from '@jest/globals';
import { cleanDoiInput } from '../../src/index.js';

describe('an encoded dot segment in a doi.org link gives no DOI', () => {
  it.each([
    ['https://doi.org/10.1111/x%2F..%2FECIN.13244'],
    ['https://doi.org/10.1111%2F..%2FECIN.13244'],
    ['https://doi.org/10.1111/x%2f..%2fECIN.13244'],
  ])('%s', (link) => {
    expect(cleanDoiInput(link)).toBe('');
  });
});
