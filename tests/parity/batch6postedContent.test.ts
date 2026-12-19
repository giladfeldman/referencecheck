/**
 * v0.11.0 batch 6 (d-7142ec): Crossref posted content that is not a preprint, and preprint
 * records that name no server. Records are real (Crossref, 2026-12-19), trimmed to the fields read.
 */
import { describe, it, expect, jest } from '@jest/globals';

const crossrefGetMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  return { default: { get: jest.fn<any>().mockRejectedValue(new Error('no network')), isAxiosError }, isAxiosError };
});
jest.unstable_mockModule('../../src/http/crossref.js', () => ({ crossrefGet: crossrefGetMock }));
const { checkReferenceForPreprint } = await import('../../src/preprint/preprintDetectionService.js');

const ref = (doi: string) => ({ id: 'r', raw_text: 'x', doi }) as any;
const serve = (message: any) => crossrefGetMock.mockResolvedValue({ status: 200, data: { status: 'ok', message } });

describe('posted content that is not a preprint', () => {
  it('real: the AACR supplementary table 10.1158/0008-5472.22364627 (subtype other) is not flagged as a preprint', async () => {
    serve({ DOI: '10.1158/0008-5472.22364627', type: 'posted-content', subtype: 'other', institution: [{ name: 'American Association for Cancer Research' }], publisher: 'American Association for Cancer Research (AACR)', posted: { 'date-parts': [[2023, 3, 30]] }, title: ['Supplementary Table C from Gene Expression Profiling of Human Sarcomas'], relation: { 'is-supplement-to': [{ 'id-type': 'doi', id: '10.1158/0008-5472.can-04-0350', 'asserted-by': 'subject' }] } });
    const issues = await checkReferenceForPreprint(ref('10.1158/0008-5472.22364627'));
    expect(issues.map((i) => i.code)).not.toContain('IS_PREPRINT');
  });
  it('control: a Research Square preprint (10.21203/rs.3.rs-3475677/v1) is flagged, server from institution', async () => {
    serve({ DOI: '10.21203/rs.3.rs-3475677/v1', type: 'posted-content', subtype: 'preprint', institution: [{ name: 'Research Square' }], publisher: 'Research Square Platform LLC', posted: { 'date-parts': [[2023, 10, 27]] }, title: ['Growth Differentiation Factor-15 as a Negative Predictor for Microvascular ...'], relation: {} });
    const issues = await checkReferenceForPreprint(ref('10.21203/rs.3.rs-3475677/v1'));
    expect(issues[0]).toMatchObject({ code: 'IS_PREPRINT', metadata: { preprintServer: 'Research Square' } });
  });
});

describe('a preprint record with no institution names its server from the DOI, never "Unknown"', () => {
  it('real: Beilstein Archives preprint 10.3762/bxiv.2025.33.v1 (no institution, prefix not on the list)', async () => {
    serve({ DOI: '10.3762/bxiv.2025.33.v1', type: 'posted-content', subtype: 'preprint', publisher: 'Beilstein Institut', posted: { 'date-parts': [[2025, 5, 15]] }, title: ['Photochemical synthesis of Silver Nanoprisms via green LEDs'], relation: {} });
    const issues = await checkReferenceForPreprint(ref('10.3762/bxiv.2025.33.v1'));
    const preprint = issues.find((i) => i.code === 'IS_PREPRINT');
    expect(preprint).toBeDefined();
    expect(preprint?.metadata?.preprintServer).not.toBe('Unknown');
  });
});
