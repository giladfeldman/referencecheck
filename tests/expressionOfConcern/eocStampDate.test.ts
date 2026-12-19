/**
 * v0.11.0 (owner decision 2026-12-20, d-1b1787 class): an expression-of-concern entry dated with the
 * work's own publication stamp is not the concern's date. Real record: Crossref, 2026-12-20, trimmed
 * to the fields read.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const crossrefGetMock = jest.fn<any>();
const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  return { default: { get: axiosGetMock, isAxiosError }, isAxiosError };
});
jest.unstable_mockModule('../../src/http/crossref.js', () => ({ crossrefGet: crossrefGetMock }));
const { checkReferenceForEOCDetailed } = await import('../../src/expressionOfConcern/expressionOfConcernService.js');

const ref = (doi: string) => ({ id: 'r', raw_text: 'x', doi }) as any;
const entry = (doi: string, day: number[]) => ({ DOI: doi, type: 'expression_of_concern', label: 'Expression of concern', source: 'publisher', updated: { 'date-parts': [day] } });
const serve = (message: any) => {
  crossrefGetMock.mockResolvedValue({ status: 200, data: { message } });
  axiosGetMock.mockResolvedValue({ status: 200, data: { hitCount: 0, resultList: { result: [] } } });
};

beforeEach(() => { crossrefGetMock.mockReset(); axiosGetMock.mockReset(); });

describe('expression of concern: a work-stamp date is not the concern date', () => {
  it('real 10.2166/ws.2023.293: in-place entry on its own 2023-11-03 is skipped; the concern is dated 2026-06-20', async () => {
    const doi = '10.2166/ws.2023.293';
    serve({
      DOI: doi, issued: { 'date-parts': [[2023, 11, 3]] }, published: { 'date-parts': [[2023, 11, 3]] },
      'published-online': { 'date-parts': [[2023, 11, 3]] }, 'published-print': { 'date-parts': [[2024, 1, 1]] },
      'updated-by': [entry('10.2166/ws.2026.161', [2026, 6, 20]), entry(doi, [2023, 11, 3])],
    });
    const r = await checkReferenceForEOCDetailed(ref(doi));
    const cr = r.issues.filter((i: any) => i.metadata?.source === 'CrossRef');
    expect(cr).toHaveLength(1);
    expect(cr[0].metadata?.dateIssued).toBe('2026-06-20');
  });
  it('constructed: the only entry is the stamp -> the concern is still reported, with no date', async () => {
    serve({ DOI: '10.1111/e', issued: { 'date-parts': [[2020, 5]] }, 'updated-by': [entry('10.1111/e', [2020, 5, 1])] });
    const r = await checkReferenceForEOCDetailed(ref('10.1111/e'));
    const cr = r.issues.filter((i: any) => i.metadata?.source === 'CrossRef');
    expect(cr).toHaveLength(1);
    expect(cr[0].metadata?.dateIssued).toBeUndefined();
  });
  it('control: a concern dated after the work keeps its date', async () => {
    serve({ DOI: '10.1111/f', issued: { 'date-parts': [[2020, 5, 4]] }, 'updated-by': [entry('10.1111/g', [2022, 3, 9])] });
    const r = await checkReferenceForEOCDetailed(ref('10.1111/f'));
    expect(r.issues.find((i: any) => i.metadata?.source === 'CrossRef')?.metadata?.dateIssued).toBe('2022-03-09');
  });
});
