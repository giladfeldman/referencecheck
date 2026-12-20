/**
 * A name served escaped (found 2026-12-20 while building journal rows for the labelled set,
 * d-9bf300): Crossref serves some container titles with "&amp;" for "&", and every reader passed
 * the escape on. One decoder (src/util/entities.ts) now serves every reader; one probe per reader.
 *
 * REAL: tests/fixtures/crossref/multi-update-severity.json (recorded; its container-title is
 * "Online Journal of Dentistry &amp; Oral Health"), and the live record 10.24966/dohc-6783/100009,
 * whose container-title Crossref served as "Dentistry: Oral Health &amp; Cosmesis" (2026-12-20).
 */
import { describe, it, expect, jest } from '@jest/globals';
import fs from 'node:fs';

const getMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: getMock, head: async () => ({ status: 404, headers: {} }), post: async () => { throw new Error('no'); }, isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');
const { cleanAbstractMarkup } = await import('../../src/abstract/index.js');
const { decodeEntities } = await import('../../src/util/entities.js');
const { journalNameKey } = await import('../../src/predatory/openAlex.js');

const recorded = JSON.parse(fs.readFileSync('tests/fixtures/crossref/multi-update-severity.json', 'utf8'));
const RECORD = recorded.message ?? recorded;
const LIVE = { ...RECORD, DOI: '10.24966/dohc-6783/100009', 'container-title': ['Dentistry: Oral Health &amp; Cosmesis'] };

describe('a name served escaped', () => {
  it('REAL the journal reader prints the recorded journal name decoded', async () => {
    expect(RECORD['container-title'][0]).toBe('Online Journal of Dentistry &amp; Oral Health');
    const r = await lib.extractJournalMetadata({ raw_text: 'Ref.', doi: RECORD.DOI, doi_crossref_data: RECORD }, false);
    expect(r.journal).toBe('Online Journal of Dentistry & Oral Health');
  });

  it("REAL (live value) the journal reader prints 10.24966/dohc-6783/100009's journal decoded", async () => {
    const r = await lib.extractJournalMetadata({ raw_text: 'Ref.', doi: LIVE.DOI, doi_crossref_data: LIVE }, false);
    expect(r.journal).toBe('Dentistry: Oral Health & Cosmesis');
  });

  it('CONSTRUCTED the journal reader decodes a publisher and a name the text gave', async () => {
    const r = await lib.extractJournalMetadata({ raw_text: 'Ref.', parsed_data: { source: 'Research &amp; Reviews' }, doi_crossref_data: undefined }, false);
    expect(r.journal).toBe('Research & Reviews');
    const p = await lib.extractJournalMetadata({ raw_text: 'Ref.', doi: RECORD.DOI, doi_crossref_data: { ...RECORD, publisher: 'Iris &amp; Co' } }, false);
    expect(p.publisher).toBe('Iris & Co');
  });

  it("REAL the DOI matcher's result carries the record's journal decoded", async () => {
    getMock.mockReset();
    getMock.mockImplementation(async (url: string, cfg: any) => {
      if (String(url).endsWith('/works') && cfg?.params) return { status: 200, data: { message: { items: [{ ...RECORD, score: 90 }] } }, headers: {} };
      throw Object.assign(new Error('404'), { isAxiosError: true, response: { status: 404, data: 'Resource not found.', headers: {} } });
    });
    const authors = (RECORD.author ?? []).map((a: any) => `${a.family}, ${String(a.given ?? '').slice(0, 1)}.`).join(', ');
    const year = (RECORD.issued ?? RECORD.published)['date-parts'][0][0];
    const r = await lib.findDOIFromReference(`${authors} (${year}). ${RECORD.title[0]}. Online Journal of Dentistry & Oral Health.`);
    expect(r?.doi?.toLowerCase()).toBe(RECORD.DOI.toLowerCase());
    expect(r?.journal).toBe('Online Journal of Dentistry & Oral Health');
  });

  it("CONSTRUCTED Beall's list: an escaped publisher name matches its listed entry", () => {
    expect(lib.checkBeallsList('Scientific & Academic Publishing')).toBe(true);
    expect(lib.checkBeallsList('Scientific &amp; Academic Publishing')).toBe(true);
    expect(lib.checkBeallsList('Scientific &#38; Academic Publishing')).toBe(true);
    // Control: a name the list does not hold.
    expect(lib.checkBeallsList('Scientific &amp; Unlisted Press')).toBe(false);
  });

  it('CONSTRUCTED journal-name keys: a numeric reference is the character too', () => {
    expect(journalNameKey('Dentistry: Oral Health &#38; Cosmesis')).toBe(journalNameKey('Dentistry: Oral Health & Cosmesis'));
    expect(lib.journalKey('Dentistry: Oral Health &#x26; Cosmesis')).toBe(lib.journalKey('Dentistry: Oral Health & Cosmesis'));
  });

  it('CONSTRUCTED an abstract keeps an unknown name as written, and decodes once', () => {
    expect(cleanAbstractMarkup('Shown by &constructor; and &toString; here.')).toBe('Shown by &constructor; and &toString; here.');
    expect(cleanAbstractMarkup('A &amp;lt; B')).toBe('A &lt; B');
  });

  it('the decoder: references to no character are kept; non-strings pass through', () => {
    expect(decodeEntities('&#x110000; &#0065; &AMP; &foo;')).toBe('&#x110000; A & &foo;');
    expect(decodeEntities(undefined)).toBeUndefined();
  });
});
