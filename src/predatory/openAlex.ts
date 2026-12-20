import axios from 'axios';
import type { OpenAlexSource, OpenAlexResult } from './types.js';
import type { MetadataCredentials } from '../http/credentials.js';
import { DEFAULT_POLITE_EMAIL } from '../http/credentials.js';
import { cleanDoiInput, doiIdentityKey, foldForMatch, normalizeIssn } from '../util/normalize.js';
import { sameDoi } from '../abstract/index.js';
import { classifyRequestError, expect200, isJsonObject, type Unavailable } from '../util/unavailable.js';
import { log } from '../util/log.js';
import { doiForLookup, NO_DOI_READ } from '../doi/shortDoi.js';
import { decodeEntities } from '../util/entities.js';

/** OpenAlex could not answer: `found: false` then means "unknown", never "not in OpenAlex". */
function unavailableResult(u: Unavailable): OpenAlexResult {
  return { found: false, unavailable: true, reason: u.detail ? `${u.reason}: ${u.detail}` : u.reason };
}

/**
 * The key for "the same journal name" (0.7.0, review R1): case, accents and punctuation aside,
 * every word counts ("Law and Medicine" is not "Law Medicine"), except a "The" that opens or
 * closes the name: citations drop it ("Review of Economics and Statistics" for "The Review of
 * ...", "Lancet, The"; consult round 9), nor a closing "USA" after three or more words
 * ("Proceedings of the National Academy of Sciences, USA", round 10). A character reference
 * ("&amp;": Crossref titles carry some) reads as its character (decodeEntities). The one definition used both to pick a name-search
 * hit and to accept it in extractJournalMetadata.
 */
export function journalNameKey(name: string): string {
  return decodeEntities(name).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .replace(/^the (?=\S)/, '').replace(/(?<=\S) the$/, '')
    .replace(/^((?:\S+ ){2,}\S+) (?:usa|u s a)$/, '$1');
}

/** Comparison key for a journal name: folded, with the connector words "and"/"the" dropped. */
export function journalKey(name: string): string {
  return foldForMatch(decodeEntities(name)).replace(/\b(?:and|the)\b/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^((?:\S+ ){2,}\S+) (?:usa|u s a)$/, '$1');
}

/**
 * The contact email sent to OpenAlex (its polite pool):
 * `creds.openAlexEmail`, else DEFAULT_POLITE_EMAIL. No environment variable is
 * read, and `creds.crossrefEmail` is not used as a fallback.
 * OpenAlex docs: https://docs.openalex.org/how-to-use-the-api/api-overview
 */
export function getOpenAlexEmail(creds?: MetadataCredentials): string {
  return creds?.openAlexEmail || DEFAULT_POLITE_EMAIL;
}

/**
 * The ISSN and eISSN of an OpenAlex source, through the shared ISSN reader (0.7.0, d-4dcd8d):
 * the first valid one of `issn_l` and the `issn` list, and another valid one as the eISSN, in
 * the one form ("1932-6203"). Before, `issn_l` or the first listed ISSN was returned as written.
 */
function readIssns(issnL: unknown, list: unknown): { issn?: string; eissn?: string; issns?: string[] } {
  const all = [issnL, ...(Array.isArray(list) ? list : [])]
    .map((x) => (typeof x === 'string' ? normalizeIssn(x) : null))
    .filter((x): x is string => x !== null);
  const issn = all[0];
  // Every valid ISSN once, in order: a source can list more than two (consult 2026-12-10,
  // v0.7.0 round 4: a third was lost, and a text ISSN equal to it was rejected).
  const issns = [...new Set(all)];
  return { issn, eissn: all.find((x) => x !== issn), ...(issns.length ? { issns } : {}) };
}

/** OpenAlex source types that are a venue a work is published in (not a copy's host). */
const VENUE_TYPES = new Set(['journal', 'conference', 'book series']);

/**
 * Search OpenAlex by journal name
 * API docs: https://docs.openalex.org/how-to-use-the-api/api-overview
 */
