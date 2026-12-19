/**
 * d-1b1787 (corrections path): a correction entry dated with the corrected work's own date is the
 * work's date stamped on the relation, not the notice's date, so it is never the `replyDate`.
 * Real Crossref records read 2026-12-20, trimmed to the fields read (titles cut). Each "real" test
 * fails on v0.10.0; controls keep their answer.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const crossrefGetMock = jest.fn<any>();
jest.unstable_mockModule('../../src/http/crossref.js', () => ({ crossrefGet: crossrefGetMock }));
const { checkReferenceForReplies } = await import('../../src/replies/citationRepliesService.js');

const parts = (p: number[]) => ({ 'date-parts': [p] });
const work = (doi: string, dates: Record<string, number[]>, updatedBy: any[]) => {
  const w: any = { DOI: doi, title: ['x'], 'updated-by': updatedBy, relation: {} };
  for (const [k, v] of Object.entries(dates)) w[k] = parts(v);
  return w;
};
const entry = (doi: string, type: string, date: number[]) =>
  ({ DOI: doi, type, label: type[0].toUpperCase() + type.slice(1), source: 'publisher', updated: parts(date) });
const serve = (message: any) => crossrefGetMock.mockResolvedValue({ status: 200, data: { message } });
const errata = async (doi: string) => {
  const issues = await checkReferenceForReplies({ id: 'r', raw_text: 'x', doi } as any);
  return issues.find((i: any) => i.code === 'HAS_ERRATA')?.metadata;
};

beforeEach(() => { crossrefGetMock.mockReset(); });

describe('d-1b1787: a correction entry dated with the work\'s own date is not the correction date', () => {
  it.each([
    // The notice 10.3390/cells13080714 is published 2024-04-19; the entry carries the article's 2022-06-02.
    ['10.3390/cells11111822', { issued: [2022, 6, 2], published: [2022, 6, 2], 'published-online': [2022, 6, 2] }, '10.3390/cells13080714', 'correction', [2022, 6, 2]],
    // The notice 10.3390/molecules30081816 is published 2025-04-18; the entry carries 2019-08-01.
    ['10.3390/molecules24152804', { issued: [2019, 8, 1], published: [2019, 8, 1], 'published-online': [2019, 8, 1] }, '10.3390/molecules30081816', 'correction', [2019, 8, 1]],
    // The erratum 10.1159/000496586 is published 2019-01-28; the entry carries the article's 2018-12-12.
    ['10.1159/000494922', { issued: [2018, 12, 12], published: [2018, 12, 12], 'published-online': [2018, 12, 12], 'published-print': [2019] }, '10.1159/000496586', 'erratum', [2018, 12, 12]],
  ])('real %s: no replyDate from the stamped entry (the notice is still named)', async (doi, dates, notice, type, stamp) => {
    serve(work(doi as string, dates as any, [entry(notice as string, type as string, stamp as number[])]));
    const m = await errata(doi as string);
    expect(m?.replyDOI).toBe(notice);
    expect(m?.replyDate).toBeUndefined();
  });

  it('constructed: day 1 of a month-only work date, and Jan 1 of a year-only one, are stamps too', async () => {
    serve(work('10.1111/m', { issued: [2020, 10] }, [entry('10.1111/m-c', 'correction', [2020, 10, 1])]));
    expect((await errata('10.1111/m'))?.replyDate).toBeUndefined();
    serve(work('10.1111/y', { issued: [2014] }, [entry('10.1111/y-c', 'correction', [2014, 1, 1])]));
    expect((await errata('10.1111/y'))?.replyDate).toBeUndefined();
  });

  it('constructed: the earliest notice that is not a stamp gives the date and its DOI', async () => {
    serve(work('10.1111/c', { issued: [2022, 6, 2] }, [
      entry('10.1111/c-1', 'correction', [2022, 6, 2]),
      entry('10.1111/c-2', 'correction', [2023, 3, 9]),
    ]));
    const m = await errata('10.1111/c');
    expect(m?.replyDate).toBe('2023-03-09');
    expect(m?.replyDOI).toBe('10.1111/c-2');
  });

  it('control (real 10.1128/aac.05633-11): an entry inside a month-only work month, not day 1, is kept', async () => {
    // Separate notice 10.1128/aac.00190-12 (issued 2012-03); ASM posts corrections online first.
    serve(work('10.1128/aac.05633-11', { issued: [2012, 2], published: [2012, 2], 'published-print': [2012, 2] }, [entry('10.1128/aac.00190-12', 'correction', [2012, 2, 14])]));
    expect((await errata('10.1128/aac.05633-11'))?.replyDate).toBe('2012-02-14');
  });

  it('control: a correction dated after the work is kept', async () => {
    serve(work('10.1111/k', { issued: [2020, 10, 5] }, [entry('10.1111/k-c', 'correction', [2021, 3, 1])]));
    expect((await errata('10.1111/k'))?.replyDate).toBe('2021-03-01');
  });
});
