/**
 * v0.9.0 consult round 4 (Sol, 2026-12-17): what may follow a notice name. A full-width colon,
 * bracket or full stop (Chinese 勘误：, 10.12677/ml.2026.14111137 and 10.12677/ML.2025.139016) and
 * the Russian "к статье" ("to the article", 10.31857/S2686954323330019) were read as ordinary
 * works. Controls: the same names opening a work.
 */
import { describe, it, expect } from '@jest/globals';
import * as notices from '../../src/util/notices.js';
const lib: any = await import('../../src/index.js');

const T = '基于语料库的研究';
const R = 'О решениях уравнения Шрёдингера';
const SHAPES = [`勘误：${T}`, `勘误（${T}）`, `勘误【${T}】`, `勘误「${T}」`, '勘误。', `Поправка к статье «${R}»`, `Поправка к статье ${R}`, `Исправление к статье «${R}»`, `Поправка «${R}»`];

describe('separators after a notice name (round 4)', () => {
  it.each(SHAPES)('"%s" is a notice title', (t) => { expect(notices.isNoticeTitle(t)).toBe(true); });
  it.each(SHAPES)('a reference citing "%s" cites a notice', (t) => { expect(notices.referenceIsNotice(`${t}. Doklady. 2023;512:1-2.`)).toBe(true); });
  it('the 勘误： record is not the reference citing the article', () => {
    expect(notices.noticeMismatch(`王明. ${T}. 现代语言学. 2026;14(11):1-5.`, { DOI: '10.1000/n', title: [`勘误：${T}`], issued: { 'date-parts': [[2026]] } })).toBe(true);
  });
  it('the reference citing 勘误: matches the 勘误： record', () => {
    expect(notices.noticeMismatch(`王明. 勘误:${T}. 现代语言学. 2026;14(11):1-5.`, { DOI: '10.1000/n', title: [`勘误：${T}`], issued: { 'date-parts': [[2026]] } })).toBe(false);
  });
  it.each(['Поправка к закону о выборах', 'Поправка к теории возмущений', '勘误学研究'])('control: "%s" is a work', (t) => {
    expect(notices.isNoticeTitle(t)).toBe(false);
  });
});

describe('dedup: a notice and its article are two entries', () => {
  const CONFIG = { threshold: 0.85, authorWeighting: 0.4, titleWeighting: 0.4 };
  const r = (title: string) => ({ id: title, raw_text: title, normalized_title: title, normalized_authors: ['Kozlov, V.'], normalized_year: '2023' }) as any;
  it('stripped "поправка к статье <title>" vs "<title>"', () => {
    expect(lib.calculateSimilarity(r(`поправка к статье ${R.toLowerCase()}`), r(R.toLowerCase()), CONFIG)).toBeLessThan(0.85);
  });
  it('control: the same article twice is one entry', () => {
    expect(lib.calculateSimilarity(r(R), r(R), CONFIG)).toBeGreaterThanOrEqual(0.85);
  });
});
