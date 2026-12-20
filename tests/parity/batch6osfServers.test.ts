/**
 * v0.11.0 batch 6 (d-e503ee): OSF preprint servers missing from the registrant list and the
 * address list. Every DOI is a real preprint (api.osf.io provider sample, 2026-12-19; Crossref
 * types each posted-content/preprint and names no institution, so the DOI is the only way to
 * name the server). Every address was probed the same day.
 */
import { describe, it, expect, jest } from '@jest/globals';

// The detailed check reads a known-server preprint's Crossref record for its published version
// (d-0d6bea); none is held here (404), so the server reading is all these tests exercise.
jest.unstable_mockModule('../../src/http/crossref.js', () => ({
  crossrefGet: async () => { throw Object.assign(new Error('nf'), { isAxiosError: true, response: { status: 404 } }); },
}));
const { detectKnownPreprintFromDoi, detectKnownPreprintFromText } = await import('../../src/index.js');

describe('OSF servers registered under their own Crossref prefix', () => {
  it.each([
    ['10.1149/osf.io/epjr8_v1', 'ECSarXiv'],
    ['10.31220/osf.io/tzcfj', 'AgriXiv'],
    ['10.35543/osf.io/5a6by', 'IndiaRxiv'],
  ])('%s -> %s', (doi, server) => {
    expect(detectKnownPreprintFromDoi(doi)).toBe(server);
  });
  it('control: an Electrochemical Society journal article (10.1149/1945-7111/abd2d8) is not ECSarXiv', () => {
    expect(detectKnownPreprintFromDoi('10.1149/1945-7111/abd2d8')).toBeNull();
  });
});

describe('OSF server addresses', () => {
  it.each([
    ['https://osf.io/preprints/ecsarxiv/epjr8', 'ECSarXiv'],
    ['https://osf.io/preprints/agrixiv/tzcfj', 'AgriXiv'],
    ['https://osf.io/preprints/indiarxiv/5a6by', 'IndiaRxiv'],
    ['https://osf.io/preprints/lawarchive/4r3nf', 'Law Archive'],
    ['https://osf.io/preprints/ecoevorxiv/azytc', 'EcoEvoRxiv'],
    ['https://ecsarxiv.org/epjr8', 'ECSarXiv'],
    ['https://frenxiv.org/abcde', 'Frenxiv'],
    ['https://marxiv.org/abcde', 'MarXiv'],
    ['https://arabixiv.org/abcde', 'Arabixiv'],
  ])('%s -> %s', (text, server) => {
    expect(detectKnownPreprintFromText(text)).toBe(server);
  });
  it.each(['https://agrixiv.org/abcde', 'https://mediarxiv.org/abcde', 'https://osf.io/preprints/thesiscommons/6wdc3'])(
    'not read as a server address (unrelated site or theses): %s', (text) => {
      expect(detectKnownPreprintFromText(text)).toBeNull();
    });
});

describe('AgriXiv and IndiaRxiv preprints registered off OSF (consult 2026-12-20 round 4)', () => {
  // Real: a Crossref sample of 100 per OSF prefix found non-osf.io DOIs only under 10.31220
  // (50 of 100: agriRxiv.<year>.<n>, on CABI) and 10.35543 (6 of 100: indiarxiv.<n>, on
  // ops.iihr.res.in); each posted-content/preprint.
  it.each([
    ['10.31220/agriRxiv.2022.00146', 'AgriXiv'],
    ['10.31220/agrirxiv.2020.00019', 'AgriXiv'],
    ['10.35543/indiarxiv.50', 'IndiaRxiv'],
    ['10.35543/indiarxiv14', 'IndiaRxiv'],
  ])('%s -> %s', (doi, server) => {
    expect(detectKnownPreprintFromDoi(doi)).toBe(server);
  });
  it.each([
    // Crossref's own resource URLs of the records above.
    ['https://ops.iihr.res.in/index.php/IndiaRxiv/preprint/view/50', 'IndiaRxiv'],
    ['http://www.cabidigitallibrary.org/doi/10.31220/agriRxiv.2020.00019', 'AgriXiv'],
  ])('%s -> %s', (text, server) => {
    expect(detectKnownPreprintFromText(text)).toBe(server);
  });
  it('constructed control: another journal on the same institute host is no preprint address', () => {
    expect(detectKnownPreprintFromText('https://ops.iihr.res.in/index.php/OtherJournal/article/view/5')).toBeNull();
  });
});

