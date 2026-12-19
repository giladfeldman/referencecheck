/**
 * The three definitions of initials differ on purpose (v0.10.0 review, R1). This matrix pins
 * where they agree and where they do not, so a change to one is seen against the others.
 */
import { describe, it, expect } from '@jest/globals';
import { IS_INITIAL, IS_INITIAL4, isInitialsToken } from '../../src/util/initials.js';

// token: [IS_INITIAL, IS_INITIAL4, isInitialsToken(mixed case), isInitialsToken(caseless)]
const MATRIX: Array<[string, [boolean, boolean, boolean, boolean]]> = [
  ['J', [true, true, true, true]],
  ['JA', [true, true, true, false]],
  ['JAM', [true, true, true, false]],
  ['J-P', [true, true, true, true]],
  ['J.', [false, false, true, true]],
  ['J.-P.', [false, false, true, true]],
  ['SMCL', [false, true, false, false]], // Vancouver four initials (Gioia SMCL): matcher after a surname only
  ['NEJM', [false, true, false, false]], // a journal: read as initials only right after a surname with no comma
  ['WANG', [false, true, false, false]], // a surname in capitals
  ['Smith', [false, false, false, false]],
];

describe('initials: one table for the three readers', () => {
  it.each(MATRIX)('%s', (token, [a, b, c, d]) => {
    expect([IS_INITIAL.test(token), IS_INITIAL4.test(token), isInitialsToken(token, false), isInitialsToken(token, true)]).toEqual([a, b, c, d]);
  });
});
