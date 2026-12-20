/**
 * d-03797d (consult v0.10.0 round 3, Sol): a title-first reference whose title opens with the
 * record's group author ("World Bank Annual Report (2023)", published on scirp.org) was given
 * authorCheck 'matched': the title was read as the author section. The record is real: Crossref's
 * 10.1787/9ee00155-en, "OECD Employment Outlook 2019", author.name "OECD" (read 2026-12-21); the
 * citation texts are CONSTRUCTED in the title-first form (10.1596/AR2023EN is not a Crossref record).
 */
import { describe, it, expect, jest } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const api = { get: axiosGetMock, head: jest.fn(), post: jest.fn<any>().mockRejectedValue(new Error('no')), isAxiosError: (e: any) => !!e?.isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const OECD = {
  score: 90, DOI: '10.1787/9ee00155-en', type: 'book', title: ['OECD Employment Outlook 2019'], publisher: 'OECD',
  issued: { 'date-parts': [[2019, 7, 9]] }, published: { 'date-parts': [[2019, 7, 9]] },
  author: [{ name: 'OECD', sequence: 'first', affiliation: [] }],
};
const look = async (text: string) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [OECD] } } });
  const o = await lib.findDOIFromReferenceDetailed(text);
  return { doi: o.result?.doi ?? null, author: (o.result ?? o.rejected[0])?.authorCheck };
};

describe('a title that opens with the group author is not the author section', () => {
  it('title first: accepted, the authors not reported matched', async () => {
    const r = await look('OECD Employment Outlook 2019: The Future of Work. OECD Publishing, Paris, 2019.');
    expect(r.doi).toBe('10.1787/9ee00155-en');
    expect(r.author).not.toBe('matched');
  });
  it('control: the group named as author before the title is matched', async () => {
    const r = await look('OECD (2019). OECD Employment Outlook 2019: The Future of Work. Paris: OECD Publishing.');
    expect(r.doi).toBe('10.1787/9ee00155-en');
    expect(r.author).toBe('matched');
  });
});
