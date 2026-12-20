/**
 * d-322f26 (consult 2026-12-09 v0.5.0 round 3, Sonnet): a mutation test for every Crossref-record
 * reader. Each reader gets a RECORDED record whose real answer is a finding; then each field (every
 * top-level field, and every field of each update and relation entry) is replaced by null, {}, [null],
 * [{}], a wrong type, or another work's value (from not-retracted.json, 10.1038/nature12373). The
 * reader must keep the finding or say it could not check: never a clean, complete answer, and never
 * a throw. Every other source answers "nothing found", so the record is the only evidence.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { crossrefFixture } from '../fixtures/crossrefFixture.js';
import { readFileSync } from 'node:fs';

const crossrefGetMock = jest.fn<any>();
jest.unstable_mockModule('../../src/http/crossref.js', () => ({ crossrefGet: crossrefGetMock }));
const NO_EOC = JSON.parse(readFileSync('tests/fixtures/europepmc/not-found.json', 'utf8'));
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const get = async (url: string) => {
    const u = String(url);
    if (u.includes('eutils.ncbi.nlm.nih.gov')) return { status: 200, data: { esearchresult: { count: '0', idlist: [] } } };
    if (u.includes('europepmc')) return { status: 200, data: NO_EOC };
    throw Object.assign(new Error('nf'), { isAxiosError: true, response: { status: 404 } });
  };
  const api = { get, head: async () => ({ status: 404, headers: {} }), post: async () => { throw new Error('no'); }, isAxiosError };
  return { default: api, ...api };
});
const { checkRetractionDetailed } = await import('../../src/retraction/retractionChecker.js');
const { checkReferenceForRepliesDetailed } = await import('../../src/replies/citationRepliesService.js');
const { checkReferenceForEOCDetailed } = await import('../../src/expressionOfConcern/expressionOfConcernService.js');

const OTHER = crossrefFixture('not-retracted.json').data.message;

/** A reader: its recorded positive fixture, and whether a result keeps the finding / is complete. */
type Reader = { name: string; fixture: string; run: (doi: string) => Promise<{ found: boolean; complete: boolean }> };
const READERS: Reader[] = [
  { name: 'retraction', fixture: 'retracted-plain-title.json', run: async (doi) => {
    const r: any = await checkRetractionDetailed(doi, { sources: ['crossref'] } as any);
    return { found: !!r.retraction?.isRetracted, complete: !!r.complete };
  } },
  { name: 'replies (errata)', fixture: 'corrected.json', run: async (doi) => {
    const r: any = await checkReferenceForRepliesDetailed({ id: 'r', raw_text: 'x', doi } as any);
    return { found: r.issues.some((i: any) => i.code === 'HAS_ERRATA'), complete: !!r.complete };
  } },
  { name: 'replies (author reply)', fixture: 'has-reply.json', run: async (doi) => {
    const r: any = await checkReferenceForRepliesDetailed({ id: 'r', raw_text: 'x', doi } as any);
    return { found: r.issues.some((i: any) => i.code === 'HAS_AUTHOR_REPLY'), complete: !!r.complete };
  } },
  { name: 'expression of concern', fixture: 'eoc-publisher.json', run: async (doi) => {
    const r: any = await checkReferenceForEOCDetailed({ id: 'r', raw_text: 'x', doi } as any);
    return { found: r.issues.length > 0, complete: !!r.complete };
  } },
];

const MUTANTS: Array<[string, (other: unknown) => unknown]> = [
  ['null', () => null], ['{}', () => ({})], ['[null]', () => [null]], ['[{}]', () => [{}]],
  ['wrong type', (o) => (typeof o === 'number' ? 'x' : 42)], ['another work', (o) => o],
];

/** Every mutation site: [label, apply(record, value)], with the other work's value at that site. */
function sites(rec: any): Array<[string, (r: any, v: unknown) => void, unknown]> {
  const out: Array<[string, (r: any, v: unknown) => void, unknown]> = [];
  // "Another work" only where the other record has the field (an absent field is a true clean answer),
  // and inside an entry only for its DOI: another string as a `type` is an unknown type, rightly no finding.
  for (const k of Object.keys(rec)) out.push([k, (r, v) => { r[k] = v; }, OTHER[k]]);
  for (const list of ['updated-by', 'update-to']) {
    (rec[list] ?? []).forEach((e: any, i: number) => {
      for (const f of Object.keys(e ?? {})) out.push([`${list}[${i}].${f}`, (r, v) => { r[list][i][f] = v; }, f === 'DOI' ? OTHER.DOI : undefined]);
    });
  }
  for (const [rel, entries] of Object.entries(rec.relation ?? {})) {
    (entries as any[]).forEach((e: any, i: number) => {
      for (const f of Object.keys(e ?? {})) out.push([`relation.${rel}[${i}].${f}`, (r, v) => { r.relation[rel][i][f] = v; }, f === 'id' ? OTHER.DOI : undefined]);
    });
  }
  return out;
}

beforeEach(() => crossrefGetMock.mockReset());

describe.each(READERS)('$name: a damaged field never turns the recorded finding into a clean, complete answer', (reader) => {
  const body = crossrefFixture(reader.fixture).data;
  const doi: string = body.message.DOI;
  it('control: the recorded record gives the finding, complete', async () => {
    crossrefGetMock.mockResolvedValue({ status: 200, data: body });
    expect(await reader.run(doi)).toEqual({ found: true, complete: true });
  });
  it('every field, every damage', async () => {
    const bad: string[] = [];
    let cases = 0;
    for (const [label, apply, other] of sites(body.message)) {
      for (const [mname, mutant] of MUTANTS) {
        if (mname === 'another work' && other === undefined) continue;
        // An empty object where the record holds an object (relation {}) is a true "none".
        const orig = label.split('.').reduce((o: any, k) => o?.[k], body.message);
        if (mname === '{}' && orig && typeof orig === 'object' && !Array.isArray(orig)) continue;
        if (mname === 'another work' && other && typeof other === 'object' && Object.keys(other).length === 0) continue;
        const copy = JSON.parse(JSON.stringify(body));
        apply(copy.message, mutant(other));
        crossrefGetMock.mockResolvedValue({ status: 200, data: copy });
        cases++;
        try {
          const r = await reader.run(doi);
          if (!r.found && r.complete) bad.push(`${label} := ${mname} -> clean and complete`);
        } catch (e: any) {
          bad.push(`${label} := ${mname} -> threw ${e?.message}`);
        }
      }
    }
    expect(cases).toBeGreaterThan(50); // the walk reached the record (a broken walk finds nothing)
    expect(bad).toEqual([]);
  }, 120000);
});
