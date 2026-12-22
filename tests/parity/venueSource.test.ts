/**
 * d-c984f9 (0.12.0): the source of the venue returned, and the sources that name another one, so a
 * caller can abstain instead of screening a silently chosen journal.
 */
import { describe, it, expect } from '@jest/globals';
import { extractJournalMetadata, checkBeallsList, determineVerdict } from '../../src/index.js';

const get = (ref: Record<string, unknown>) => extractJournalMetadata({ id: 'r', raw_text: 'Smith, J. (2020). A work.', ...ref } as any, false);
const NATURE = { 'container-title': ['Nature'], ISSN: ['0028-0836'], publisher: 'Springer Science and Business Media LLC' };

describe('venueSource and venueConflicts', () => {
  it('a Crossref record is the source; a text naming another journal is a conflict', async () => {
    const m = await get({ parsed_data: { source: 'Science' }, doi_crossref_data: NATURE });
    expect(m).toMatchObject({ journal: 'Nature', venueSource: 'crossref' });
    expect(m.venueConflicts).toEqual([{ source: 'text', reason: 'another_name', journal: 'Science', issns: [] }]);
  });
  it('a journal read from the text alone says so', async () => {
    expect(await get({ parsed_data: { source: 'Alpha Review' } })).toMatchObject({ journal: 'Alpha Review', venueSource: 'text' });
  });
  it('nothing named: no source', async () => {
    expect((await get({})).venueSource).toBeUndefined();
  });
  it.each([
    ['Proc Natl Acad Sci', 'Proceedings of the National Academy of Sciences'],
    ['J. Opt. Soc. Am', 'Journal of the Optical Society of America A'],
    ['Genom Proteom Bioinf', 'Genomics, Proteomics & Bioinformatics'],
    ['Trends Cogn Sci', 'Trends in Cognitive Sciences'],
  ])('a short form is no conflict: %s', async (source, full) => {
    const m = await get({ parsed_data: { source }, doi_crossref_data: { 'container-title': [full], ISSN: ['0028-0836'] } });
    expect(m).toMatchObject({ journal: full, venueSource: 'crossref' });
    expect(m.venueConflicts).toBeUndefined();
  });
  it('another section of a journal is a conflict (Phys. Rev. B against D)', async () => {
    const m = await get({ parsed_data: { source: 'Phys. Rev. B' }, doi_crossref_data: { 'container-title': ['Physical Review D'], ISSN: ['0028-0836'] } });
    expect(m.venueConflicts).toHaveLength(1);
  });
  it('an ISSN of another journal in the text is a conflict', async () => {
    const m = await get({ raw_text: 'Smith, J. (2020). A work. Alpha Review. ISSN 1932-6203.', doi_crossref_data: NATURE });
    expect(m.venueConflicts).toEqual([expect.objectContaining({ source: 'text', reason: 'no_issn_in_common', issns: ['1932-6203'] })]);
  });
  it('sources that disagree give one venue, never a mixed one: every check screens the same journal', async () => {
    // The text names a publisher on Beall's list; the record is Nature's. The verdict is on Nature.
    const m = await get({ raw_text: 'Smith, J. (2020). A work. Alpha Review. ISSN 1932-6203. Published by OMICS International.', parsed_data: { source: 'Alpha Review' }, doi_crossref_data: NATURE });
    expect(m).toMatchObject({ journal: 'Nature', issn: '0028-0836', publisher: NATURE.publisher, venueSource: 'crossref' });
    expect(m.venueConflicts).toHaveLength(1);
    expect(checkBeallsList('OMICS International')).toBe(true);
    const v = determineVerdict(checkBeallsList(m.publisher!), { found: false }, { isPredatory: false, confidence: 0, indicators: [], details: [] }, m.publisher);
    expect(v.isPredatory).toBe(false);
  });
});