export async function searchOpenAlexByJournalName(journalName: string, creds?: MetadataCredentials, issns?: string[]): Promise<OpenAlexResult> {
  if (!journalName || journalName.length < 3) {
    return { found: false };
  }

  try {
    // Clean journal name for search
    const searchQuery = journalName.trim();
    const email = getOpenAlexEmail(creds);

    const response = await axios.get(
      'https://api.openalex.org/sources',
      {
        params: {
          search: searchQuery,
          per_page: 5, // Get top 5 results
          mailto: email, // Join polite pool for better performance
        },
        timeout: 10000,
        headers: {
          'User-Agent': `referencecheck (mailto:${email})`,
          'Accept': 'application/json',
        },
      }
    );
    expect200(response);

    // A 200 without a result list is no answer (before 0.5.0 it read as "journal not found").
    if (!isJsonObject(response.data) || !Array.isArray(response.data.results)) {
      return unavailableResult({ reason: 'malformed_response', detail: 'OpenAlex 200 without a result list' });
    }
    // Only source records with a name are read (before 0.5.0 `[{}]` read as "not found"). A match
    // among them is reported; with none, an unreadable entry is no answer (review round 3: one
    // unreadable entry hid an exact match).
    const results = (response.data.results as unknown[])
      .filter((r): r is OpenAlexSource => isJsonObject(r) && typeof r.display_name === 'string');
    const someUnreadable = results.length < response.data.results.length;
    if (results.length > 0) {

      // Find best match by comparing journal names
      // One journal-name key for both sides (2026-11-18): lower-case + trim alone missed
      // "Revista de Psicología" vs "Revista de Psicologia" and "&" vs "and".
      const normalizedSearch = journalKey(journalName);
      let bestMatch: OpenAlexSource | null = null;
      let bestScore = 0;
      // A hit with the very same name (every word counting) comes first: the looser key below
      // drops "and"/"the", so "Law Medicine" listed before "Law and Medicine" was taken for it
      // and then refused by extractJournalMetadata (review R1).
      const same = results.filter((s) => (!s.type || s.type === 'journal')
        && typeof s.display_name === 'string' && journalNameKey(s.display_name) === journalNameKey(journalName));
      // OpenAlex holds journals that share a name ("Annals of Internal Medicine", American College
      // of Physicians, ISSN 0003-4819, and "The Annals of Internal Medicine", another publisher,
      // 3064-6650). Two of them with no ISSN in common: the name cannot tell which was meant, so
      // neither is taken (consult round 10). One with an ISSN is taken before a record with none.
      const issnsOf = (s: OpenAlexSource) => readIssns(s.issn_l, s.issn).issns ?? [];
      // Given ISSNs, the hit is the journal among the results that lists one of them, whatever its
      // name, or none (0.7.0: extractJournalMetadata asks only for an ISSN it already holds).
      const wanted = (issns ?? []).map((x) => normalizeIssn(x)).filter((x): x is string => x !== null);
      if (issns !== undefined) {
        // OpenAlex may split one journal into a record naming its publisher and a stub naming none
        // (round 12): the first naming one is taken.
        const listing = results.filter((s) => (!s.type || s.type === 'journal') && issnsOf(s).some((x) => wanted.includes(x)));
        const byIssn = listing.find((s) => s.host_organization_name) ?? listing[0];
        if (!byIssn) return { found: false };
        return {
          found: true,
          journalTitle: byIssn.display_name,
          publisher: byIssn.host_organization_name,
          ...readIssns(byIssn.issn_l, byIssn.issn),
          url: byIssn.homepage_url,
          openalexId: byIssn.id,
        };
      }
      const withIssn = same.filter((s) => issnsOf(s).length > 0);
      if (withIssn.some((a) => withIssn.some((b) => !issnsOf(a).some((x) => issnsOf(b).includes(x))))) {
        return { found: false, ambiguous: true };
      }
      const sameName = withIssn[0] ?? same[0];
      if (sameName) { bestMatch = sameName; bestScore = 100; }

      for (const source of sameName ? [] : results) {
        // OpenAlex sources can be journals, repositories, etc. - prefer journals
        if (source.type && source.type !== 'journal') continue;

        const normalizedName = journalKey(source.display_name);

        // Exact match gets highest score
        if (normalizedName === normalizedSearch) {
          bestMatch = source;
          bestScore = 100;
          break;
        }

        // Check if search name is contained in result name or vice versa
        if (normalizedName.includes(normalizedSearch) || normalizedSearch.includes(normalizedName)) {
          const score = Math.min(normalizedName.length, normalizedSearch.length) / Math.max(normalizedName.length, normalizedSearch.length) * 80;
          if (score > bestScore) {
            bestMatch = source;
            bestScore = score;
          }
        }
      }

      // Only return if we have a reasonable match (score >= 50). Beside an unreadable entry only
      // an exact match stands: the unreadable one could have been it (round 4).
      if (bestMatch && bestScore >= 50 && (bestScore === 100 || !someUnreadable)) {
        return {
          found: true,
          journalTitle: bestMatch.display_name,
          publisher: bestMatch.host_organization_name,
          ...readIssns(bestMatch.issn_l, bestMatch.issn),
          url: bestMatch.homepage_url,
          openalexId: bestMatch.id,
        };
      }
    }

    if (someUnreadable) return unavailableResult({ reason: 'malformed_response', detail: 'OpenAlex result entry without a name' });
    return { found: false };
  } catch (error: unknown) {
    // A 429, 5xx or timeout is "could not check", never "journal not in OpenAlex" (review r3).
    // A search answers "none" with an empty list; its 404 is about the route (d-7f4447).
    const u = classifyRequestError(error, 'route') as Unavailable;
    log.warn(`OpenAlex search failed for journal "${journalName}":`, u.reason, u.detail ?? '');
    return unavailableResult(u);
  }
}

