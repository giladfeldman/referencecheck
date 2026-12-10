import axios from 'axios';
import type { DOAJResult } from './types.js';
import { normalizeIssn } from '../util/normalize.js';
import { DEFAULT_POLITE_EMAIL, type MetadataCredentials } from '../http/credentials.js';
import { codeFault, expect200, isJsonObject } from '../util/unavailable.js';
import { log } from '../util/log.js';

/**
 * Check DOAJ (Directory of Open Access Journals) via API
 */
export async function checkDOAJ(issn: string, creds?: MetadataCredentials): Promise<DOAJResult> {
  // DOAJ matches the hyphenated form only: `issn:19326203` returns nothing for a journal
  // that `issn:1932-6203` finds (measured 2026-11-18). Before 0.3.0 the hyphen was
  // stripped, so every lookup said "not in DOAJ".
  // No ISSN: DOAJ was not asked, so its silence is no "not listed" (consult 2026-12-10, v0.7.0
  // round 3: a verdict said "Not found in ... DOAJ" for a reference with no usable ISSN).
  if (typeof issn !== 'string' || !issn.trim()) return { found: false, unavailable: true, reason: 'no_issn' };
  const cleanISSN = normalizeIssn(issn);
  if (!cleanISSN) {
    // Not an ISSN (bad check digit, wrong length): DOAJ was not asked.
    return { found: false, unavailable: true, reason: 'invalid_issn' };
  }

  try {
    const response = await axios.get(
      `https://doaj.org/api/v2/search/journals/issn:${cleanISSN}`,
      {
        timeout: 10000,
        headers: {
          // The caller's contact address (before 0.5.0 always the library default).
          'User-Agent': `referencecheck (mailto:${creds?.contactEmail || DEFAULT_POLITE_EMAIL})`,
        },
      }
    );
    expect200(response);

    const results = isJsonObject(response.data) ? response.data.results : undefined;
    if (!Array.isArray(results)) {
      // A 200 without a result list is not an answer.
      return { found: false, unavailable: true, reason: 'malformed_response' };
    }
    if (results.length > 0) {
      // The record must be a journal record of THIS ISSN: before 0.5.0 results[0] was read
      // whatever it was, so `[{}]` or another journal's record read as "listed in DOAJ".
      const journal = results.find((r: unknown) => isJsonObject(r) && isJsonObject(r.bibjson)
        && [r.bibjson.pissn, r.bibjson.eissn].some((x) => typeof x === 'string' && normalizeIssn(x) === cleanISSN));
      if (!journal) return { found: false, unavailable: true, reason: 'malformed_response' };
      const bibjson = journal.bibjson;

      return {
        found: true,
        journalTitle: bibjson.title,
        publisher: bibjson.publisher?.name,
        issn: bibjson.pissn,
        eissn: bibjson.eissn,
        url: bibjson.ref?.journal,
      };
    }

    return { found: false };
  } catch (error: any) {
    // Every failure, a 404 included, is "could not check", never "not listed": DOAJ answers
    // "not listed" with an empty result list, not a 404.
    log.warn(`DOAJ check failed for ISSN ${issn}:`, error?.message);
    const status = error?.response?.status;
    if (typeof status !== 'number' && codeFault(error)) return { found: false, unavailable: true, reason: 'internal_error' };
    return { found: false, unavailable: true, reason: typeof status === 'number' ? `http_${status}` : (error?.code || 'network') };
  }
}
