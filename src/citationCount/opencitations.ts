/**
 * OpenCitations API Service
 * Free, open-source citation database
 * API: https://opencitations.net/index/api/v1
 *
 * "Could not check" is its own answer (0.5.0). Before, a 429, a 5xx, a timeout or a body that
 * was not OpenCitations' answer returned the same `null` / `[]` as "no record" / "no citing
 * works". The `...Detailed` functions say which it was; the plain ones keep their signatures.
 */

import { doiForLookup, NO_DOI_READ } from '../doi/shortDoi.js';
import axios from 'axios';
import { cleanDoiInput, DOI_SHAPE, doiIdentityKey, parseDoi } from '../util/normalize.js';

/**
 * Does an OpenCitations `cited` (or `citing`) field name this DOI? The field may carry one
 * bare DOI (measured 2026-12-09), a source prefix (`coci => 10.x/y`) or several identifiers
 * separated by spaces or semicolons; each DOI-shaped token is compared (review round 2).
 */
function namesDoi(field: unknown, key: string): boolean {
  if (typeof field !== 'string') return false;
  // The whole field first: a DOI may itself hold ";" or "," (SICI DOIs:
  // 10.1002/(SICI)...3.0.CO;2-O), so splitting on them first cut it (review round 3).
  if (!holdsList(field) && doiIdentityKey(cleanDoiInput(field.trim())) === key) return true;
  return fieldDois(field).some((t) => doiIdentityKey(t) === key);
}

/** The field names no DOI, and one of its identifiers is a doi.org link that gives none. */
function namesRejectedDoiOnly(field: string): boolean {
  if (DOI_SHAPE.test(cleanDoiInput(field.trim())) || fieldDois(field).length > 0) return false;
  // A tagged identifier is read without its tag ("url:https://doi.org/...", 0.6.0 review round 8).
  return fieldTokens(field).some((t) => parseDoi(t.replace(ID_TAG, '')).elsewhere);
}

/**
 * OpenCitations' identifier schemes. A ';' or ',' separates identifiers only before one of these:
 * "10.1234/a,b:c" is one DOI (0.6.0 review round 2: any "letters:" after a comma split it).
 */
/** An OpenCitations identifier tag other than `doi:` (which the DOI reader reads itself). */
const ID_TAG = /^(?:omid|pmid|pmcid|issn|isbn|wikidata|openalex|arxiv|jid|url):/iu;
const BEFORE_TAG = /[;,](?=\s*(?:doi|omid|pmid|pmcid|issn|isbn|wikidata|openalex|arxiv|jid|url):)/iu;
const BEFORE_TAG_OR_DOI = /[;,](?=\s*(?:10\.|(?:doi|omid|pmid|pmcid|issn|isbn|wikidata|openalex|arxiv|jid|url):))/iu;

/**
 * A field naming more than one identifier: whitespace, or a ';'/',' before another tag (0.6.0
 * review). "=>" counts only between spaces ("coci => 10.1/a"); "10.1000/a=>b" is one DOI (round 2).
 */
function holdsList(field: string): boolean {
  // The same split as fieldDois (0.6.0 review round 3: "10.1/a;10.1/b" was two DOIs there and
  // one DOI here, so the whole field was reported as the citing DOI).
  return fieldTokens(field).length > 1;
}

/** The identifiers a field names, as written: fieldDois' split, before cleaning. */
function fieldTokens(field: string): string[] {
  return field.trim().split(/\s+/u)
    // A `doi:`-tagged token names one DOI, which may hold ';' ("doi:10.1/a;10.5/b" is one DOI,
    // round 5): it is split only before another tag.
    .flatMap((t) => t.split(/^doi:/iu.test(t) ? BEFORE_TAG : BEFORE_TAG_OR_DOI))
    .map((t) => t.replace(/[;,]+$/u, ''))
    .filter((t) => t !== '');
}

