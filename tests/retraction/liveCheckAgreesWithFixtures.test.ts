/**
 * The live probe (`scripts/live-check.mjs`) and the recorded Crossref fixtures must agree.
 *
 * QA for 0.11.0 (2026-12-20): the probe still expected 10.3892/ol.2018.7943 to be retracted,
 * but that record is the Spandidos retraction NOTICE for 10.3892/ol.2017.7467 (its `update-to`
 * says so), and 0.11.0 deliberately reads a notice as clean. Every offline test was green; only
 * the live run (17 matched, 1 mismatched) showed the probe had gone stale. This test reads the
 * probe's own case list and runs each case that has a recorded fixture through the library, so
 * an expectation that disagrees with the library is caught offline, before a release.
 *
 * Watched failing first against the old probe line
 * `{ doi: '10.3892/ol.2018.7943', retracted: true, ... }`.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crossrefFixture } from '../fixtures/crossrefFixture.js';

const HERE = dirname(fileURLToPath(import.meta.url));
// LIVE_CHECK_PROBE points the test at another copy of the probe (used to watch it fail on the old one).
const PROBE = process.env.LIVE_CHECK_PROBE || join(HERE, '..', '..', 'scripts', 'live-check.mjs');
const FIXTURES = join(HERE, '..', 'fixtures', 'crossref');

const crossrefGetMock = jest.fn<any>();
const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  return { default: { get: axiosGetMock, isAxiosError }, isAxiosError };
});
jest.unstable_mockModule('../../src/http/crossref.js', () => ({ crossrefGet: crossrefGetMock }));

const mod = await import('../../src/retraction/retractionChecker.js');
const checkRetraction = mod.checkRetraction as (doi: string, o?: any) => Promise<any>;

interface ProbeCase { doi: string; retracted: boolean; type?: string }

/** The RETRACTION_CASES block of the probe, read from its source text. */
function probeCases(): ProbeCase[] {
  const src = readFileSync(PROBE, 'utf8');
  const start = src.indexOf('const RETRACTION_CASES = [');
  // The block closes with a line that is only `];` (a note may contain "[Retracted];").
  const end = src.indexOf('\n];', start);
  if (start < 0 || end < 0) throw new Error('RETRACTION_CASES block not found in live-check.mjs');
  const block = src.slice(start, end);
  const out: ProbeCase[] = [];
  const re = /\{\s*doi:\s*'([^']+)',\s*retracted:\s*(true|false)(?:,\s*type:\s*'([^']+)')?/g;
  for (let m = re.exec(block); m; m = re.exec(block)) {
    out.push({ doi: m[1], retracted: m[2] === 'true', type: m[3] });
  }
  return out;
}

/** Recorded fixture file for each DOI (lower-cased), from the record's own DOI field. */
function fixtureByDoi(): Map<string, string> {
  const map = new Map<string, string>();
  for (const f of readdirSync(FIXTURES)) {
    if (!f.endsWith('.json')) continue;
    const doi = JSON.parse(readFileSync(join(FIXTURES, f), 'utf8'))?.message?.DOI;
    if (typeof doi === 'string') map.set(doi.toLowerCase(), f);
  }
  return map;
}

const cases = probeCases();
const byDoi = fixtureByDoi();
const covered = cases.filter((c) => byDoi.has(c.doi.toLowerCase()));

beforeEach(() => {
  crossrefGetMock.mockReset();
  axiosGetMock.mockReset();
  const e: any = new Error('offline');
  e.isAxiosError = true;
  e.response = { status: 503 };
  axiosGetMock.mockRejectedValue(e);
});

describe('live-check.mjs expectations agree with the recorded fixtures', () => {
  it('the probe list was read and most of it has a recorded fixture (no empty pass)', () => {
    expect(cases.length).toBeGreaterThanOrEqual(12);
    expect(covered.length).toBeGreaterThanOrEqual(10);
  });

  it.each(covered.map((c) => [c.doi, c] as const))('%s', async (_doi, c) => {
    crossrefGetMock.mockResolvedValue(crossrefFixture(byDoi.get(c.doi.toLowerCase())!));
    const r = await checkRetraction(c.doi, { checkReplacement: false });
    expect(r.isRetracted).toBe(c.retracted);
    if (c.retracted && c.type) expect(r.retractionType).toBe(c.type);
  });
});
