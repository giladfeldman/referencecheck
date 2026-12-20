/**
 * d-d4489f: an organisation whose own name holds "and" after a first word that could be an author
 * of its own is kept whole, from a closed list. Real: the Food and Agriculture Organization of the
 * United Nations as the author of "Sustainable Food Value Chain Development: Guiding Principles"
 * (2023; v0.10.0 consult round 6). "Gallup and Lumina Foundation" and "Gallup and Strada Education
 * Network" (real, Colorado Talent Pipeline Report; round 7) stay two. Other rows are CONSTRUCTED.
 */
import { describe, it, expect } from '@jest/globals';
import { splitAuthorList } from '../../src/index.js';

describe('organisations named with "and" stay whole', () => {
  it.each([
    ['Food and Agriculture Organization of the United Nations', ['Food and Agriculture Organization of the United Nations']],
    ['Food and Drug Administration', ['Food and Drug Administration']],
    ['U.S. Food and Drug Administration', ['U.S. Food and Drug Administration']],
    ['National Oceanic and Atmospheric Administration', ['National Oceanic and Atmospheric Administration']],
    ['National Aeronautics and Space Administration', ['National Aeronautics and Space Administration']],
    ['Substance Abuse and Mental Health Services Administration', ['Substance Abuse and Mental Health Services Administration']],
    ['Bill & Melinda Gates Foundation', ['Bill & Melinda Gates Foundation']],
    ['Smith, J. and Food and Drug Administration', ['Smith, J.', 'Food and Drug Administration']],
    ['Food and Agriculture Organization of the United Nations (FAO) and World Health Organization', ['Food and Agriculture Organization of the United Nations (FAO)', 'World Health Organization']],
  ])('%s', (text, expected) => {
    expect(splitAuthorList(text)).toEqual(expected);
  });
  it.each([
    ['Gallup and Lumina Foundation', ['Gallup', 'Lumina Foundation']],
    ['Gallup and Strada Education Network', ['Gallup', 'Strada Education Network']],
    ['Food, J. and Drug, K.', ['Food, J.', 'Drug, K.']],
  ])('control: %s is two', (text, expected) => {
    expect(splitAuthorList(text)).toEqual(expected);
  });
});