/**
 * The DOIs an OpenCitations field names, cleaned, in order. The field is split at whitespace
 * (a spaced "=>" is then a token of its own and names no DOI), then at a ';' or ',' directly before another tagged identifier ("doi:10.1/a,doi:10.1/b",
 * "omid:br/1,doi:10.1/a"; 0.6.0: a comma-joined tagged list was read as one token), or, in an
 * untagged token, before another DOI ("10.1/a;10.1/b"). One inside a DOI (SICI "...CO;2-O") is followed by
 * neither and stays (round 4). A list separator at a token's end is removed.
 */
function fieldDois(field: string): string[] {
  return fieldTokens(field).map((t) => cleanDoiInput(t)).filter((t) => DOI_SHAPE.test(t));
}

/**
 * The DOI to report for a `citing` or `cited` field, cleaned: the whole field when it is one DOI;
 * in a list, the DOI whose key is `key` (the cited DOI asked about), else the first DOI; else the
 * field trimmed. A list is never reported as one DOI (0.6.0 review).
 */
function reportedDoi(field: unknown, key?: string): string {
  if (typeof field !== 'string') return '';
  const whole = cleanDoiInput(field.trim());
  if (!holdsList(field) && DOI_SHAPE.test(whole)) return whole;
  const dois = fieldDois(field);
  return (key !== undefined ? dois.find((d) => doiIdentityKey(d) === key) : undefined) ?? dois[0] ?? field.trim();
}

/** A reply that is not a full 200 (a 203, a 206 partial answer) is not an answer (review round 2). */
const NOT_200 = (status: unknown) => ({ reason: 'http_error' as const, detail: `OpenCitations answered ${String(status)}, not 200` });
import { DEFAULT_POLITE_EMAIL, type MetadataCredentials } from '../http/credentials.js';
import { classifyRequestError, isJsonObject, type Unavailable } from '../util/unavailable.js';
import { log } from '../util/log.js';

const OPENCITATIONS_API = 'https://api.opencitations.net/index/v1';

export interface CitationCountResult {
  count: number;
  source: 'opencitations';
  updatedAt: string;
}

export interface CitingWork {
  oci: string;
  citing: string; // DOI of citing work
  cited: string; // DOI of cited work
  creation: string; // Publication date
  timespan?: string;
  journal_sc?: string;
  author_sc?: string;
}

/** A citation count with COVERAGE: `count: null` with `unavailable` is "could not check". */
export interface CitationCountLookup {
  /** The count; null when OpenCitations has no record (`unavailable` absent) or could not be read. */
  count: number | null;
  /**
   * 0.12.0: present on a count of 0. OpenCitations answers 0 both for a work nobody cites and for a
   * DOI it does not hold (measured 2026-12-22: 0 for 3 of 3 invented DOIs, and for 38 of 38 recent
   * papers it has no record of), so a zero is what it returned, not a confirmed "never cited".
   */
  unconfirmed?: true;
  complete: boolean;
  unavailable?: Unavailable;
}

/** Citing works with COVERAGE: an empty list with `complete: false` is "could not check". */
export interface CitingWorksLookup {
  works: CitingWork[];
  /** 0.12.0: present on an empty list that was read whole: as a count of 0, not a confirmed "none". */
  unconfirmed?: true;
  complete: boolean;
  unavailable?: Unavailable;
}

/**
 * The User-Agent sent to OpenCitations: the library's name and the caller's contact email
 * (`creds.contactEmail`, else DEFAULT_POLITE_EMAIL). Before 0.5.0 it was a browser string.
 */
export function getOpenCitationsUserAgent(creds?: MetadataCredentials): string {
  return `referencecheck (mailto:${creds?.contactEmail || DEFAULT_POLITE_EMAIL})`;
}

