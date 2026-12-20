/**
 * d-e80e93 (consult v0.8.0 round 1, Sol): after an APA full date ("(2020, May 12)") the journal was
 * read from the first capitalised phrase, an author named in the title; and with any date, a
 * reference with no volume gave its title as the journal. Real examples: the University of
 * Wisconsin-Whitewater APA guide (libguides.uww.edu/apa/articles, read 2026-12-20; entries as its
 * image descriptions spell them). On the 967-reference DOI-pair corpus right names went 596 -> 599,
 * wrong 199 -> 196. Watched failing first on f8e5a1f.
 */
import { describe, it, expect } from '@jest/globals';
import { extractJournalMetadata } from '../../src/index.js';

const journal = async (raw_text: string) => (await extractJournalMetadata({ id: 'r', raw_text } as any, false)).journal;
const GREENBERG = 'The confessions of Marcus Hutchins, the hacker who saved the internet. Wired.';
const FIDLIN = 'Police Chief to send letter on migrant crisis. Whitewater Register.';

describe('the source after an APA date', () => {
  it.each([
    [`Greenberg, A. (2020, May 12). ${GREENBERG}`, 'Wired'],
    [`Greenberg, A. (2020). ${GREENBERG}`, 'Wired'],
    [`Fidlin, D. (2023, December 21). ${FIDLIN}`, 'Whitewater Register'],
    [`Fidlin, D. (2023). ${FIDLIN}`, 'Whitewater Register'],
    ['Hu, W. (2009, September 11). Foreign languages fall as schools look for cuts. The New York Times.', 'The New York Times'],
    ['Hu, W. (2009). Foreign languages fall as schools look for cuts. The New York Times.', 'The New York Times'],
  ])('%s', async (text, want) => {
    expect(await journal(text)).toBe(want);
  });
  it('control: with a volume the journal was and is read (constructed volume)', async () => {
    expect(await journal('Fidlin, D. (2023, December 21). Police Chief to send letter on migrant crisis. Whitewater Register, 12(3), 4.')).toBe('Whitewater Register');
  });
});
