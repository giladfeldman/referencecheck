/**
 * d-dc22fd (consult v0.7.0 rounds 11-12, Sol): the journal-name check dropped real names in Title
 * Case. Measured 2026-12-20 on the 967 real references of the DOI-pair corpus, scored against each
 * work's Crossref journal title: before, 8 right names dropped and 41 misreadings dropped; after,
 * 0 and 39. On 5,000 Crossref journal titles, rejections fell from 641 to 420 (the rest are mostly
 * over 80 characters). Real names below are real journals (Crossref titles); the misreadings are
 * the corpus's own candidates. Watched failing first on 87431e9.
 */
import { describe, it, expect } from '@jest/globals';
import { extractJournalMetadata } from '../../src/index.js';

const fromParser = async (source: string) => (await extractJournalMetadata({ id: 'r', raw_text: '', parsed_data: { source } } as any, false)).journal;

describe('real journal names are kept', () => {
  it.each([
    'The Lancet', 'The Journal of Pediatrics', 'The Behavioral and Brain Sciences', 'The Annals of Mathematical Statistics',
    'Proceedings of the National Academy of Sciences of the USA', 'Journal of the Science of Food and Agriculture',
    'Psychology of Aesthetics, Creativity, and the Arts', 'Applied Psychological Measurement', 'Gastrointestinal Endoscopy',
    'Software Testing Verification and Reliability', 'Studies in Romanticism', 'Studies in the Bible and Antiquity',
  ])('%s', async (name) => {
    expect(await fromParser(name)).toBe(name);
  });
  it('real DOI-free citation: Bland & Altman 1986 is read as The Lancet', async () => {
    const m = await extractJournalMetadata({ id: 'r', raw_text: 'Bland, J. M., & Altman, D. G. (1986). Statistical methods for assessing agreement between two methods of clinical measurement. The Lancet, 327(8476), 307-310.' } as any, false);
    expect(m.journal).toBe('The Lancet');
  });
});

describe('misreadings are still dropped (the corpus\'s own candidates)', () => {
  it.each([
    'review of the literature', 'review from a measurement perspective', 'review and molecular testing', 'Rational choice theory',
    'nature of power and status', 'The weirdest people in the world? Behavioral and Brain Sciences', 'Proceedings of the 2',
    'The Torrance Tests', 'Context and conflict in multiattribute choice', 'Studies show that', 'the value of money',
  ])('%s', async (name) => {
    expect(await fromParser(name)).toBeUndefined();
  });
});
