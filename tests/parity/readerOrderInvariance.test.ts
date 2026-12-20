/**
 * d-825ee9 (consult 2026-12-09 round 6, both seats): order invariance over RECORDED records. Every
 * list in a recorded Crossref record (updated-by, update-to, each relation list, author, ...) is
 * reversed and rotated; each reader's answer must not change. The record-of-another-DOI and
 * unreadable-field guards are fuzzed by readerMutation.test.ts (d-322f26).
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { crossrefFixture } from '../fixtures/crossrefFixture.js';
import { readFileSync, readdirSync } from 'node:fs';

const crossrefGetMock = jest.fn<any>();
jest.unstable_mockModule('../../src/http/crossref.js', () => ({ crossrefGet: crossrefGetMock }));
const NO_HITS = JSON.parse(readFileSync('tests/fixtures/europepmc/not-found.json', 'utf8'));
let epmcBody: any = NO_HITS;
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const get = async (url: string) => {
    const u = String(url);
    if (u.includes('eutils.ncbi.nlm.nih.gov')) return { status: 200, data: { esearchresult: { count: '0', idlist: [] } } };
    if (u.includes('europepmc')) return { status: 200, data: epmcBody };
    throw Object.assign(new Error('nf'), { isAxiosError: true, response: { status: 404 } });
  };
  const api = { get, head: async () => ({ status: 404, headers: {} }), post: async () => { throw new Error('no'); }, isAxiosError };
  return { default: api, ...api };
});
const { checkRetractionDetailed } = await import('../../src/retraction/retractionChecker.js');
const { checkReferenceForRepliesDetailed } = await import('../../src/replies/citationRepliesService.js');
const { checkReferenceForEOCDetailed } = await import('../../src/expressionOfConcern/expressionOfConcernService.js');

const READERS: Array<[string, (doi: string) => Promise<unknown>]> = [
  ['retraction', (doi) => checkRetractionDetailed(doi, { sources: ['crossref'] } as any)],
  ['replies', (doi) => checkReferenceForRepliesDetailed({ id: 'r', raw_text: 'x', doi } as any)],
  ['expression of concern', (doi) => checkReferenceForEOCDetailed({ id: 'r', raw_text: 'x', doi } as any)],
];
// Every recorded Crossref work record (the retraction/ subfolder holds notices of other shapes).
const FIXTURES = readdirSync('tests/fixtures/crossref').filter((f) => f.endsWith('.json'));

/** Every list in the record with two or more entries, by path. */
function lists(o: any, path: string[] = [], out: string[][] = []): string[][] {
  if (Array.isArray(o)) {
    // A date's [year, month, day] is a tuple, not a list whose order is free.
    if (o.length >= 2 && path[path.length - 2] !== 'date-parts') out.push(path);
    o.forEach((e, i) => lists(e, [...path, String(i)], out));
  } else if (o && typeof o === 'object') {
    for (const k of Object.keys(o)) lists(o[k], [...path, k], out);
  }
  return out;
}
const at = (o: any, p: string[]) => p.reduce((x, k) => x[k], o);
const stable = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'string' && /^\d{4}-\d\d-\d\dT/.test(x) ? '<time>' : x));

beforeEach(() => { crossrefGetMock.mockReset(); epmcBody = NO_HITS; });

describe.each(READERS)('%s: reordering a list in a recorded record does not change the answer', (_name, run) => {
  it.each(FIXTURES)('%s', async (file) => {
    const body = crossrefFixture(file).data;
    const doi: string = body.message.DOI;
    crossrefGetMock.mockResolvedValue({ status: 200, data: body });
    const base = stable(await run(doi));
    const bad: string[] = [];
    for (const p of lists(body.message)) {
      for (const [how, f] of [['reversed', (a: any[]) => a.reverse()], ['rotated', (a: any[]) => a.push(a.shift())]] as const) {
        const copy = JSON.parse(JSON.stringify(body));
        f(at(copy.message, p));
        crossrefGetMock.mockResolvedValue({ status: 200, data: copy });
        if (stable(await run(doi)) !== base) bad.push(`${p.join('.')} ${how}`);
      }
    }
    expect(bad).toEqual([]);
  }, 120000);
});

// The Europe PMC reader: eoc-in.json is a recorded hit carrying two concern entries.
/** CONSTRUCTED from eoc-in.json: a second concern link on the hit, and a second hit of the same
 * DOI (a preprint record, as Europe PMC holds) with its own concern link. */
function twoHits(): any {
  const body = JSON.parse(readFileSync('tests/fixtures/europepmc/eoc-in.json', 'utf8'));
  const hit = body.resultList.result[0];
  hit.commentCorrectionList.commentCorrection.push({ source: 'MED', id: '30000001', type: 'Expression of concern in', orderIn: 2 });
  const other = JSON.parse(JSON.stringify(hit));
  other.pmid = '20000002'; other.id = 'PPR000002'; other.source = 'PPR';
  other.commentCorrectionList.commentCorrection = [{ source: 'MED', id: '30000003', type: 'Expression of concern in', orderIn: 1 }];
  body.resultList.result.push(other);
  body.hitCount = 2;
  return body;
}
describe.each([
  ['eoc-in.json (recorded)', () => JSON.parse(readFileSync('tests/fixtures/europepmc/eoc-in.json', 'utf8'))],
  ['two hits, three concern links (constructed)', twoHits],
] as const)('expression of concern: reordering a list in a Europe PMC record does not change the answer', (label, make) => {
  it(label, async () => {
    const body = make();
    const doi: string = body.resultList.result[0].doi;
    crossrefGetMock.mockRejectedValue(Object.assign(new Error('nf'), { isAxiosError: true, response: { status: 404 } }));
    const run = READERS[2][1];
    epmcBody = body;
    const base = stable(await run(doi));
    expect(base).toContain('EOC_PUBMED');
    const bad: string[] = [];
    for (const p of lists(body)) {
      for (const [how, f] of [['reversed', (a: any[]) => a.reverse()], ['rotated', (a: any[]) => a.push(a.shift())]] as const) {
        const copy = JSON.parse(JSON.stringify(body));
        f(at(copy, p));
        epmcBody = copy;
        if (stable(await run(doi)) !== base) bad.push(`${p.join('.')} ${how}`);
      }
    }
    expect(bad).toEqual([]);
  }, 120000);
});
