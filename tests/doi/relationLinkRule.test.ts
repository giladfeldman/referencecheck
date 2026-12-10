// Pins every row of docs/relation-links.md. A change that reverses a row needs a real Crossref
// record or real resolver behaviour as evidence.
import { describe, it, expect } from '@jest/globals';
import { relationDoi, isWebAddress } from '../../src/util/unavailable.js';

const APA = '10.1037/0003-066X.59.1.29';
const SICI = '10.1002/(SICI)1099-0992(199711/12)27:6<635::AID-EJSP835>3.0.CO;2-#';
const TABLE: Array<[number, string, string | undefined, boolean]> = [
  [1, `https://doi.org/${APA}`, APA, false],
  [2, `http://doi.org/${APA}`, APA, false],
  [3, `https://dx.doi.org/${APA}`, APA, false],
  [4, `HTTPS://DOI.ORG/${APA}`, APA, false],
  [5, 'https://doi.org/10.1037%2F0003-066X.59.1.29', APA, false],
  [6, 'https://doi.org/10.1000/a%20b', '10.1000/a%20b', false],
  [7, 'https://doi.org/10.1000/a%2525b', '10.1000/a%25b', false],
  [8, 'https://doi.org/10.1000/50%off', '10.1000/50%off', false],
  [9, `https://doi.org/${SICI}`, SICI, false],
  [10, 'https://doi.org/10.1002/(SICI)1099-0992(199711/12)27:6%3C635::AID-EJSP835%3E3.0.CO;2-%23', SICI, false],
  [11, 'https://doi.org/10.1/../help', undefined, false],
  [12, 'https://doi.org/10.1/%2e%2e/help.html', undefined, false],
  [13, 'https://doi.org/10.5334/./dsj-2017-040', undefined, false],
  [14, 'https://doi.org/10.5334/dsj-2017-040?next=/..', '10.5334/dsj-2017-040', false],
  [15, 'https://doi.org/10.1234/a%3F', '10.1234/a?', false],
  [16, 'https://doi.org/10.4125/pd00??th', '10.4125/pd00', false],
  [17, 'https://doi.org/10/gt3vmw', undefined, true],
  [18, 'https://doi.org/', undefined, false],
  [19, 'https://doi.org/help.html', undefined, false],
  [20, 'https://example.org/10.1037/x', undefined, true],
  [21, `https://www.doi.org/${APA}`, APA, false],
  [22, 'https://www.doi.org/', undefined, false],
  [23, 'https://doi.org./help', undefined, false],
  [24, 'https://doi.org/10.5334/dsj-2017-040/../', undefined, false],
  [25, 'https://www.doi.org/10.1/%2e%2e/help', undefined, false],
  [26, `https://doi.org/${APA}#section/../notes`, APA, false],
  [27, 'https://doi.org./10.48550/arXiv.1706.03762', '10.48550/arXiv.1706.03762', false],
  [28, 'https://doi.org/10.1000/..%5Chelp', '10.1000/..\\help', false],
  [29, 'https://doi.org./10.48550/arXiv.hep-th\\9901001', undefined, false],
  [30, 'https://doi.org/10.48550/arXiv.hep-th%5C9901001', '10.48550/arXiv.hep-th\\9901001', false],
];

describe('doi.org relation link rule (docs/relation-links.md)', () => {
  it.each(TABLE)('row %i: %s', (_row, id, doi, web) => {
    expect(relationDoi([{ 'id-type': 'uri', id }])).toBe(doi);
    expect(isWebAddress(id)).toBe(web);
  });
  it('a doi.org uri reads the same as the same string declared as a DOI', () => {
    for (const [, id, doi] of TABLE) if (doi) expect(relationDoi([{ 'id-type': 'doi', id }])).toBe(doi);
  });
  it('a backslash link gives way to the plain DOI after it (round 16)', () => {
    expect(relationDoi([{ 'id-type': 'uri', id: 'https://doi.org./10.48550/arXiv.hep-th\\9901001' }, { 'id-type': 'doi', id: '10.48550/arXiv.hep-th/9901001' }])).toBe('10.48550/arXiv.hep-th/9901001');
  });
});
