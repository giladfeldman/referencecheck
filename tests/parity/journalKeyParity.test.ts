/**
 * v0.7.0 /release review R1 (d-7b33fa): two keys compare journal names. journalNameKey (every word
 * counts) decides "the same journal"; journalKey (drops "and"/"the") ranks name-search hits. The
 * search can only offer a hit the acceptance check could take if every pair the strict key calls
 * the same is also the same under the loose key. This matrix binds the two.
 */
import { describe, it, expect } from '@jest/globals';
import { journalKey, journalNameKey } from '../../src/predatory/openAlex.js';

const NAMES = [
  'Law and Medicine', 'Law & Medicine', 'Law Medicine', 'law and medicine', 'LAW & MEDICINE.',
  'Revista de Psicología', 'Revista de Psicologia', 'The Lancet', 'Lancet', 'Lancet, The',
  'Proc Natl Acad Sci U S A', 'Proceedings of the National Academy of Sciences',
  'Journal of Personality & Social Psychology', 'Journal of Personality and Social Psychology',
  'Alpha Review', 'Alpha Reviews', 'Zeitschrift für Psychologie', 'Zeitschrift fur Psychologie',
  'Harvard Data Science Review', 'Harvard data science review', 'The Review of Economics and Statistics', 'Review of Economics and Statistics', 'Journal of the Royal Society', 'Journal of Royal Society', 'Pediatric Blood &amp; Cancer', 'Pediatric Blood & Cancer', 'Pediatric Blood and Cancer', 'Proceedings of the National Academy of Sciences, USA', 'Proceedings of the National Academy of Sciences', 'Proceedings of the National Academy of Sciences (U.S.A.)', 'Science USA', 'Science & Education', 'Science',
];

describe('journal name keys agree (v0.7.0 release review R1)', () => {
  it('every pair the strict key calls the same is the same under the ranking key', () => {
    const broken: string[] = [];
    for (const a of NAMES) for (const b of NAMES) {
      if (journalNameKey(a) === journalNameKey(b) && journalKey(a) !== journalKey(b)) broken.push(`${a} | ${b}`);
    }
    expect(broken).toEqual([]);
  });
  it('the matrix has pairs on both sides (two-sided)', () => {
    let same = 0; let differ = 0;
    for (const a of NAMES) for (const b of NAMES) if (a !== b) (journalNameKey(a) === journalNameKey(b) ? same++ : differ++);
    expect(same).toBeGreaterThan(5);
    expect(differ).toBeGreaterThan(50);
  });
  it('the strict key keeps every word', () => {
    expect(journalNameKey('Law and Medicine')).not.toBe(journalNameKey('Law Medicine'));
    expect(journalNameKey('Law & Medicine')).toBe(journalNameKey('Law and Medicine'));
  });
  it('a The that opens or closes the name does not count, one inside it does (consult round 9)', () => {
    expect(journalNameKey('The Review of Economics and Statistics')).toBe(journalNameKey('Review of Economics and Statistics'));
    expect(journalNameKey('Lancet, The')).toBe(journalNameKey('The Lancet'));
    expect(journalNameKey('Journal of the Royal Society')).not.toBe(journalNameKey('Journal of Royal Society'));
  });
  it('a closing USA after three words and an escaped &amp; do not count (consult round 10)', () => {
    expect(journalNameKey('Proceedings of the National Academy of Sciences, USA')).toBe(journalNameKey('Proceedings of the National Academy of Sciences'));
    expect(journalNameKey('Pediatric Blood &amp; Cancer')).toBe(journalNameKey('Pediatric Blood & Cancer'));
    expect(journalNameKey('Science USA')).not.toBe(journalNameKey('Science'));
  });
});