describe('SportRxiv and AgriXiv homes off OSF (consult 2026-12-20 round 5)', () => {
  // Real, read 2026-12-20: 10.51224 is shared (a 60-record sample: 50 SportRxiv preprints
  // srxiv.<n> / sportrxiv.<n> on sportrxiv.org, 10 STORK journal and book records).
  it.each([
    ['10.51224/SRXIV.141', 'SportRxiv'],
    ['10.51224/sportrxiv.12', 'SportRxiv'],
  ])('%s -> %s', (doi, server) => {
    expect(detectKnownPreprintFromDoi(doi)).toBe(server);
  });
  it.each(['10.51224/cik.2026.5', '10.51224/b1003'])('control: STORK record %s is no preprint', (doi) => {
    expect(detectKnownPreprintFromDoi(doi)).toBeNull();
  });
  it.each([
    // Reference 27 of 10.3389/fspor.2025.1710224; Crossref's resource URL of 10.51224/SRXIV.141.
    ['https://sportrxiv.org/index.php/server/preprint/view/141', 'SportRxiv'],
    // Reference 65 of 10.3390/ani13020234 (agriRxiv's earlier CABI address), and the current
    // mirror of 10.31220/agriRxiv.2021.00090.
    ['https://agrirxiv.org/search-details/?pan=20210434722', 'AgriXiv'],
    ['https://agrixiv.agrijournal.com.cn/en/article/doi/10.31220/agriRxiv.2021.00090', 'AgriXiv'],
  ])('%s -> %s', (text, server) => {
    expect(detectKnownPreprintFromText(text)).toBe(server);
  });
  it('control: a STORK journal page is no preprint address', () => {
    expect(detectKnownPreprintFromText('https://storkjournals.org/index.php/cik/article/view/12')).toBeNull();
  });
});

describe('a link naming an OSF server that shares the OSF Preprints DOI (consult 2026-12-20 round 6)', () => {
  // Real: Law Archive's 10.31219/osf.io/4r3nf_v1 carries the shared 10.31219 prefix.
  it('real 10.31219/osf.io/4r3nf_v1 with its Law Archive link: named Law Archive (was: OSF Preprints)', async () => {
    const { checkReferenceForPreprintDetailed } = await import('../../src/index.js');
    const r = await checkReferenceForPreprintDetailed({ doi: '10.31219/osf.io/4r3nf_v1', url: 'https://osf.io/preprints/lawarchive/4r3nf' } as any);
    expect(r.issues[0]?.description).toMatch(/a Law Archive preprint/);
  });
  it('control: the DOI alone stays OSF Preprints', async () => {
    const { checkReferenceForPreprintDetailed } = await import('../../src/index.js');
    const r = await checkReferenceForPreprintDetailed({ doi: '10.31219/osf.io/4r3nf_v1' } as any);
    expect(r.issues[0]?.description).toMatch(/an? OSF Preprints preprint/);
  });
  it('constructed control: a PsyArXiv link next to an OSF Preprints DOI does not rename it', async () => {
    const { checkReferenceForPreprintDetailed } = await import('../../src/index.js');
    const r = await checkReferenceForPreprintDetailed({ doi: '10.31219/osf.io/4r3nf_v1', url: 'https://osf.io/preprints/psyarxiv/abcde' } as any);
    expect(r.issues[0]?.description).toMatch(/OSF Preprints preprint/);
  });
});