/**
 * Resolve journal information from DOI using OpenAlex
 * API docs: https://docs.openalex.org/how-to-use-the-api/api-overview
 */
export async function resolveOpenAlexByDOI(doi: string, creds?: MetadataCredentials): Promise<OpenAlexResult> {
  if (!doi) {
    return { found: false };
  }

  // The DOI actually asked about: a shortDOI's expansion, a DOI without a copied page ending.
  // OpenAlex's 404 names that one (0.6.0 review: it was compared with the input).
  let askedDoi = cleanDoiInput(doi);
  try {
    // Clean DOI (remove https://doi.org/ prefix if present)
    // A shortDOI (`10/abc`) is expanded through doi.org first (0.6.0): OpenAlex's record could
    // otherwise be another work's. One that cannot be expanded gets no answer.
    // No DOI read (a doi.org link that leads elsewhere): nothing asked (0.6.0 review round 5).
    if (!askedDoi) return unavailableResult(NO_DOI_READ);
    const { doi: cleanDOI, unexpanded } = await doiForLookup(cleanDoiInput(doi), creds);
    if (unexpanded) return unavailableResult(unexpanded);
    askedDoi = cleanDOI;
    const email = getOpenAlexEmail(creds);

    // OpenAlex works endpoint - format: https://api.openalex.org/works/DOI:10.1234/example
    const openAlexDOI = `DOI:${cleanDOI}`;

    const response = await axios.get(
      `https://api.openalex.org/works/${encodeURIComponent(openAlexDOI)}`,
      {
        params: {
          mailto: email, // Join polite pool for better performance
        },
        timeout: 10000,
        headers: {
          'User-Agent': `referencecheck (mailto:${email})`,
          'Accept': 'application/json',
        },
      }
    );
    expect200(response);

    const work = response.data;
    if (!isJsonObject(work)) {
      return unavailableResult({ reason: 'malformed_response', detail: 'OpenAlex 200 without a work record' });
    }
    // A record of another work is no answer about this one. A record is checked whatever the input's shape (0.6.0: before, a
    // non-DOI-shaped input took any record).
    if (!sameDoi(work.doi, cleanDOI)) {
      return unavailableResult({ reason: 'malformed_response', detail: `OpenAlex record is for another DOI (${String(work.doi).slice(0, 80)})` });
    }
    {
      // The venue: the primary location's source when it is a venue, else the first location
      // whose source is. A repository (a preprint server, an archive) or an ebook platform is
      // where a copy sits, not the journal (consult 2026-12-10, v0.7.0 rounds 3-4).
      const text = (s: any, k: string) => typeof s[k] === 'string' && s[k].trim() !== '';
      // A venue type, and something to read: an empty source `{}` does not hide a later one
      // (consult 2026-12-10, v0.7.0 round 5).
      const isVenue = (s: unknown) => isJsonObject(s)
        && (s.type === undefined || s.type === null || VENUE_TYPES.has(String(s.type)))
        && (text(s, 'display_name') || text(s, 'id') || text(s, 'host_organization_name')
          || (typeof s.issn_l === 'string' && normalizeIssn(s.issn_l) !== null)
          || (Array.isArray(s.issn) && s.issn.some((x: unknown) => typeof x === 'string' && normalizeIssn(x) !== null)));
      const locations: unknown[] = [work.primary_location, ...(Array.isArray(work.locations) ? work.locations : [])];
      const venueAt = locations.findIndex((l) => isJsonObject(l) && isVenue(l.source));
      const primaryLocation: any = venueAt >= 0 ? locations[venueAt] : work.primary_location;
      // Every location before the venue was passed over (review R2, d-ea4bb5).
      const passedOver: unknown[] = (venueAt >= 0 ? locations.slice(0, venueAt) : locations).filter((l) => l !== undefined && l !== null);
      // OpenAlex repeats the primary location in the list; count each once.
      const passedOverCount = new Set(passedOver.map((l) => JSON.stringify(l))).size;
      const source = isVenue(primaryLocation?.source) ? primaryLocation.source : undefined;

      // A source with nothing readable is no journal (review round 3: `{}` gave found with no
      // fields); one with an ISSN, id or publisher but no name is still read (round 4).
      const has = (k: string) => isJsonObject(source) && typeof source[k] === 'string' && source[k].trim() !== '';
      // An empty ISSN is no evidence (round 5).
      const issns: string[] = isJsonObject(source) && Array.isArray(source.issn)
        ? source.issn.filter((x: unknown): x is string => typeof x === 'string' && x.trim() !== '')
        : [];
      if (isJsonObject(source) && (has('display_name') || has('issn_l') || has('id') || has('host_organization_name') || issns.length > 0)) {
        return {
          found: true,
          journalTitle: source.display_name,
          publisher: source.host_organization_name,
          ...readIssns(has('issn_l') ? source.issn_l : undefined, issns),
          ...(passedOverCount > 0 ? { locationsPassedOver: passedOverCount } : {}),
          url: source.homepage_url || primaryLocation.landing_page_url,
          openalexId: source.id,
        };
      }
      if (passedOverCount > 0) return { found: false, locationsPassedOver: passedOverCount };
    }

    return { found: false };
  } catch (error: unknown) {
    // OpenAlex answers an unknown DOI with a JSON 404 whose message names it ("Work
    // doi:<doi> not found", measured 2026-12-09). Any other 404 (a gateway's JSON, a miss
    // naming another DOI, an HTML page from a proxy) and every other failure is "could not
    // check" (review round 2).
    const askedKey = doiIdentityKey(askedDoi);
    const namesThisDoi = (body: unknown): boolean => {
      if (!isJsonObject(body) || typeof body.message !== 'string') return false;
      // The whole message, as measured: a proxy's "Proxy route for doi:<doi> not found" also
      // contains the DOI and is not OpenAlex answering (review round 3).
      const m = /^\s*Work doi:(\S+) not found\s*$/iu.exec(body.message);
      return !!m && doiIdentityKey(cleanDoiInput(m[1])) === askedKey;
    };
    const u = classifyRequestError(error, 'answer', namesThisDoi);
    if (!u) return { found: false };
    log.warn(`OpenAlex DOI resolution failed for ${doi}:`, u.reason, u.detail ?? '');
    return unavailableResult(u);
  }
}
