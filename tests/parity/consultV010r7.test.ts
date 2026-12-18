/**
 * v0.10.0 consult round 7 (2026-12-18, Sol seat): real cases broken by round-6 rules.
 */
import { describe, it, expect } from '@jest/globals';
import { splitAuthorList, compareAuthors } from '../../src/index.js';

describe('four capitals after a given name can be a surname (UQAM citation guide)', () => {
  it('real: "Walter van BEEK" is the same person as "van Beek, Walter"', () => {
    expect(compareAuthors(['Walter van BEEK'], ['van Beek, Walter'])).toBeGreaterThanOrEqual(0.75);
  });
});

describe('two organisations joined by "and" stay two', () => {
  it.each([
    ['Gallup and Lumina Foundation', ['Gallup', 'Lumina Foundation']],
    ['Gallup and Strada Education Network', ['Gallup', 'Strada Education Network']],
  ])('real (Colorado Talent Pipeline Report): %s', (text, expected) => {
    expect(splitAuthorList(text)).toEqual(expected);
  });
});

describe('an acronym on the organisation list can be a surname in capitals (ABNT)', () => {
  it('real (Kheang Un, 10.1177/0192512111417120): "UN, K." is one author', () => {
    expect(splitAuthorList('UN, K.')).toEqual(['UN, K.']);
  });
  it('control: "EC, IMF, OECD, UN and World Bank" is still five', () => {
    expect(splitAuthorList('EC, IMF, OECD, UN and World Bank')).toEqual(['EC', 'IMF', 'OECD', 'UN', 'World Bank']);
  });
});