/** A count value: a whole, non-negative number or a string holding only one. */
function parseCount(value: unknown): number | null {
  // A safe whole number only: '9' x 309 parsed to Infinity (round 4).
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : null;
  // Only a whole number: parseInt read "500 Internal Server Error" as 500 citations (v0.3.0 review 12).
  if (typeof value === 'string') return /^\s*\d+\s*$/u.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
  return null;
}

/** The count one record carries (`{count}`, `{citation_count}`, a bare number or string). */
function recordCount(item: unknown): number | null {
  if (isJsonObject(item)) {
    if (item.count !== undefined && item.count !== null) return parseCount(item.count);
    if (item.citation_count !== undefined && item.citation_count !== null) return parseCount(item.citation_count);
    return null;
  }
  return parseCount(item);
}

/**
 * Get citation count for a DOI, with coverage.
 *
 * OpenCitations returns the count as a string inside a one-record list ([{ "count": "42" }]);
 * a bare number, string or object is read too. A reply holding SEVERAL records is read only
 * when they all carry the same count: before 0.5.0 `data[0]` was taken whatever the others said.
 * Records that disagree, or a reply no count can be read from, are `malformed_response`.
 * An empty list is OpenCitations' answer "no record" (count null, complete).
 */
export async function getCitationCountDetailed(doi: string, creds?: MetadataCredentials): Promise<CitationCountLookup> {
  const malformed = (detail: string): CitationCountLookup =>
    ({ count: null, complete: false, unavailable: { reason: 'malformed_response', detail } });
  try {
    // A shortDOI is expanded first (0.6.0): OpenCitations has no record of one, and its empty
    // answer read as "no citations", complete.
    // No DOI read (a doi.org link that leads elsewhere): nothing asked, no answer (round 5).
    if (!cleanDoiInput(doi)) return { count: null, complete: false, unavailable: NO_DOI_READ };
    const { doi: cleanDOI, unexpanded } = await doiForLookup(cleanDoiInput(doi), creds);
    if (unexpanded) return { count: null, complete: false, unavailable: unexpanded };
    const url = `${OPENCITATIONS_API}/citation-count/${encodeURIComponent(cleanDOI)}`;

    const response = await axios.get(url, {
      headers: { Accept: 'application/json', 'User-Agent': getOpenCitationsUserAgent(creds) },
      timeout: 20000, // OpenCitations can be slow
    });

    if (response.status !== 200) return { count: null, complete: false, unavailable: NOT_200(response.status) };
    const data = response.data;
    if (Array.isArray(data)) {
      if (data.length === 0) return { count: null, complete: true };
      const counts = data.map(recordCount);
      const readable = counts.filter((c): c is number => c !== null);
      const distinct = [...new Set(readable)];
      if (distinct.length > 1) return malformed(`OpenCitations returned ${data.length} records with different counts`);
      if (distinct.length === 0) return malformed('OpenCitations record without a readable count');
      // A readable count beside an unreadable record is kept, marked incomplete (review round 3).
      if (readable.length < counts.length) {
        return { count: distinct[0], complete: false, unavailable: { reason: 'malformed_response', detail: 'OpenCitations record without a readable count beside the count' } };
      }
      return { count: distinct[0], ...(distinct[0] === 0 ? { unconfirmed: true as const } : {}), complete: true };
    }
    const count = recordCount(data);
    return count === null ? malformed('OpenCitations 200 without a readable count') : { count, ...(count === 0 ? { unconfirmed: true as const } : {}), complete: true };
  } catch (error: unknown) {
    // OpenCitations answers an unknown DOI with 200 `[{"count":"0"}]`; its 404 means the
    // route does not exist (measured 2026-12-09), so a 404 is never an answer about the work.
    const unavailable = classifyRequestError(error, 'route') ?? { reason: 'http_error' as const };
    if (unavailable.reason !== 'timeout') log.warn(`OpenCitations error for ${doi}:`, unavailable.reason, unavailable.detail ?? '');
    return { count: null, complete: false, unavailable };
  }
}

