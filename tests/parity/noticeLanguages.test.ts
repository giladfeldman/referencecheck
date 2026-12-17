/**
 * v0.9.0 consult round 1: notice names that are not English, and APS's "Publisher's Note". Each
 * name is from a real Crossref notice title (DOIs in src/util/notices.ts OTHER_NOTICE_NAMES).
 * Real failures: Ódor's "Publisher's Note: Spectral analysis ..." (10.1103/PhysRevE.88.039904)
 * passed for a reference to the article (10.1103/PhysRevE.88.032109), and "Corrección en el
 * artículo de Bonanad et al. ..." (10.1016/j.recesp.2020.09.041) was not read as a notice.
 * One test per name per surface: the record's title, the reference, an article reference against
 * the notice record, and deduplication (as written and with punctuation stripped).
 */
import { describe, it, expect } from '@jest/globals';
import * as notices from '../../src/util/notices.js';
import { calculateSimilarity } from '../../src/dedup/similarity.js';

const T = 'Aspectos diferenciales del tratamiento en pacientes mayores';
const NAMES: Array<[string, string]> = [
  ["Publisher's Note", `Publisher's Note: ${T}`],
  ['Corrección en el artículo', `Corrección en el artículo de Alonso C. et al. «${T}»`],
  ['Fe de erratas', `Fe de erratas: ${T}`],
  ['Berichtigung', `Berichtigung: ${T}`],
  ['Korrigendum', `Korrigendum: ${T}`],
  ['Rectificatif', `Rectificatif: ${T}`],
  ['Errata corrige', `Errata corrige: ${T}`],
  ['Retractación', `Retractación: ${T}`],
  ['Rétractation', `Rétractation: ${T}`],
  ['Retratação', `Retratação: ${T}`],
];
const record = (title: string) => ({ DOI: '10.1000/n', title: [title], author: [{ family: 'Alonso', given: 'C.' }], issued: { 'date-parts': [[2021]] } });
const articleRef = `Alonso, C., & Ruiz, M. (2021). ${T}. Revista Clínica, 12, 1-9.`;
const CONFIG = { threshold: 0.85, authorWeighting: 0.4, titleWeighting: 0.4 };
const r = (title: string) => ({ id: title, raw_text: title, normalized_title: title, normalized_authors: ['Alonso, C.'], normalized_year: '2021' }) as any;
const consumerForm = (t: string) => t.toLowerCase().replace(/[^\w\s]/gu, '').trim();

describe('notice names that are not English', () => {
  it.each(NAMES)('%s: a record title naming it is a notice', (_n, title) => {
    expect(notices.isNoticeTitle(title)).toBe(true);
  });
  it.each(NAMES)('%s: a reference citing it cites a notice', (_n, title) => {
    expect(notices.referenceIsNotice(`${title}. Revista Clínica, 13, 50.`)).toBe(true);
  });
  it.each(NAMES)('%s: the notice record is not the article reference\'s record', (_n, title) => {
    expect(notices.noticeMismatch(articleRef, record(title))).toBe(true);
  });
  it.each(NAMES)('%s: deduplication keeps the notice and the article apart', (_n, title) => {
    expect(calculateSimilarity(r(title), r(T), CONFIG)).toBeLessThan(0.85);
  });
  it.each(NAMES)('%s: and with punctuation stripped', (_n, title) => {
    expect(calculateSimilarity(r(consumerForm(title)), r(consumerForm(T)), CONFIG)).toBeLessThan(0.85);
  });
  it.each([
    ['Corrección de errores en la fabricación de precisión'],
    ['Correção do artigo para submissão'],
    ['Rétractation nécessaire d’un des auteurs'],
  ])('control: "%s" is a work', (title) => {
    expect(notices.isNoticeTitle(title)).toBe(false);
  });
  it('control: the article reference matches the article record', () => {
    expect(notices.noticeMismatch(articleRef, record(T))).toBe(false);
  });
});
