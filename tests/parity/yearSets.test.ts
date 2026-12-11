/**
 * Years read as sets (0.8.0, d-83c186, d-e04180, d-29fd37, d-1f4063, d-511edd, d-b3adc4, d-edd488,
 * d-669470). Each test here failed on v0.7.0 (red run recorded in the CHANGELOG), except the
 * controls, which say what must not change.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const axiosGetMock = jest.fn<any>();
const axiosPostMock = jest.fn<any>();
jest.unstable_mockModule('axios', () => {
  const isAxiosError = (e: any) => !!e?.isAxiosError;
  const api = { get: axiosGetMock, head: jest.fn(), post: axiosPostMock, isAxiosError };
  return { default: api, ...api };
});
const lib: any = await import('../../src/index.js');

const record = (dates: Record<string, number>) => ({
  DOI: '10.1000/found', score: 90, title: [], author: [{ family: 'Smith', given: 'J.' }],
  ...Object.fromEntries(Object.entries(dates).map(([k, y]) => [k, { 'date-parts': [[y, 1, 1]] }])),
});
const accepted = async (text: string, dates: Record<string, number>) => {
  axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [record(dates)] } } });
  return (await lib.findDOIFromReference(text))?.doi === '10.1000/found';
};

describe('the DOI matcher compares every year of the reference with every date of the record', () => {
  beforeEach(() => {
    axiosGetMock.mockReset();
    axiosPostMock.mockReset();
    axiosPostMock.mockRejectedValue(new Error('simple text query unavailable'));
  });
  it('a year in a Vancouver title does not reject the year after the journal (d-669470, d-edd488)', async () => {
    expect(await accepted('Smith J. The 2008 financial crisis. J Things. 2015;3:1-2.', { published: 2015 })).toBe(true);
  });
  it('a print year the reference cites matches the record even when its online date comes first (d-e04180)', async () => {
    expect(await accepted('Smith, J. (2016). Priming effects. Journal of Things, 3(1), 1-2.', { published: 2014, 'published-online': 2014, 'published-print': 2016 })).toBe(true);
  });
  it('a record dated only by "issued" is compared, not waved through (d-e04180)', async () => {
    expect(await accepted('Smith, J. (2015). Priming effects. Journal of Things, 3(1), 1-2.', { issued: 2011 })).toBe(false);
  });
  it('a bare year before 1900 is read (d-b3adc4)', async () => {
    expect(await accepted('Smith J. On the origin of species. London: Murray; 1859.', { published: 1998 })).toBe(false);
  });
  it('control: the right year is accepted', async () => {
    expect(await accepted('Smith J. On the origin of species. London: Murray; 1859.', { published: 1859 })).toBe(true);
  });
  it('control: an access year does not admit a later record', async () => {
    expect(await accepted('Smith J. Priming effects. J Things. 2015;3:1-2. Accessed 2020.', { published: 2020 })).toBe(false);
    expect(await accepted('Smith J. Priming effects. J Things. 2015:3:1-2. [cited 2020 Mar 3]', { published: 2020 })).toBe(false);
  });
  it('control: a year two away is still rejected', async () => {
    expect(await accepted('Smith, J. (2015). Priming effects. Journal of Things, 3(1), 1-2.', { published: 2012 })).toBe(false);
  });
  it('the rejection names every year compared', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { message: { items: [record({ published: 2011, 'published-print': 2012 })] } } });
    const o = await lib.findDOIFromReferenceDetailed('Smith J. The 2008 financial crisis. J Things. 2015;3:1-2.');
    expect(o.rejected[0].reason).toBe('Year mismatch: reference has 2008, 2015, but DOI result has 2011, 2012');
  });
});

describe('deduplication compares every year a value gives (d-29fd37)', () => {
  it.each([
    ['(2019)', '2019', 1.0],
    ['1781/1998', '1998', 1.0],
    ['c. 1984', '1984', 1.0],
    ['2019/2020', '2020', 1.0],
    ['in press', 'in press', 0.5],
  ])('%j vs %j', (a, b, want) => {
    expect(lib.compareYear(a, b)).toBe(want);
  });
  it.each([
    ['2019', '2019', 1.0], ['2019', '2020', 0.5], ['2019', '2021', 0.0], ['99', '99', 1.0], ['1450', '1460', 0.0],
    ['in press', '2019', 0.0], [null, null, 0.5], ['2019', undefined, 0.0],
  ])('control %j vs %j', (a, b, want) => {
    expect(lib.compareYear(a, b)).toBe(want);
  });
});

describe('isValidReference reads a Vancouver reference (d-511edd)', () => {
  it.each([
    'Smith J, Jones K. Trial outcomes. Lancet. 2019;393:1',
    'Smith JA, Jones K. Trial outcomes. Lancet. 2019 Mar 3;393(1):1-5.',
    'van Dijk J, Jones K. Trial outcomes. BMJ. 2015:351:h1.',
  ])('%s', (text) => {
    expect(lib.isValidReference({ id: 'r', raw_text: text })).toBe(true);
  });
  it.each([
    'In 2019 we found that the effect held across the three studies reported here.',
    'Table 2. Results in 2019; 393 participants completed the survey.',
    'Smith J went home.',
  ])('control: %s', (text) => {
    expect(lib.isValidReference({ id: 'r', raw_text: text })).toBe(false);
  });
});
