/**
 * v0.11.0 batch 6 (d-e503ee): OSF preprint servers missing from the registrant list and the
 * address list. Every DOI is a real preprint (api.osf.io provider sample, 2026-12-19; Crossref
 * types each posted-content/preprint and names no institution, so the DOI is the only way to
 * name the server). Every address was probed the same day.
 */
import { describe, it, expect } from '@jest/globals';
import { detectKnownPreprintFromDoi, detectKnownPreprintFromText } from '../../src/index.js';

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
