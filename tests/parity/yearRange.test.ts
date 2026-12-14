/**
 * d-9876b7 (0.9.0): isValidReference's year slots and the year readers use one year range
 * (YEAR_SRC in src/util/years.ts). For each year shape isValidReference reads, and each year at
 * the range's edges, "this text has a year" must agree with "referenceYears reads that year".
 *
 * Structural: written after the shared source, so it passed on first run. Its teeth were shown
 * on the pre-0.9.0 tree by narrowing only isValidReference's copy of the range (1[6-9]...), which
 * made it fail; see the 0.9.0 release notes.
 */
import { isValidReference } from '../../src/predatory/journalMetadata.js';
import { referenceYears } from '../../src/util/years.js';

// Lower-case start: no author pattern, no parsed source, so the reference is valid exactly when
// a year is found (title + year = 2 indicators).
const SHAPES: Array<[string, (y: number) => string]> = [
  ['Vancouver slot', (y) => `a study of reaction times in adults. Lancet. ${y};393:1-10.`],
  ['Vancouver slot with month', (y) => `a study of reaction times in adults. Lancet. ${y} Mar 3;12(1):1-10.`],
  ['closing IEEE year', (y) => `a study of reaction times in adults, IEEE Trans. Neural Netw., vol. 3, ${y}.`],
  ['parenthetical year', (y) => `a study of reaction times in adults (${y}). Journal of Things, 3, 1-10.`],
];
const YEARS = [1499, 1500, 1999, 2000, 2099, 2100];

describe('isValidReference year slots read the year readers\' range', () => {
  for (const [name, make] of SHAPES) {
    for (const y of YEARS) {
      it(`${name}, ${y}`, () => {
        const raw_text = make(y);
        const valid = isValidReference({ raw_text, parsed_data: { title: 'a study' } } as never);
        expect(valid).toBe(referenceYears(raw_text).includes(y));
      });
    }
  }
  it('control: both sides see 2019 in every shape', () => {
    for (const [, make] of SHAPES) {
      const raw_text = make(2019);
      expect(isValidReference({ raw_text, parsed_data: { title: 'a study' } } as never)).toBe(true);
      expect(referenceYears(raw_text)).toContain(2019);
    }
  });
  it('control: neither side sees a year when there is none', () => {
    const raw_text = 'a study of reaction times in adults. Lancet. vol 393:1-10.';
    expect(isValidReference({ raw_text, parsed_data: { title: 'a study' } } as never)).toBe(false);
    expect(referenceYears(raw_text)).toEqual([]);
  });
});
