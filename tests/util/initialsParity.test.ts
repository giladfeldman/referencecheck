/**
 * The three definitions of initials differ on purpose (v0.10.0 review, R1). This matrix pins
 * where they agree and where they do not, so a change to one is seen against the others.
 */
import { describe, it, expect } from '@jest/globals';
import { IS_INITIAL, IS_INITIAL4, isInitialsToken, VANCOUVER_INITIALS_SRC } from '../../src/util/initials.js';

// token: [IS_INITIAL, IS_INITIAL4, isInitialsToken(mixed case), isInitialsToken(caseless), Vancouver list initials]
const MATRIX: Array<[string, [boolean, boolean, boolean, boolean, boolean]]> = [
  ['J', [true, true, true, true, true]],
  ['JA', [true, true, true, false, true]],
  ['JAM', [true, true, true, false, true]],
  ['J-P', [true, true, true, true, true]],
  ['J.', [false, false, true, true, true]],
  ['J.-P.', [false, false, true, true, true]],
  ['SMCL', [false, true, false, false, true]], // Vancouver four initials (Gioia SMCL): matcher after a surname only
  ['NEJM', [false, true, false, false, true]], // a journal: read as initials only right after a surname with no comma
  ['WANG', [false, true, false, false, true]], // a surname in capitals
  ['Smith', [false, false, false, false, false]],
  ['J.-P.A.', [false, false, true, true, true]], // Vancouver initials with dots (Smith J.-P.A.)
  ['JAMES', [false, false, false, false, false]], // five capitals: a word
];

describe('initials: one table for the three readers', () => {
  const VANCOUVER = new RegExp(`^${VANCOUVER_INITIALS_SRC}$`, 'u');
  it.each(MATRIX)('%s', (token, [a, b, c, d, e]) => {
    expect([IS_INITIAL.test(token), IS_INITIAL4.test(token), isInitialsToken(token, false), isInitialsToken(token, true), VANCOUVER.test(token)]).toEqual([a, b, c, d, e]);
  });
});
