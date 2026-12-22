/**
 * Journal-metadata rows of the labelled release set (0.12.0, d-9bf300; rows in ./rows.mjs). The
 * reader is scored on the frozen records in six reference shapes, so QA's release diff measures
 * it on the same records as the name readers.
 *
 * Gate: no class may have more errors than journal-baseline.json (measured on the 0.12.0
 * candidate). The journal name is gated on two counts, wrong and wrong-or-missing, neither of
 * which may rise: a name no longer guessed wrongly and left out instead is an improvement, and
 * a right name lost fails unless another row of its class improved (cross-model consult, 2026-12-22; the owner approved the change of
 * gate). A record-bound reading (the record attached, or another work's record
 * attached) must be exact: its ISSN, its publisher, nothing taken from the other record. The
 * text-only classes (text-issn, page-range) hold names read from text alone.
 */
import { describe, it, expect, jest } from '@jest/globals';
import { readFileSync } from 'node:fs';

jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: async () => { throw new Error('no network in the labelled set'); }, head: async () => ({ status: 404 }), post: async () => { throw new Error('no'); }, isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');
const { JOURNAL_ROWS, JOURNAL_MEASURES, scoreJournalRows, tallyJournal } = await import('./rows.mjs');
const results = await scoreJournalRows(lib);
const byClass = tallyJournal(results);
const baseline = JSON.parse(readFileSync(new URL('./journal-baseline.json', import.meta.url), 'utf8')).classes;

describe('labelled journal rows', () => {
  it('is the frozen set: 486 rows in five classes of six shapes', () => {
    expect(JOURNAL_ROWS.length).toBe(486);
    expect(Object.keys(byClass).sort()).toEqual(Object.keys(baseline).sort());
  });

  /** The gated counts of a class: every measure, with "missing" counted together with "wrong". */
  const gated = (t: any): Record<string, number> => ({
    ...Object.fromEntries(JOURNAL_MEASURES.filter((m: string) => m !== 'journalMissing').map((m: string) => [m, t[m]])),
    journalWrongOrMissing: t.journalWrong + t.journalMissing,
  });
  const worseThan = (now: any, base: any): string[] =>
    Object.entries<any>(now).flatMap(([cls, t]) => Object.entries(gated(t)).filter(([m, n]) => !(n <= gated(base[cls])[m])).map(([m, n]) => `${cls} ${m}: ${gated(base[cls])[m]} -> ${n}`));

  it('no class has more errors than the baseline', () => {
    expect(worseThan(byClass, baseline)).toEqual([]);
  });

  it('the gate fails on a right name lost and on a missing name read wrongly', () => {
    const cls = 'journal/page-range:folded';
    const base = { [cls]: { ...baseline[cls], journalWrong: 3, journalMissing: 5 } };
    const now = (journalWrong: number, journalMissing: number) => worseThan({ [cls]: { ...baseline[cls], journalWrong, journalMissing } }, base).length;
    expect([now(3, 5), now(0, 8), now(3, 6), now(4, 4)]).toEqual([0, 0, 1, 1]);
  });

  it('a record-bound reading is exact: the right ISSN and publisher, nothing from another work', () => {
    const bound = results.filter((r: any) => /^(right|other-record|foreign-issn):/.test(r.row.cls));
    expect(bound.length).toBe(294);
    const bad = bound.filter((r: any) => r.errors.issnWrong || r.errors.publisherWrong || r.errors.takenFromOther || r.errors.journalWrong);
    expect(bad.map((r: any) => `${r.row.cls} ${r.row.note}`)).toEqual([]);
  });

  it('a page range that passes the ISSN check digit is never taken as the ISSN, and is listed', () => {
    const pr = results.filter((r: any) => r.row.cls.startsWith('page-range:'));
    expect(pr.filter((r: any) => r.metadata.issn !== undefined || !(r.metadata.issnTextRejected ?? []).includes('1004-1028')).map((r: any) => `${r.row.cls} ${r.row.note}`)).toEqual([]);
  });
});