/**
 * Get citation count for a DOI.
 * @returns the count, or null when OpenCitations has no record OR could not be asked. Use
 *   `getCitationCountDetailed` to tell those apart.
 */
export async function getCitationCount(doi: string, creds?: MetadataCredentials): Promise<number | null> {
  return (await getCitationCountDetailed(doi, creds)).count;
}

/**
 * List of citing works for a DOI, with coverage. An empty list is "none recorded"; a failure,
 * a 404 (OpenCitations' "no such route"), or a 200 that is not a list of records citing THIS
 * DOI, is `complete: false`.
 */
export async function getCitingWorksDetailed(doi: string, creds?: MetadataCredentials): Promise<CitingWorksLookup> {
  try {
    // No DOI read (a doi.org link that leads elsewhere): nothing asked, no answer (round 5).
    if (!cleanDoiInput(doi)) return { works: [], complete: false, unavailable: NO_DOI_READ };
    const { doi: cleanDOI, unexpanded } = await doiForLookup(cleanDoiInput(doi), creds);
    if (unexpanded) return { works: [], complete: false, unavailable: unexpanded };
    const response = await axios.get(`${OPENCITATIONS_API}/citations/${encodeURIComponent(cleanDOI)}`, {
      headers: { Accept: 'application/json', 'User-Agent': getOpenCitationsUserAgent(creds) },
      timeout: 10000,
    });

    if (response.status !== 200) return { works: [], complete: false, unavailable: NOT_200(response.status) };
    const data = response.data;
    if (!Array.isArray(data) || data.some((item) => !isJsonObject(item))) {
      return { works: [], complete: false, unavailable: { reason: 'malformed_response', detail: 'OpenCitations 200 without a list of records' } };
    }
    // Each row must cite the DOI asked about and name the citing work. The rows that do are
    // kept; any other row makes the list incomplete (review round 3: one bad row erased all).
    const key = doiIdentityKey(cleanDOI);
    // A citing field whose only DOI is a doi.org link that gives none names no citing work
    // (0.6.0 review round 6), read per identifier (round 7: a `coci =>` prefix hid the link, and
    // a rejected `url:` identifier beside a readable DOI dropped the row).
    // reason: OpenCitations rows are untyped JSON; each field read is checked before use.
    const good = data.filter((item: any) => namesDoi(item.cited, key) && typeof item.citing === 'string' && item.citing.trim() !== ''
      && !namesRejectedDoiOnly(item.citing));
    const bad = data.length - good.length;
    return {
      ...(bad > 0
        ? { complete: false as const, unavailable: { reason: 'malformed_response' as const, detail: `${bad} OpenCitations row(s) that do not cite this DOI or name no citing work` } }
        : { ...(good.length === 0 ? { unconfirmed: true as const } : {}), complete: true as const }),
      works: good.map((item: any) => ({
        oci: item.oci || '',
        // Cleaned: a `coci => ` prefix, a `doi:` tag or a resolver link is not part of the DOI (0.6.0).
        citing: reportedDoi(item.citing),
        cited: reportedDoi(item.cited, key),
        creation: item.creation || '',
        timespan: item.timespan,
        journal_sc: item.journal_sc,
        author_sc: item.author_sc,
      })),
    };
  } catch (error: unknown) {
    const unavailable = classifyRequestError(error, 'route') ?? { reason: 'http_error' as const };
    log.warn(`OpenCitations citing works check failed for ${doi}:`, unavailable.reason, unavailable.detail ?? '');
    return { works: [], complete: false, unavailable };
  }
}

/**
 * Get list of citing works for a DOI.
 * @returns the citing works; `[]` both for "none recorded" and for "could not check". Use
 *   `getCitingWorksDetailed` to tell those apart.
 */
export async function getCitingWorks(doi: string, creds?: MetadataCredentials): Promise<CitingWork[]> {
  return (await getCitingWorksDetailed(doi, creds)).works;
}
