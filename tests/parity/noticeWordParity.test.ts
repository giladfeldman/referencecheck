/**
 * Parity matrix for the English notice words (0.9.0 review, R1): the words are written in several
 * patterns (NOTICE_START, NOTICE_WORDS, LEADING_NOTICE_WORD and the English-word test in
 * src/util/notices.ts, BARE_NOTICE in src/dedup/similarity.ts). Each word must be read the same
 * way by every path: a notice title, a notice reference, the record word a reference must write,
 * and a stripped dedup twin. Watched failing for "addenda" before consult round 5.
 */
import { describe, it, expect } from '@jest/globals';
import * as notices from '../../src/util/notices.js';
const lib: any = await import('../../src/index.js');

const WORDS = ['Erratum', 'Errata', 'Corrigendum', 'Corrigenda', 'Correction', 'Addendum', 'Addenda', 'Retraction', 'Withdrawal'];
const T = 'A theory of everything in particular';
const CONFIG = { threshold: 0.85, authorWeighting: 0.4, titleWeighting: 0.4 };
const r = (t: string) => ({ id: t, raw_text: t, normalized_title: t, normalized_authors: ['Smith, J.'], normalized_year: '2020' }) as any;

describe.each(WORDS)('%s', (w) => {
  it('title "<W>: <title>" is a notice', () => { expect(notices.isNoticeTitle(`${w}: ${T}`)).toBe(true); });
  it('title "<W> to <title>" is a notice', () => { expect(notices.isNoticeTitle(`${w} to ${T}`)).toBe(true); });
  it('a reference citing it cites a notice', () => { expect(notices.referenceIsNotice(`Smith J. ${w}: ${T}. J Things. 2020;5:1-2.`)).toBe(true); });
  it('its record matches a reference writing the word', () => {
    expect(notices.noticeMismatch(`Smith J. ${w}: ${T}. J Things. 2020;5:1-2.`, { DOI: '10.1000/n', title: [`${w}: ${T}`], issued: { 'date-parts': [[2020]] } })).toBe(false);
  });
  it('its record is not the article reference\'s record', () => {
    expect(notices.noticeMismatch(`Smith J. ${T}. J Things. 2019;4:1-20.`, { DOI: '10.1000/n', title: [`${w}: ${T}`], issued: { 'date-parts': [[2020]] } })).toBe(true);
  });
  it('dedup: stripped "<w> <title>" and "<title>" are two entries', () => {
    expect(lib.calculateSimilarity(r(`${w.toLowerCase()} ${T.toLowerCase()}`), r(T.toLowerCase()), CONFIG)).toBeLessThan(0.85);
  });
});
