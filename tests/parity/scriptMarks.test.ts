/**
 * 0.9.0 marks that do not change a word.
 *
 * d-08b392: Syriac vowel points and other optional Syriac marks (U+0730-074A), and the Arabic marks
 * U+08CA-08D2 (Quranic annotation, sukun below, large dots and circles), are optional
 * vocalisation, as the Hebrew points and Arabic harakat already were: a title written with them
 * folds to the same words as without. Decided per mark from the Unicode character names; each is
 * one test. Control: Arabic hamza above (U+0654) spells another letter and is kept.
 *
 * d-035dff: a kana voicing mark (dakuten U+3099, handakuten U+309A) is part of one kana, not a
 * letter of its own: the title word-length rules count voiced and unvoiced kana alike, as their
 * romanisations ("ka", "ga") are the same length. Hangul is still counted by its letters (jamo),
 * as decided in the 2026-12-09 consult (d-57ee84 checks Korean matching).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { foldForMatch, matchLength } from '../../src/util/normalize.js';

const SYRIAC_WORD = '\u0715\u0712\u072A'; // three Syriac letters
const ARABIC_WORD = '\u0643\u062A\u0628'; // kataba
const SYRIAC = [0x0730, 0x0731, 0x0732, 0x0733, 0x0734, 0x0735, 0x0736, 0x0737, 0x0738, 0x0739, 0x073A, 0x073B, 0x073C, 0x073D, 0x073E, 0x073F, 0x0740, 0x0741, 0x0742, 0x0743, 0x0744, 0x0745, 0x0746, 0x0747, 0x0748, 0x0749, 0x074A];
const ARABIC = [0x08CA, 0x08CB, 0x08CC, 0x08CD, 0x08CE, 0x08CF, 0x08D0, 0x08D1, 0x08D2];

describe('d-08b392: optional Syriac and Arabic marks fold away', () => {
  for (const cp of SYRIAC) {
    it(`Syriac U+${cp.toString(16).toUpperCase().padStart(4, '0')}`, () => {
      const marked = SYRIAC_WORD[0] + String.fromCodePoint(cp) + SYRIAC_WORD.slice(1);
      expect(foldForMatch(marked)).toBe(foldForMatch(SYRIAC_WORD));
    });
  }
  for (const cp of ARABIC) {
    it(`Arabic U+${cp.toString(16).toUpperCase().padStart(4, '0')}`, () => {
      const marked = ARABIC_WORD[0] + String.fromCodePoint(cp) + ARABIC_WORD.slice(1);
      expect(foldForMatch(marked)).toBe(foldForMatch(ARABIC_WORD));
    });
  }
  it('control: Arabic hamza above (U+0654) is kept', () => {
    expect(foldForMatch('\u0627\u0654\u0645\u0644')).not.toBe(foldForMatch('\u0627\u0645\u0644'));
  });
  it('control: the folded words are not empty', () => {
    expect(foldForMatch(SYRIAC_WORD).length).toBe(3);
    expect(foldForMatch(ARABIC_WORD).length).toBe(3);
  });
});

describe('d-035dff: a kana voicing mark is not a letter of its own', () => {
  const cases: Array<[string, string, string]> = [
    ['hiragana dakuten (ga)', '\u304C\u304F', '\u304B\u304F'],
    ['hiragana handakuten (pa)', '\u3071\u304F', '\u306F\u304F'],
    ['katakana dakuten (de)', '\u30C7\u30FC\u30BF', '\u30C6\u30FC\u30BF'],
    ['katakana handakuten (pa)', '\u30D1\u30F3', '\u30CF\u30F3'],
    ['decomposed input (ka + U+3099)', '\u304B\u3099\u304F', '\u304B\u304F'],
    ['halfwidth katakana (ga)', '\uFF76\uFF9E\uFF78', '\uFF76\uFF78'],
  ];
  for (const [name, voiced, plain] of cases) {
    it(name, () => {
      expect(matchLength(foldForMatch(voiced))).toBe(matchLength(foldForMatch(plain)));
    });
  }
  it('control: Hangul counts its letters ("\uACFC\uD559" is five)', () => {
    expect(matchLength('\uACFC\uD559')).toBe(5);
  });
  it('control: Latin counts letters', () => {
    expect(matchLength('study')).toBe(5);
  });
  it('every word-length rule in src uses matchLength (no hand-counted NFKD length)', () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.ts')) files.push(p); } };
    walk('src');
    expect(files.length).toBeGreaterThan(10);
    const hits = files.filter((f) => /normalize\('NFKD'\)\]\.length/.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
});
