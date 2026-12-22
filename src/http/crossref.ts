/**
 * Crossref API Integration
 * DOI validation and lookup using Crossref APIs
 */

import axios, { AxiosRequestConfig, AxiosResponse } from 'axios';
import { formatError } from '../util/formatError.js';
import type { MetadataCredentials } from './credentials.js';
import { DEFAULT_POLITE_EMAIL } from './credentials.js';
import { cleanDoiInput, DOI_SHAPE, doiIdentityKey, foldForMatch, parseDoi, withoutInvisibleInWord, matchLength } from '../util/normalize.js';
import { workPublicationDate } from '../util/workStamp.js';
import { log } from '../util/log.js';
import { closestYearGap, crossrefYears, referenceYears, YEAR_SRC } from '../util/years.js';
import { noticeMismatch, recordIsNotice, withoutLinkedNotes } from '../util/notices.js';
import { classifyRequestError, expect200, isCrossrefOwnMiss, type Unavailable } from '../util/unavailable.js';
import { NO_DOI_READ } from '../doi/shortDoi.js';
import { expandShortDoi, isRegistered } from '../doi/shortDoi.js';
import { isShortFormDoi } from '../doi/doiShape.js';
import { doiRegistrant } from '../doi/registrants.js';
import {
  GROUP_WORD, NAME_PARTICLES, crossScript, editDistance, looseInitial, looseSurnameMatch, sameSurname, scriptOf, scriptsComparable,
} from '../util/surnames.js';
import { IS_INITIAL, IS_INITIAL4, OTHER_CONNECTOR_SRC, VANCOUVER_INITIALS_SRC } from '../util/initials.js';
import { PART_WORD, ROMAN, partNumber, differentParts, recordParts, recordNamedPart } from '../util/parts.js';
import { decodeEntities } from '../util/entities.js';
import { journalAndLocator } from '../predatory/journalFromLocator.js';

export interface CrossrefResult {
  found: boolean;
  doi?: string;
  title?: string;
  authors?: string[];
  publishedDate?: string;
  journal?: string;
  score: number;
  rawData?: any;
  /**
   * Set only on a result of the DOI search (findDOIFromReference / -Detailed): how the
   * accepted candidate compared with the reference. `not_comparable` means the check had
   * nothing to compare and did not reject; it is never reported as `matched`.
   */
  authorCheck?: DoiMatchCheck;
  yearCheck?: DoiMatchCheck;
  titleCheck?: DoiMatchCheck;
}

const CROSSREF_API = 'https://api.crossref.org/works';

/** In-memory DOI validation cache (SP3). Avoids re-fetching the same DOI across re-uploads/re-processes within one worker session. */
const doiValidationCache = new Map<string, { result: any; timestamp: number }>();
const DOI_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

/**
 * Get Crossref email from credentials (for polite pool)
 */
function getCrossrefEmail(creds?: MetadataCredentials): string {
  return creds?.crossrefEmail || DEFAULT_POLITE_EMAIL;
}

/**
 * Polite-pool User-Agent header that Crossref's polite pool requires for
 * higher rate limits. Every Crossref request from the worker MUST go through
 * this header (use the `crossrefGet` helper below — do not call `axios.get`
 * against api.crossref.org directly).
 */
export function getCrossrefUserAgent(creds?: MetadataCredentials): string {
  // The library's name, never one consumer's (0.12.0, d-1724d0: it said Scimeto/1.0 for every caller).
  return `referencecheck (mailto:${getCrossrefEmail(creds)})`;
}

/**
 * Shared Crossref GET with polite-pool UA and retry on 429/502/503/504.
 *
 * - 429 honors the Retry-After header (seconds). Falls back to exponential
 *   backoff if absent. Caps the wait per attempt at 30s.
 * - 502/503/504 wait 2s, then 4s, before the next attempt (other 5xx are not retried).
 * - Up to 3 attempts. After exhausting retries, throws the last error so
 *   callers can decide how to surface the failure.
 *
 * Use this for every Crossref request from the worker. The four other call
 * sites (citationRepliesService, preprintDetectionService, expressionOfConcern,
 * retractionChecker) bypassed retries before; routing them through here is
 * what stops Nature/high-traffic-journal stress runs from cascading 429s.
 */
export async function crossrefGet<T = any>(
  url: string,
  config: AxiosRequestConfig = {},
  creds?: MetadataCredentials
): Promise<AxiosResponse<T>> {
  const maxAttempts = 3;
  const headers = {
    'User-Agent': getCrossrefUserAgent(creds),
    Accept: 'application/json',
    ...(config.headers ?? {}),
  };

  let lastError: any;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const response = await axios.get<T>(url, { timeout: 10000, ...config, headers });
      // Only a 200 is a whole answer (0.7.0, d-e1d716); a caller with its own validateStatus reads the status itself.
      return config.validateStatus ? response : expect200(response);
    } catch (err: any) {
      lastError = err;
      const status = err?.response?.status;
      const isRateLimit = status === 429;
      const isServerError = status === 502 || status === 503 || status === 504;
      if (!(isRateLimit || isServerError) || attempt === maxAttempts - 1) {
        throw err;
      }

      let delayMs: number;
      if (isRateLimit) {
        const retryAfterRaw = err.response?.headers?.['retry-after'];
        const retryAfterSec = retryAfterRaw ? parseInt(String(retryAfterRaw), 10) : NaN;
        delayMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(retryAfterSec * 1000, 30000)
          : Math.min(2000 * Math.pow(2, attempt), 30000);
        log.warn(
          `Crossref 429 for ${url} — backing off ${delayMs}ms (attempt ${attempt + 1}/${maxAttempts})`
        );
      } else {
        delayMs = 2000 * (attempt + 1);
        log.warn(
          `Crossref ${status} for ${url} — retrying in ${delayMs}ms (attempt ${attempt + 1}/${maxAttempts})`
        );
      }
      await new Promise(r => setTimeout(r, delayMs));
    }
  }
  throw lastError;
}

/**
 * A resolver redirect target that is not doi.org itself (an absolute http(s) URL elsewhere). Reads
 * the resolver's own Location header, not a written DOI, so any doi.org subdomain and port count
 * (a root-dot host too: 0.6.0 review round 9).
 */
function isOffResolver(location: unknown): boolean {
  if (typeof location !== 'string') return false;
  const m = /^https?:\/\/([^/?#]+)/i.exec(location.trim());
  return !!m && !/^(?:[a-z0-9-]+\.)*doi\.org\.?(?::\d*)?$/i.test(m[1]);
}

/**
 * Validate a DOI by checking if it exists in Crossref
 * Falls back to DOI resolver (doi.org) if Crossref doesn't have it
 */
export async function validateDOI(doi: string, creds?: MetadataCredentials): Promise<{
  valid: boolean;
  data?: CrossrefResult;
  error?: string;
  source?: 'crossref' | 'resolver';
  /**
   * Set when `valid` is false because no source answered (0.7.0, d-d220c5): the DOI may still
   * be registered. Absent on a definitive "not registered" (Crossref 404 and doi.org 404, a
   * shortDOI doi.org does not know) and on a valid DOI.
   */
  unavailable?: Unavailable;
}> {
  try {
    // Clean DOI (remove https://doi.org/ prefix if present)
    const cleanDOI = cleanDoiInput(doi);
    // A doi.org link that leads elsewhere gives no DOI (0.6.0 review round 5): nothing to ask.
    if (typeof doi === 'string' && parseDoi(doi).elsewhere) return { valid: false, error: 'no DOI read: the doi.org link leads to no DOI', unavailable: NO_DOI_READ };

    // A shortDOI (`10/abc`) is validated by its expansion. Crossref answers 404 for it, and
    // doi.org redirects it to doi.org/<full DOI>, which the resolver fallback below does not
    // take as proof (it must leave doi.org): before 0.5.0 that fallback accepted any 3xx, so
    // the shortDOI passed; in 0.5.0 as first built it was rejected (consult 2026-12-09).
    if (isShortFormDoi(cleanDOI)) {
      const expansion = await expandShortDoi(cleanDOI, { creds });
      if (expansion.expanded && expansion.doi) {
        // doi.org's expansion already proves the shortDOI is registered. When the full DOI
        // then cannot be asked about (a `[source]` error: 429, timeout, 5xx), it stays valid
        // on the resolver's word, as a registered full DOI does (review round 2).
        const full = await validateDOI(expansion.doi, creds);
        if (!full.valid && typeof full.error === 'string' && full.error.startsWith('[')) {
          return { valid: true, source: 'resolver', data: { found: true, doi: expansion.doi, score: 50 } };
        }
        // doi.org registered the alias, yet its full DOI is not found: say both (0.6.0: before,
        // "invalid" alone hid that doi.org and Crossref disagree).
        if (!full.valid) return { ...full, error: `shortDOI ${cleanDOI} is registered at doi.org as ${expansion.doi}, but that DOI: ${full.error ?? 'not found'}` };
        return full;
      }
      if (expansion.reason === 'not-registered' || expansion.reason === 'malformed') {
        return { valid: false, error: `shortDOI ${expansion.reason === 'malformed' ? 'is malformed' : 'is not registered'}` };
      }
      return { valid: false, error: `[DOI resolver] shortDOI not expanded (${expansion.reason}${expansion.error ? `: ${expansion.error}` : ''})`,
        unavailable: { reason: expansion.unavailable?.reason ?? 'network', detail: `shortDOI not expanded (${expansion.reason}${expansion.unavailable?.detail ? `: ${expansion.unavailable.detail}` : ''})` } };
    }

    // Check in-memory cache first (SP3); one key per DOI (doiIdentityKey).
    const cacheKey = doiIdentityKey(cleanDOI);
    const cached = doiValidationCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < DOI_CACHE_TTL_MS) {
      return cached.result;
    }

    // First, try Crossref API (retry on 429/502/503/504 via shared helper)
    let crossrefError: any;
    try {
      const response = await crossrefGet(`${CROSSREF_API}/${encodeURIComponent(cleanDOI)}`, {}, creds);
      const message = response.data?.message;
      if (response.status === 200 && (!message || typeof message !== 'object' || Array.isArray(message))) {
        // A 200 without a work record (a captive portal's HTML) is no answer: report the
        // source as unavailable, never as an invalid DOI (v0.3.0 review 12; it was a TypeError).
        return { valid: false, error: '[Crossref API] 200 without a work record', unavailable: { reason: 'malformed_response', detail: '200 without a work record' } };
      }
      // A record of another work does not make this DOI valid (v0.4.0 consult, Sol B1). Checked
      // whatever the input's shape, and only a string DOI counts (0.6.0: before, a DOI held in a
      // list was read through String() and returned as data.doi).
      if (response.status === 200 && (typeof message.DOI !== 'string' || doiIdentityKey(message.DOI) !== doiIdentityKey(cleanDOI))) {
        return { valid: false, error: `[Crossref API] 200 with the record of another DOI (${String(message.DOI).slice(0, 80)})`,
          unavailable: { reason: 'malformed_response', detail: '200 with the record of another DOI' } };
      }
      if (response.status === 200) {

        const validResult = {
          valid: true,
          source: 'crossref' as const,
          data: toCrossrefResult(message, 100),
        };
        doiValidationCache.set(cacheKey, { result: validResult, timestamp: Date.now() });
        return validResult;
      }
    } catch (err: any) {
      crossrefError = err;
    }

    try {
      // If Crossref returns 404, try DOI resolver as fallback
      // Only Crossref's own "Resource not found." sends the DOI to doi.org; a route miss is no
      // answer and falls through to the error below (d-7f4447).
      if (crossrefError?.response?.status === 404 && isCrossrefOwnMiss(crossrefError.response.data)) {
        log.debug(`DOI ${cleanDOI} not found in Crossref, checking DOI resolver...`);

        // Fallback: does doi.org REDIRECT the DOI somewhere else? Only a 3xx whose Location
        // leaves doi.org proves the DOI is registered. Before 0.5.0 any 2xx/3xx counted, so an
        // intercepting network's HTML 200 made every DOI "valid" (consult F10).
        try {
          const resolverResponse = await axios.head(`https://doi.org/${encodeURIComponent(cleanDOI)}`, {
            timeout: 10000,
            maxRedirects: 0,
            validateStatus: () => true,
          });
          const status = resolverResponse.status;
          const location = resolverResponse.headers?.location;
          if (status >= 300 && status < 400 && isOffResolver(location)) {
            log.debug(`DOI ${cleanDOI} resolves via doi.org (status: ${status})`);
            return {
              valid: true,
              source: 'resolver',
              data: {
                found: true,
                doi: cleanDOI,
                score: 50, // Lower score since we don't have full metadata
              },
            };
          }
          // A resolver 404 is an HTML page any proxy can serve: the handle API decides (d-d882de).
          if (status === 404) {
            const registered = await isRegistered(cleanDOI, creds);
            if (registered === false) return { valid: false, error: 'DOI not found in Crossref and does not resolve via DOI resolver' };
            if (registered === true) return { valid: true, source: 'resolver', data: { found: true, doi: cleanDOI, score: 50 } };
            return { valid: false, error: '[DOI resolver] 404 the handle API did not confirm',
              unavailable: { reason: 'http_error', detail: 'doi.org 404 the handle API did not confirm' } };
          }
          // Anything else (a 200 page, a redirect back onto doi.org, a 5xx) is no answer.
          return { valid: false, error: `[DOI resolver] no answer (status ${status}${typeof location === 'string' ? `, location ${location.slice(0, 80)}` : ''})`,
            unavailable: { reason: status === 429 ? 'rate_limited' : status >= 500 ? 'server_error' : 'http_error', detail: `doi.org ${status}` } };
        } catch (resolverError: any) {
          log.warn(`DOI resolver check failed for ${cleanDOI}:`, resolverError.message);
          return { valid: false, error: formatError(resolverError, 'DOI resolver'), unavailable: classifyRequestError(resolverError, 'route') ?? undefined };
        }
      }

      // For other Crossref errors (including 503 after retries), return the error
      log.error('DOI validation error:', crossrefError?.message ?? crossrefError);
      return { valid: false, error: formatError(crossrefError, 'Crossref API'), unavailable: classifyRequestError(crossrefError, 'not_indexed', isCrossrefOwnMiss) ?? undefined };
    } catch (_) {
      throw crossrefError;
    }
  } catch (error: any) {
    log.error('Unexpected DOI validation error:', error.message);
    return { valid: false, error: formatError(error, 'Crossref validation'), unavailable: classifyRequestError(error, 'route') ?? undefined };
  }

  return { valid: false, error: 'DOI validation failed', unavailable: { reason: 'http_error', detail: 'no 200 from Crossref' } };
}

/** A volume with a page range ("181, 125-136", "45(3): 12-20"); a year is no volume. */
const VOLUME_AND_PAGES = /(?<![\p{L}\p{N}])\d{1,3}\s*(?:\(\s*[\p{N}–-]{1,7}\s*\))?\s*[,:]\s*(?:pp?\.?\s*)?[a-z]?\d{1,6}\s*[-–—]\s*[a-z]?\d{1,6}(?!\p{N})/iu;

/**
 * Check if reference text indicates an unpublishable work that typically doesn't have a DOI
 * (theses, dissertations, unpublished manuscripts, personal communications, etc.)
 */
function isUnpublishableWork(referenceText: string): boolean {
  const lowerText = referenceText.toLowerCase();
  // A volume with pages is a journal's: the marker is then a word of the title ("Reliability via
  // synthetic a priori. Reichenbach's doctoral thesis on probability. Synthese, 181, 125-136",
  // 0.12.0, d-b2deae). Not Dissertation Abstracts, which gives a thesis a volume and page.
  if (VOLUME_AND_PAGES.test(referenceText) && !/dissertation\s+abstracts/iu.test(referenceText)) return false;
  const unpublishablePatterns = [
    /\b(doctoral|master'?s?|phd|honours?|honors?)\s*(dissertation|thesis)\b/i,
    /\bunpublished\s*(manuscript|manual|report|paper|work)\b/i,
    /\b(thesis|dissertation)\b.*\buniversity\b/i,
    /\[unpublished\]/i,
    /\[thesis\]/i,
    /\[dissertation\]/i,
    /\bpersonal\s+communication\b/i,
    /\bin\s+preparation\b/i,
    /\bsubmitted\s+for\s+publication\b/i,
    /\bunder\s+review\b/i,
    /\bmanuscript\s+in\s+preparation\b/i,
  ];

  return unpublishablePatterns.some(pattern => pattern.test(lowerText));
}

/**
 * Particles as a regex alternation, with either first-letter case ("van der Berg JH",
 * "Van Dyke, J.", "De la Cruz M", "de la Cruz, M.").
 */
const PARTICLE_ANY_CASE = `(?:${NAME_PARTICLES.map((w) => `[${w[0]}${w[0].toUpperCase()}]${w.slice(1)}`).join('|')})`;

/**
 * Vancouver / NLM author lists ("Hoddy KK, Gibbons C, et al. Title."): a surname, then
 * capital initials with no comma between them. Read from the start of the reference up to
 * the first ". "; empty unless the FIRST entry has that shape. The APA pattern below read
 * "Hoddy KK, Gibbons C" as surname "KK" (d-e977e3). A surname needs a lower-case letter, so
 * initials are never one. Name particles in either case ("van der Berg JH", "Van Dyke J",
 * "De la Cruz M", "Le Roux P") and one further surname word ("Garcia Marquez G") are part of
 * the surname read (round 13: those entries were not read, the list came back empty and the
 * author check was skipped). Every word of the surname needs a lower-case letter, so
 * "Hoddy KK Gibbons C." is not read as surname "Hoddy KK Gibbons". Round 14: up to two
 * further surname words ("Garcia Lopez Marquez G"), dotted initials ("Smith J.A.", "Jones
 * K."), a suffix after the initials ("Smith JA Jr", "Smith JA 3rd"); entries may be joined by
 * ",", ";", "&" or "and" (those lists were not read, the list came back empty and any record
 * with the title was accepted). 0.10.0 (consult round 3): up to four initials ("Gioia SMCL") and a
 * particle with an initial after them ("Gomes LE de O", Luiz Eduardo de Oliveira Gomes). 0.12.0
 * (d-b2deae): particles inside the surname ("Mar da Costa NY", "Machado Pereira da Silva MA"; the
 * entry was not read, and the right record was rejected on "NY") and written on to the initials
 * ("Rocha JECda", "Vitre RDe").
 */
const VANCOUVER_ENTRY = new RegExp(`^((?:${PARTICLE_ANY_CASE}\\s+)*\\p{Lu}[\\p{L}'’-]*\\p{Ll}[\\p{L}'’-]*(?:\\s+(?:${PARTICLE_ANY_CASE}\\s+)*\\p{Lu}[\\p{L}'’-]*\\p{Ll}[\\p{L}'’-]*){0,2})\\s+(${VANCOUVER_INITIALS_SRC})(?:[dD](?:e|a|o|os|as))?(?:\\s+(?:de|da|do|dos|das)\\s+\\p{Lu}\\.?)?(?:\\s+(?:Jr|Sr|II|III|IV|2nd|3rd|4th)\\.?)?$`, 'u');
/**
 * A Vancouver entry written in capitals ("IWAMOTO J", "VAN DER BERG JH", "GARCIA MARQUEZ G",
 * "MÜLLER K"): the surname words have no lower-case letter, so VANCOUVER_ENTRY did not read
 * them and the list came back with its first word only (0.10.0, d-549047). Each surname word
 * has two letters or more; the initials one to three capitals.
 */
const PARTICLE_CAPS = `(?:${NAME_PARTICLES.map((w) => w.toUpperCase()).join('|')})`;
const VANCOUVER_CAPS_ENTRY = new RegExp(`^((?:${PARTICLE_CAPS}\\s+)*\\p{Lu}[\\p{Lu}'’-]*\\p{Lu}(?:\\s+\\p{Lu}[\\p{Lu}'’-]*\\p{Lu}){0,2})\\s+(${VANCOUVER_INITIALS_SRC})(?:\\s+(?:JR|SR|II|III|IV|Jr|Sr|2nd|3rd|4th)\\.?)?$`, 'u');
/** An author-entry word that joins two entries: "and", the "et" of "et al.", "und", "y", "e" (d-3b6eb7). */
const isConnector = (w: string) => /^(?:and|et)$/i.test(w) || /^(?:und|y|e)$/u.test(w);
/** Separators between Vancouver entries ("and others" closes a list, it is not one). */
const VANCOUVER_SEPARATOR = new RegExp(String.raw`\s*(?:,|;|&|\band\b(?!\s+others\b)|${OTHER_CONNECTOR_SRC})\s*`, 'u');
/** "et al", "et al.", "and others" closing a Vancouver entry without a comma before it. */
const ENTRY_ET_AL = /^(.*?)\s+(?:et\.?\s*al\b|and\s+others\b)/i;

/**
 * The Vancouver reading of an author section: its surnames, and, when the text can also be read
 * given-first, the surname of that other reading (`alternative`).
 *
 * One entry ending in ONE initial, cut at its period, then a surname-like run ("Michael J. |
 * LaCour", "Michael J. | van der Berg", "Alex J. | K. Smith", "Michael J. | LaCour Jr"): either
 * a name written given-first ("Michael" a given name) or a one-author Vancouver reference whose
 * title starts with that word ("Hoddy K. | Sleep and memory"). The text cannot tell them apart,
 * so both readings are kept (round 12: round 11 read every such section given-first and
 * rejected the right DOI of one-author Vancouver references). An entry followed by "et al." is
 * a Vancouver list, never a given name.
 */
function vancouverReading(section: string): { surnames: string[]; alternative: string | null } {
  const cut = section.search(/\.\s/);
  const list = cut >= 0 ? section.slice(0, cut) : section;
  const out: string[] = [];
  let lastInitials = '';
  let etAl = false;
  // An entry closed by "et al" / "and others" ends the list ("Hoddy K et al Sleep and ...",
  // with no period after "al", is cut there).
  for (const raw of list.split(VANCOUVER_SEPARATOR).filter(Boolean)) {
    if (/^et al\.?$/i.test(raw)) { etAl = true; continue; }
    const closed = raw.match(ENTRY_ET_AL);
    const entry = closed ? closed[1] : raw;
    const m = entry.match(VANCOUVER_ENTRY) ?? entry.match(VANCOUVER_CAPS_ENTRY);
    if (!m) break;
    out.push(m[1]);
    lastInitials = m[2].replace(/[^\p{Lu}]/gu, '');
    if (closed) { etAl = true; break; }
  }
  if (out.length !== 1 || lastInitials.length !== 1 || cut < 0 || etAl) return { surnames: out, alternative: null };
  const tail = section.slice(cut + 2).trim().match(GIVEN_FIRST_TAIL);
  return { surnames: out, alternative: tail ? tail[1] : null };
}

/**
 * Given names first: "Michael J. LaCour, Donald P. Green", "J. A. Smith, K. Jones", "Jordan
 * B. Fishman and Eric A. Berg". Each entry is given names (capitalised words) or initials
 * (one capital, a period optional, "J.-P."), then the surname (name particles allowed before
 * it). Read from the start up to the first entry of another shape (a title in quotes, an
 * APA "Smith"), so a title is not read. Two-letter capitals ("KK") are Vancouver initials,
 * never a given part here.
 */
const GIVEN_PART = `(?:\\p{Lu}\\p{Ll}+(?:-\\p{Lu}\\p{Ll}+)?|\\p{Lu}\\.?(?:-\\p{Lu}\\.?)?)`;
const GIVEN_FIRST_ENTRY = new RegExp(`^(?:${GIVEN_PART}\\s+)+((?:${PARTICLE_ANY_CASE}\\s+)*\\p{Lu}[\\p{L}'’-]*\\p{Ll}[\\p{L}'’-]*)\\.?$`, 'u');
interface GivenFirstReading {
  names: string[];
  /** Entries with a dotted initial ("Donald P. Long"): two of them make a given-first list. */
  withInitial: number;
  /** A name whose entry was followed by a piece starting in lower case ("Smith J Sleep | and
   *  memory"): the "and" was the title's, so the name may be a title word. */
  runOn: Set<string>;
}
function givenFirstSurnames(section: string): GivenFirstReading {
  const out: GivenFirstReading = { names: [], withInitial: 0, runOn: new Set() };
  const parts = section.split(new RegExp(String.raw`(\s*(?:,|;|&|\band\b|${OTHER_CONNECTOR_SRC})\s*)`, 'u'));
  const pieces: string[] = [];
  const before: string[] = [];
  for (let k = 0; k < parts.length; k += 2) {
    const p = parts[k].trim();
    if (p) { pieces.push(p); before.push((parts[k - 1] ?? '').trim()); }
  }
  const entries: Array<{ name: string; runOn: boolean }> = [];
  for (const [i, piece] of pieces.entries()) {
    if (/^et\.?\s+al\.?$/i.test(piece)) continue;
    // A group author before the persons ("CMS Collaboration, A. M. Sirunyan et al."): its name
    // is compared as a group, and the persons after it are read (0.10.0, d-6edcfa).
    if (entries.length === 0 && i === 0 && pieces.length > 1 && isGroupName(piece) && !GIVEN_FIRST_ENTRY.test(piece)) continue;
    // "et al." written in the entry closes the list ("A. M. Sirunyan et al., JHEP ...", "A. M.
    // Sirunyan et al. [CMS]"): the name before it is read (0.10.0, d-4af8ee).
    const closed = GIVEN_FIRST_ENTRY.test(piece) ? null : piece.match(/^(.+?)\s+et\.?\s*al\b\.?/iu);
    const m = closed ? closed[1].match(GIVEN_FIRST_ENTRY) : piece.match(GIVEN_FIRST_ENTRY);
    if (m && closed && !CORPORATE_WORD.test(closed[1])) {
      if (/\p{Lu}\.\s/u.test(closed[1])) out.withInitial++;
      entries.push({ name: m[1], runOn: false });
      break;
    }
    if (!m || CORPORATE_WORD.test(piece)) {
      // The last entry runs on into the title ("..., Donald P. Green. Brown and the ..."): read
      // its surname up to the period (round 13), once an earlier entry was read given-first.
      const last = entries.length > 0 ? piece.match(GIVEN_FIRST_LAST) : null;
      if (last && !CORPORATE_WORD.test(last[0])) {
        entries.push({ name: last[1], runOn: false });
        if (/\p{Lu}\.\s/u.test(last[0])) out.withInitial++;
      } else {
        // The piece after the previous entry is not a name: that entry ran on into the title
        // ("Young K Smith and Jones revisited", "Wang Xiaoming Smith and ...") and its surname
        // may be a title word (round 15). A piece that starts as a given-first entry with a
        // dotted initial still counts towards a given-first list ("Donald P. Long: Title").
        // After a comma the entry ended there ("J. A. Smith, Smith and Jones revisited").
        if (entries.length > 0 && before[i] !== ',') entries[entries.length - 1].runOn = true;
        if (/^\p{Lu}\p{Ll}+\s+\p{Lu}\.\s+\p{Lu}/u.test(piece)) out.withInitial++;
      }
      break;
    }
    if (/\p{Lu}\.\s/u.test(piece)) out.withInitial++;
    entries.push({ name: m[1], runOn: pieces[i + 1] !== undefined && /^\p{Ll}/u.test(pieces[i + 1]) });
  }
  for (const e of entries) if (!out.names.includes(e.name)) out.names.push(e.name);
  // A name is a second reading only when every entry that read it ran on into the title
  // ("Michael J. Young, Donald P. Long Young and ...": the first Young is an author).
  for (const e of entries) if (e.runOn && !entries.some((o) => o.name === e.name && !o.runOn)) out.runOn.add(e.name);
  return out;
}
const GIVEN_FIRST_LAST = new RegExp(`^(?:${GIVEN_PART}\\s+)+((?:${PARTICLE_ANY_CASE}\\s+)*\\p{Lu}[\\p{L}'’-]*\\p{Ll}[\\p{L}'’-]*)(?=\\.\\s)`, 'u');

/**
 * "Surname, I." with the surname's particles and further words: "Van Dyke, J." gives
 * "Van Dyke", "de la Cruz, M." gives "de la Cruz", "Garcia Marquez, G." gives "Garcia
 * Marquez" (one word only used to be read, so "Van Dyke" became "Dyke" and failed against
 * Crossref "VanDyke"). Unicode letters (2026-11-18): the ASCII class stopped at the first
 * accent, so "Müller, K." yielded no surname and the author check was silently skipped.
 */
const SURNAME = `(?:${PARTICLE_ANY_CASE}\\s+)*\\p{Lu}[\\p{L}'’-]+(?:\\s+\\p{Lu}[\\p{L}'’-]*\\p{Ll}[\\p{L}'’-]*){0,2}`;
const APA_AUTHOR = new RegExp(`(?<![\\p{L}'’-])(${SURNAME})(?:\\s*,\\s*\\p{Lu}\\.?)+`, 'gu');
/**
 * A surname alone at the start ("Smith (2019)", "Smith. 2019", "Smith & Jones"): followed by a
 * comma, period, "&", "and", "et al.", a bracket or the end of the author section. A
 * reference that starts with its title ("Retracted: Faux Reality Detector. (2024)",
 * "Mechanisms responsible for ...") has no surname to read (round 11: its first word was read
 * as a surname and rejected the right DOI).
 */
const LEADING_SURNAME = new RegExp(`^(${SURNAME})(?=\\s*(?:[,.;&(]|\\band\\b|\\bet al\\b|$|${OTHER_CONNECTOR_SRC}))`, 'u');
/** After a cut middle initial: more initials ("K. "), then a surname with its particles and words. */
const GIVEN_FIRST_TAIL = new RegExp(`^(?:\\p{Lu}\\.\\s*)*(${SURNAME})`, 'u');

/**
 * Surnames read from a reference. `uncertain` holds the ones read by a second reading of an
 * ambiguous author section ("Hoddy K. Sleep and memory": "Sleep" may be a title word): such a
 * surname does not match a record whose title starts with it, so a record by an author named
 * like the title's first word is not taken for the cited work (round 12).
 */
interface ReferenceAuthors { names: string[]; uncertain: Set<string> }

/**
 * Extract author last names from reference text (simplified extraction), as written
 * (not folded: validateDOIMatch needs the script and the digraph spelling).
 *
 * A Vancouver list ("Hoddy KK, Gibbons C.") is read alone. Otherwise the surnames of every
 * other reading are kept: the APA "Surname, I." pattern and the given-first reader
 * ("Michael J. LaCour, Donald P. Green"); a surname from either counts (round 11). When the
 * text reads both as one Vancouver author and given-first ("Hoddy K. Sleep and memory",
 * "Michael J. LaCour. Title"), the surnames of both readings are kept, those of the second
 * reading as `uncertain` (round 12).
 */
function extractAuthorsFromReference(referenceText: string): ReferenceAuthors {
  const read = readAuthors(referenceText);
  // Every surname 0.2.x read is kept (round 15): the readers above add readings, they never
  // take one away, so no author section is read with fewer names than 0.2.x read (rounds 11 to
  // 15 each found a shape the new readers did not recognise, and an empty list skips the
  // author check). A 0.2.x name the new readers did not read is uncertain: it may be a title
  // word (a reference that starts with its title, "Sleep and memory ...", or 0.2.x's comma
  // pattern on "Diabetes, Obesity and ..."), so it does not count for a record whose title has
  // that word. A name both read, where the new readers had it as a second reading only (the
  // family-first first word, "Wang Xiaoming and Li Hua. Wang and ..."), counts. A group author
  // ("Research Group.") reads no person, as before.
  const authorSection = (referenceText.split(/\(\d{4}/)[0] || '').trim();
  if (read.names.length === 0 && isGroupName(authorSection.split(/[.,;(]/)[0])) return read;
  const legacy = legacySurnames(referenceText);
  // A first word followed by initials ("Smith J: Smith and Jones revisited", "Smith JA Jr ...")
  // is an author even when the title repeats it.
  const withInitials = legacy.firstWord && FIRST_WORD_INITIALS.test(authorSection);
  for (const name of legacy.names) {
    const known = read.names.find((n) => foldForMatch(n) === foldForMatch(name));
    if (known !== undefined) {
      if (legacy.firstWord) read.uncertain.delete(known);
      continue;
    }
    read.names.push(name);
    if (!withInitials) read.uncertain.add(name);
  }
  return read;
}

const FIRST_WORD_INITIALS = /^\p{Lu}[\p{L}'’-]*\p{Ll}[\p{L}'’-]*\s+\p{Lu}(?:\.?-?\p{Lu}){0,2}\.?(?=[\s:,;.]|$)/u;

/**
 * The 0.2.x author reader (33278cf), with Unicode letters: 0.2.x's ASCII classes cut "GARCÍA J"
 * to "GARC", which its loose compare accepted against "García" and the whole-word compare
 * does not (round 16). `firstWord` when it read the first word only.
 */
function legacySurnames(referenceText: string): { names: string[]; firstWord: boolean } {
  const authorSection = (referenceText.split(/\(\d{4}/)[0] || '').trim();
  const lastNames: string[] = [];
  const authorPattern = /(\p{Lu}[\p{L}'’-]+)(?:\s*,\s*\p{Lu}\.?)+/gu;
  let match;
  while ((match = authorPattern.exec(authorSection)) !== null) lastNames.push(match[1]);
  if (lastNames.length === 0) {
    const simpleMatch = authorSection.match(/^(\p{Lu}[\p{L}'’-]+)/u);
    if (simpleMatch) return { names: [simpleMatch[1]], firstWord: true };
  }
  return { names: lastNames, firstWord: false };
}

/**
 * The surnames 0.2.x read, exactly as it read them: ASCII letters only, so "García" was read
 * "Garc" (round 27). Used only to tell which families 0.2.x matched, and whether it read the
 * first word only: "Hernández Núñez, López García" has no ASCII comma pair, so 0.2.x read
 * "Hern" (round 28).
 */
function readAs02(referenceText: string): { names: string[]; firstWord: boolean } {
  const section = (referenceText.split(/\(\d{4}/)[0] || '').trim();
  const names = [...section.matchAll(/([A-Z][a-zA-Z'-]+)(?:\s*,\s*[A-Z]\.?)+/g)].map((m) => m[1]);
  if (names.length > 0) return { names, firstWord: false };
  const first = section.match(/^([A-Z][a-zA-Z'-]+)/);
  // No comma pair: 0.2.x read the first word, or nothing, and then compared no authors at all.
  return { names: first ? [first[1]] : [], firstWord: true };
}

function readAuthors(referenceText: string): ReferenceAuthors {
  // Common patterns for authors at start of reference
  // e.g., "Smith, J. A., & Jones, B. C. (2019)" or "Smith, J.A. (2019)"
  const beforeYear = referenceText.split(/\(\d{4}/)[0] || '';
  const authorSection = beforeYear.trim();
  const vancouver = vancouverReading(authorSection);
  if (vancouver.surnames.length > 0 && vancouver.alternative === null) return { names: vancouver.surnames, uncertain: new Set() };

  const lastNames = [...authorSection.matchAll(APA_AUTHOR)].map((m) => m[1]);
  // APA_AUTHOR's repeated ", I." takes the first letter of the next surname ("Smith, J., J|ones"),
  // so an APA list lost every other author; the strict pairs add them back (d-1c228c). The loose
  // reading stays: in a given-first list ("Hope A. Nakamura, Will D. Long") the word before each
  // comma is a surname, and the labelled set's given-first verdicts rest on it.
  for (const m of authorSection.matchAll(APA_PAIR)) if (!lastNames.includes(m[1])) lastNames.push(m[1]);
  const apaCount = lastNames.length;
  const givenFirst = givenFirstSurnames(authorSection);
  for (const s of givenFirst.names) if (!lastNames.includes(s)) lastNames.push(s);
  // Two given-first entries with a dotted initial ("Michael J. Young, Donald P. Long") are a
  // given-first list: their surnames are certain even when they are title words (round 14).
  const listIsGivenFirst = givenFirst.withInitial >= 2;
  if (vancouver.alternative !== null) {
    if (!lastNames.includes(vancouver.alternative)) lastNames.push(vancouver.alternative);
    // Only the second reading is uncertain: the Vancouver surname stays (round 13: "Darwin C.
    // Darwin and ..." lost its certain "Darwin" with the uncertain one).
    const uncertain = new Set(lastNames.filter((s) => !vancouver.surnames.includes(s) && (givenFirst.runOn.has(s) || !(listIsGivenFirst && givenFirst.names.includes(s)))));
    // In a given-first list the Vancouver "surname" is the first given name ("Hope A. Nakamura,
    // Will D. Long": Hope), so it is not read (round 15).
    const vancouverNames = listIsGivenFirst ? [] : vancouver.surnames;
    return { names: [...vancouverNames, ...lastNames.filter((s) => !vancouver.surnames.includes(s))], uncertain };
  }
  const uncertain = new Set<string>(givenFirst.runOn);
  // Read given-first only, the first word may still be the surname, written family first
  // ("Wang Xiaoming and Li Hua", "Smith J Sleep and ..."): it is kept as a second, uncertain
  // reading, as 0.2.x read it (round 14).
  if (apaCount === 0 && givenFirst.names.length > 0) {
    const first = authorSection.match(/^\p{Lu}[\p{L}'’-]*\p{Ll}[\p{L}'’-]*/u)?.[0];
    if (first && !lastNames.includes(first) && !CORPORATE_WORD.test(first)) {
      lastNames.push(first);
      uncertain.add(first);
    }
  }
  // Also try simpler pattern for single author or non-standard format
  if (lastNames.length === 0) {
    const simpleMatch = authorSection.match(LEADING_SURNAME);
    if (simpleMatch && !CORPORATE_WORD.test(simpleMatch[1])) lastNames.push(simpleMatch[1]);
  }
  return { names: lastNames, uncertain };
}

/**
 * A group author ("World Health Organization", "Open Science Collaboration", "Research
 * Group") is not a surname: compared with the persons of a Crossref record it says nothing,
 * so the author check is `not_comparable` (round 11).
 */
const CORPORATE_WORD = GROUP_WORD;
const GROUP_WORD_ANY_CASE = new RegExp(GROUP_WORD.source, 'iu');

/** A group author's name, also written in capitals ("WORLD HEALTH ORGANIZATION"; 0.10.0). */
function isGroupName(text: string): boolean {
  return CORPORATE_WORD.test(text) || (!/\p{Ll}/u.test(text) && GROUP_WORD_ANY_CASE.test(text));
}

/**
 * A group author's name as compared (0.10.0, d-1a3b00): folded, a leading "the" and a closing
 * "collaboration" set aside ("The CMS collaboration", "CMS Collaboration" and "[CMS]" are one).
 */
function groupKey(name: string): string {
  return foldForMatch(name).replace(/^the /u, '').replace(/ collaboration$/u, '').trim();
}

/**
 * The group authors a reference names: its first entry when that is a group ("Open Science
 * Collaboration.", "CMS Collaboration, A. M. Sirunyan"), every surname read that is a group, and
 * a group in brackets after "et al." ("A. M. Sirunyan et al. [CMS]").
 */
function referenceGroups(section: string, names: readonly string[]): string[] {
  const out = new Set<string>();
  const first = section.split(/[.,;(]/)[0].replace(/\s+et\.?\s*al\b\.?$/iu, '').trim();
  if (isGroupName(first)) out.add(groupKey(first));
  for (const n of names) if (isGroupName(n)) out.add(groupKey(n));
  const bracket = section.match(/\bet\.?\s*al\b\.?\s*\[([^\]\n]{2,60})\]/iu);
  if (bracket) out.add(groupKey(bracket[1]));
  out.delete('');
  return [...out];
}

/** The German digraph spelling ("Müller" -> "Mueller"), so either spelling matches the other. */
const DIGRAPH: Record<string, string> = { 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'Ä': 'Ae', 'Ö': 'Oe', 'Ü': 'Ue' };
function spellings(name: string): string[] {
  const digraph = name.normalize('NFC').replace(/[äöüÄÖÜ]/g, (c) => DIGRAPH[c] ?? c);
  return digraph === name ? [name] : [name, digraph];
}

/**
 * A multi-word Crossref surname that is the leading words of a longer reading: "de Vries Jan"
 * (a family-first name read as one surname) and "de Vries" (round 16).
 */
function leadsWith(read: string, family: string): boolean {
  const r = foldForMatch(read).split(' ');
  const f = foldForMatch(family).split(' ');
  return f.length >= 2 && r.length > f.length && f.every((w, i) => r[i] === w);
}

/** "smith" is a whole word of "smith jones"; "li" is not a word of "williams". */
function isWholeWordOf(single: string, multi: string): boolean {
  const s = foldForMatch(single);
  return s.length > 0 && !s.includes(' ') && foldForMatch(multi).split(' ').includes(s);
}

/**
 * One reference surname against one Crossref surname: `true` (same surname), `false`
 * (different), or `null` when the two scripts cannot be compared (Han, Arabic ... against
 * Latin). Same script: equal keys (folded; spaces, hyphens and apostrophes removed, so
 * "Van Dyke" = "VanDyke", "O'Brien" = "OBrien"), equal once one side's leading particles
 * are dropped ("van der Berg" / "Berg"), or one is a whole word of the other ("Smith" /
 * "Smith-Jones"), also once initials written on to the reference surname or particles joined
 * to either surname are dropped ("SmithJA" / "Smith", "Jong" / "DeJong"); never a substring
 * ("Li" / "Williams", "Smith" / "Goldsmith"). The German
 * digraph spelling counts as the same name. Latin, Cyrillic and Greek against each other:
 * the loose romanisation ("Иванов" / "Ivanov" / "Ivanova", "Чайковский" / "Tchaikovsky").
 */
/** A surname with its initials written on ("SmithJA", a database export): the surname alone (round 19). */
function withoutGluedInitials(name: string): string[] {
  const out: string[] = [];
  // After any surname ending in a lower-case letter, with capitals inside it too ("McDonaldJA",
  // "Smith-JonesJA", round 22; "XuJ", round 23), unless what remains is a particle ("DeJON"
  // is not "De").
  const after = name.match(/^(\p{Lu}[\p{L}'’-]*\p{Ll})\p{Lu}{1,3}$/u);
  if (after && after[1].replace(/[^\p{L}]/gu, '').length >= 2 && !PARTICLES.has(after[1].toLowerCase())) out.push(after[1]);
  // Before it ("JSmith", round 23), unless the capitals are a particle ("OBrien", "DAngelo").
  const before = name.match(/^(\p{Lu}{1,2})(\p{Lu}\p{Ll}[\p{L}'’-]*)$/u);
  if (before && !PARTICLES.has(before[1].toLowerCase())) out.push(before[2]);
  return out;
}

const PARTICLES = new Set<string>(NAME_PARTICLES);

/** Particles written joined to the surname in some deposits ("DeJong", "VanDerBerg"). Not "Mac",
 *  "Mc", "O" or "D": those belong to the surname ("MacDonald" is not "Donald"). */
const GLUED_PARTICLES = new Set<string>(NAME_PARTICLES.filter((p) => !['mac', 'mc', 'o', 'd'].includes(p)));

/** A surname with its particles joined on ("DeJong", "VanDerBerg"), in the reference or the
 *  Crossref record: the surname after them ("Jong", "Berg"), which 0.2.x matched as a part of
 *  the name (round 19; the reference side, round 21). */
function withoutGluedParticles(name: string): string[] {
  const out: string[] = [];
  let rest = name;
  for (let m = rest.match(/^(\p{Lu}\p{Ll}+)(\p{Lu}[\p{L}'’-]+)$/u); m && GLUED_PARTICLES.has(m[1].toLowerCase()); m = rest.match(/^(\p{Lu}\p{Ll}+)(\p{Lu}[\p{L}'’-]+)$/u)) {
    rest = m[2];
    out.push(rest);
  }
  return out;
}

function surnamesMatch(ref: string, crossref: string): boolean | null {
  if (!scriptsComparable(ref, crossref)) return null;
  if (crossScript(ref, crossref)) return looseSurnameMatch(ref, crossref);
  const bare = [ref, ...withoutGluedInitials(ref)];
  for (const r of [...bare, ...bare.flatMap(withoutGluedParticles)].flatMap(spellings)) {
    // A Crossref family with initials glued on ("SmithJA", a dirty deposit; round 23).
    const plain = [crossref, ...withoutGluedInitials(crossref)];
    for (const c of [...plain, ...plain.flatMap(withoutGluedParticles)].flatMap(spellings)) {
      if (sameSurname(r, c) || isWholeWordOf(r, c) || isWholeWordOf(c, r) || leadsWith(r, c)) return true;
    }
  }
  return false;
}

/**
 * The outcome of one check of a DOI candidate against the reference:
 *  - `matched`: the evidence agrees;
 *  - `mismatched`: the evidence disagrees (the candidate is rejected);
 *  - `not_comparable`: there was nothing to compare (no surname or year read from the
 *    reference, none in the Crossref record, or names or titles in scripts that cannot be
 *    compared). The candidate is not rejected for it, and the result says so.
 */
export type DoiMatchCheck = 'matched' | 'mismatched' | 'not_comparable';

interface MatchValidation {
  isValid: boolean;
  reason?: string;
  authorCheck: DoiMatchCheck;
  yearCheck: DoiMatchCheck;
  titleCheck: DoiMatchCheck;
  /** Cited first initials that conflict with the record; set when they alone rejected the candidate. */
  initialOnly?: InitialConflict[];
  /** Record surnames found whose initials were not compared, by reason. */
  initialsNotRead?: { order: number; noInitials: number; recordGiven: number };
}

/** Words that say nothing about which work a title names. */
const TITLE_STOPWORDS = new Set([
  'about', 'after', 'against', 'also', 'among', 'and', 'around', 'been', 'before', 'being', 'between',
  'both', 'does', 'down', 'during', 'each', 'for', 'from', 'have', 'into', 'more', 'most', 'much',
  'only', 'other', 'over', 'same', 'some', 'such', 'than', 'that', 'their', 'them', 'then', 'there',
  'these', 'they', 'this', 'those', 'through', 'toward', 'towards', 'under', 'upon', 'versus', 'very',
  'what', 'when', 'where', 'which', 'while', 'with', 'within', 'without', 'your',
]);

/**
 * Share of the Crossref title's words that must occur in the reference text. Measured
 * 2026-11-19 on the labelled set (`tests/labelled/`): all 129 right pairs (the recorded
 * Crossref records rendered as references in ten shapes) share 1.0; the confusers with a
 * different title share 0.00-0.25, except one at 0.67 whose title words also occur in the
 * journal name ("Data Science"). 0.6 leaves room for a reference that drops a subtitle.
 * Since round 11 the share is computed on word stems (-ise/-ize, -our/-or, plurals, -ing),
 * on the main title and on the full title (either may pass), and on the words before an
 * ellipsis when the reference cuts the title short. The 0.6 value itself is unchanged.
 */
const TITLE_MATCH_SHARE = 0.6;

/** The script most of a text's letters are written in. */
function majorityScript(text: string): string {
  const counts = new Map<string, number>();
  for (const c of text.match(/\p{L}/gu) ?? []) {
    const s = scriptOf(c);
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  let best = 'none';
  let n = 0;
  for (const [s, k] of counts) if (k > n) { best = s; n = k; }
  return best;
}

/** Every word of a title, folded, in order (markup removed). */
/** The reference opens with the first three words (two at least) of this title: it names no author before it. */
function opensWithTitle(referenceText: string, title: string): boolean {
  const head = titleSequence(title).slice(0, 3);
  const opening = foldForMatch(referenceText).split(' ');
  return head.length >= 2 && head.every((w, i) => opening[i] === w);
}

function titleSequence(title: string): string[] {
  return foldForMatch(title.replace(/<[^>]+>/g, ' ')).split(' ').filter(Boolean);
}

/** The distinctive words of a title: folded, 4+ letters, no stopwords. */
function distinctive(words: readonly string[]): string[] {
  return [...new Set(words.filter((w) => matchLength(w) >= 4 && !TITLE_STOPWORDS.has(w)))];
}

/**
 * One stem per spelling of a title word (round 11): UK and US spellings (behaviour /
 * behavior, organisation / organization, modelling / modeling, judgement / judgment) and
 * the plural or -ing form (network / networks, studies / study) compare equal. Applied to
 * both sides alike; a stem is never compared by prefix, so "inform" and "informal" differ.
 */
function titleStem(word: string): string {
  let s = word
    .replace(/isation/g, 'ization')
    .replace(/is(e|es|ed|ing)$/, 'iz$1')
    .replace(/ys(e|es|ed|ing)$/, 'yz$1')
    .replace(/our/g, 'or')
    .replace(/ement(s?)$/, 'ment$1')
    .replace(/ll(ing|ed)$/, 'l$1');
  if (/ies$/.test(s)) s = `${s.slice(0, -3)}y`;
  else if (/[^s]s$/.test(s)) s = s.slice(0, -1);
  if (s.length > 6 && /ing$/.test(s)) s = s.slice(0, -3);
  return s;
}

/** The title words written before an ellipsis in the reference ("Mechanisms of the initiation of a fast..."). */
function wordsBeforeEllipsis(referenceText: string, sequence: readonly string[]): string[] | null {
  const at = referenceText.search(/\.\.\.|…/);
  if (at < 0) return null;
  const before = foldForMatch(referenceText.slice(0, at)).split(' ');
  const last = before[before.length - 1];
  if (!last) return null;
  for (let k = sequence.length - 1; k > 0; k--) {
    const w = sequence[k];
    if (w === last || (last.length >= 3 && w.startsWith(last))) {
      // The words before it must be the title's words before it, as written.
      const head = sequence.slice(0, k);
      const tail = before.slice(-1 - head.length, -1);
      if (head.length > 0 && head.join(' ') === tail.join(' ')) return sequence.slice(0, k + (w === last ? 1 : 0));
    }
  }
  return null;
}

function crossrefTitle(item: any): string {
  return [item?.title?.[0], item?.subtitle?.[0]].filter((t): t is string => typeof t === 'string').join(' ');
}

interface TitleEvidence {
  check: DoiMatchCheck;
  /** Distinctive words of the title compared (main title when it decided). */
  words: number;
  /** Share of them found in the reference. */
  share: number;
  /**
   * Decided comparing back: the reference's own title has words a one-word record title lacks,
   * so the short-title allowance does not soften it (0.9.0, d-db9033).
   */
  back?: boolean;
  /** The reference's own title could not be read, so the short-title allowance does not apply (d-c5133a). */
  unread?: boolean;
}

/** Share of `words` whose stem occurs among the reference's word stems. */
function shareIn(words: readonly string[], refStems: ReadonlySet<string>): number {
  return words.length === 0 ? 0 : words.filter((w) => refStems.has(titleStem(w))).length / words.length;
}

/** Whether a distinctive word of the record's main title is not in the reference, in no form: "competencies" is "Competences". */
function titleWordMissing(referenceText: string, item: any): boolean {
  const words = foldForMatch(referenceText).split(' ').filter(Boolean);
  const stems = new Set(words.map(titleStem));
  const form = (a: string, b: string): boolean => {
    const n = Math.max(6, Math.max(a.length, b.length) - 4);
    return a.length >= n && b.length >= n && a.slice(0, n) === b.slice(0, n);
  };
  return distinctive(titleSequence(typeof item?.title?.[0] === 'string' ? item.title[0] : '')).some((w) => !stems.has(titleStem(w)) && !words.some((r) => form(r, w)));
}

/** A word ending a sentence of the reference: not an initial ("J.") or a part number ("II."). */
function endsSentence(token: string): boolean {
  if (/^\(?\d{4}[a-z]?\)?[.,:;]?$/u.test(token)) return true;
  if (/[’”"]$/u.test(token) || /^[‘“"]/u.test(token)) return true;
  if (!/[.?!]["'’”)\]]*$/u.test(token)) return false;
  const bare = token.replace(/[^\p{L}\p{N}]/gu, '');
  return !(/^\p{Lu}$/u.test(bare) || /^(?:I{1,3}|IV|VI{0,3}|IX|X)$/u.test(bare));
}

/** `rest`: the reference's sentences after its title sentence (the venue, volume, year ...);
 *  `after`: the words of the title sentence after the title's last word that are not the record's
 *  title words ("Higher spin black holes, JHEP 05 (2011) 022": "jhep 05 022"). */
interface OwnTitle { words: string[]; part: boolean; rest: string; after: string }

/** Letters of the scripts written without spaces between words. */
const UNSPACED_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/**
 * A Chinese, Japanese or Korean reference with its fields separated as words are: full-width
 * punctuation read as its ASCII form ("。" as "."), and a space after a field's punctuation that
 * runs straight into the next field ("探究[J].现代语言学,2026"), so the title sentence ends where
 * the reference ends it (d-084afc). Any other reference is returned unchanged.
 */
function cjkSpaced(referenceText: string): string {
  if (!UNSPACED_SCRIPT.test(referenceText)) return referenceText;
  return referenceText
    .normalize('NFKC')
    .replace(/[。｡]/gu, '.')
    .replace(/([.,;:?!\]])(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}‘“"])/gu, '$1 ');
}

/** A token that is an author's initials ("J.", "SJ,", "M.-L."). */
const INITIALS_TOKEN = /^\p{Lu}(?:[.-]{0,2}\p{Lu}){0,2}[.,;]*$/u;

/** The first word of a proceedings or book named after "in" (written with a capital). */
const VOLUME_WORD = /^(?:Proceedings|Proc\.?|Advances|Handbook|Encyclopa?edia|Transactions|Lecture|Conference|Symposium|International|Annual)$/u;

/**
 * The reference's own title, compared back with the record's (review 11): the sentence of the
 * reference holding most of the record's title words, from after the author initials written
 * before them; without what is in brackets ("[Preprint]", "(SSRN Scholarly Paper ...)") and,
 * when the record has no subtitle, without a subtitle written after them ("Radiation therapy
 * for soft tissue sarcoma: Indications, timing ..."). `words` are its distinctive words (digits
 * and author surnames left out); `part` is a part number ("II.", "Part 2") written right after
 * the record's title words when the record's title has none. Null when the reference has no
 * punctuation or no sentence holds a word of the record's title.
 */
function ownTitle(referenceText: string, item: any, titleStems: ReadonlySet<string>, authors: readonly string[]): OwnTitle | null {
  // Written without punctuation ("fishman j b berg e a 2019 peptide affinity ..."), the title
  // cannot be told from the journal after it: nothing to compare back.
  if (!/[.,;:?!]/u.test(referenceText)) return null;
  const sentences: string[][] = [];
  let cur: string[] = [];
  let depth = 0;
  const tokens = cjkSpaced(referenceText).split(/\s+/u).filter(Boolean);
  for (const [k, token] of tokens.entries()) {
    if (/^[‘“"]/u.test(token) && cur.length) { sentences.push(cur); cur = []; }
    // "..., in Proceedings of the 51st ...", "..., In: The lure of the antique": the volume the work
    // is in, not its title (0.12.0, d-b2deae: the volume's words were counted as the title's).
    if (depth === 0 && cur.length && /,$/u.test(tokens[k - 1]) && (/^in:$/iu.test(token) || (/^in$/iu.test(token) && VOLUME_WORD.test(tokens[k + 1] ?? '')))) { sentences.push(cur); cur = []; }
    const opens = (token.match(/[([]/gu) ?? []).length;
    const closes = (token.match(/[)\]]/gu) ?? []).length;
    if (depth === 0 && opens === 0) cur.push(token);
    else if (depth === 0 && /^[([]/u.test(token) === false) cur.push(token.replace(/[([].*$/u, ''));
    depth = Math.max(0, depth + opens - closes);
    // A closing quote ends a quoted title ('"Faux Reality Detector", 10th International
    // Conference ...', IEEE style): the words after it are the venue, not the title (0.8.0,
    // consult round 1: a real publication-list entry was rejected for its own record).
    // An opening quote alone does not end the sentence it opens.
    // A token holding its own closing quote ('“经”的语法化路径探究[J].', a quoted word inside a
    // Chinese title written without spaces) is not an opening quote alone (d-084afc).
    const opensOnly = /^[‘“"]/u.test(token) && !/[’”"]/u.test(token.slice(1));
    const closesQuote = /^[‘“"]/u.test(cur[0] ?? '') && /[’”"][,.;:]$/u.test(token);
    if ((endsSentence(token) && !opensOnly) || closesQuote) { sentences.push(cur); cur = []; depth = 0; }
  }
  if (cur.length) sentences.push(cur);
  const names = new Set(authors.flatMap((n) => foldForMatch(n).split(' ')));
  const main = typeof item?.title?.[0] === 'string' ? item.title[0] : '';
  const hasSubtitle = typeof item?.subtitle?.[0] === 'string' || /\S\s*(?:[:?]|\s[-–—]\s)\s*\S/u.test(main);
  let best: { words: string[]; part: boolean; hits: number; rest: string; after: string } | null = null;
  for (const [si, tokens] of sentences.entries()) {
    const seq: Array<{ w: string; counts: boolean; hit: boolean; tok: string; initials: boolean }> = [];
    for (const tok of tokens) {
      const ws = titleSequence(tok);
      ws.forEach((w, i) => {
        const counts = matchLength(w) >= 4 && !TITLE_STOPWORDS.has(w) && !/^\d+$/u.test(w) && !names.has(w);
        seq.push({ w, counts, hit: counts && titleStems.has(titleStem(w)), tok: i === ws.length - 1 ? tok : '', initials: INITIALS_TOKEN.test(tok) });
      });
    }
    const hitAt = seq.map((x, i) => (x.hit ? i : -1)).filter((i) => i >= 0);
    if (hitAt.length === 0 || (best && hitAt.length <= best.hits)) continue;
    const first = hitAt[0];
    const last = hitAt[hitAt.length - 1];
    let start = 0;
    for (let i = 0; i < first; i++) if (seq[i].initials) start = i + 1;
    let end = seq.length;
    // Where the record's title is complete: a subtitle repeating one of its words ("Examining race in
    // educational psychology: The need for Critical Race Theory", for the record "Examining Race in
    // Educational Psychology") does not carry the title past its colon (0.12.0, d-b2deae).
    const seen = new Set<string>();
    let complete = last;
    for (const i of hitAt) {
      seen.add(titleStem(seq[i].w));
      if (seen.size === titleStems.size) { complete = i; break; }
    }
    if (!hasSubtitle) {
      for (let i = complete; i < seq.length; i++) if (/[:?]|[-–—]$/u.test(seq[i].tok)) { end = i + 1; break; }
    }
    // A record title ending in a roman numeral ("Rocky III"): "III." does not end a sentence (it
    // may be a part heading), so the title ends at that word with its full stop (review 12).
    const recordLast = titleSequence(crossrefTitle(item)).at(-1) ?? '';
    if (recordLast in ROMAN) {
      for (let i = last; i < end; i++) if (seq[i].w === recordLast && /\.$/u.test(seq[i].tok)) { end = i + 1; break; }
    }
    const words = [...new Set(seq.slice(start, end).filter((x) => x.counts).map((x) => x.w))];
    // The part number written after the record's title words (the next sentence too: "Causal
    // Inference. Part I."), "Part" itself left out when the record's title has it.
    let tail = last;
    while (tail > first && PART_WORD.test(seq[tail].w)) tail -= 1;
    // The next sentence counts only when it opens with "Part": a bare numeral there is the next
    // field ("II Farmaco", a journal), not a part (review 12).
    const next = titleSequence((sentences[si + 1] ?? []).join(' '));
    const after = [...seq.slice(tail + 1).map((x) => x.w), ...(PART_WORD.test(next[0] ?? '') ? next : [])];
    let written = partNumber(after);
    // "Part II: Causal inference ...": a named part among the title words (review 12; "part" is
    // itself a title word when the record's title has it).
    for (let i = start; written === null && i <= last; i++) if (PART_WORD.test(seq[i].w)) written = partNumber(seq.slice(i).map((x) => x.w));
    const recordWords = titleSequence(crossrefTitle(item));
    // A reference that writes no part is not matched to a record of one part (review 12).
    // The record's part written anywhere in the reference's title sentence counts as written: a
    // numeral after a short word ("World War II", "War" being no title word) is not seen above.
    const named = recordNamedPart(recordWords);
    const inSentence = named !== null && seq.slice(start).some((x) => partNumber([x.w]) === named || (x.w in ROMAN && ROMAN[x.w] === named));
    // A part the record names ("..., Part I", a final "II") is the one to match; any numeral of the
    // title counts only when it names none ("Type II diabetes ..., Part I" is part 1, review 13).
    const part = written !== null
      ? (named !== null ? differentParts(written, named) : recordParts(recordWords).every((p) => differentParts(written, p)))
      : named !== null && !inSentence;
    // A record title ending in a single letter ("... chronic hepatitis B"): its "B." reads as an
    // initial, so the sentence runs on into the venue ("B. Cochrane Database of ..."). The words
    // after that letter are the venue (0.9.0, labelled row withdrawn-cochrane).
    const recordSet = new Set(recordWords);
    const letterAt = seq.findIndex((x, i) => i >= last && /^\p{L}\.$/u.test(x.tok) && recordSet.has(x.w) && x.w === recordWords.at(-1));
    const runOn = letterAt >= 0 ? seq.slice(letterAt + 1).map((x) => x.w) : [];
    const afterTitle = seq.slice(last + 1).filter((x) => !recordSet.has(x.w) && !titleStems.has(titleStem(x.w))).map((x) => x.w).join(' ');
    best = { words, part, hits: hitAt.length, rest: [...runOn, ...sentences.slice(si + 1).map((s) => s.join(' '))].join(' '), after: afterTitle };
  }
  return best && { words: best.words, part: best.part, rest: best.rest, after: best.after };
}

/** A preprint server, a preprint, or a manuscript not (yet) in a journal, named in a reference. */
const PREPRINT_MARK = /(?<![\p{L}])(?:pre-?prints?|\p{L}*rxiv|ssrn|osf|research\s*square|authorea|qeios|zenodo|figshare|working\s+papers?|manuscripts?|unpublished|submitted|under\s+review|in\s+review|in\s+preparation|posted)(?![\p{L}])/iu;
/** A locator in a reference (a URL or DOI): it may point at either version, so it decides nothing here. */
const LOCATOR = /https?:|www\.|(?<![\p{L}])doi(?![\p{L}])|\b10\.\d{4,9}\//iu;
/** Words of a venue sentence that name no venue. */
const NOT_VENUE = new Set(['journal', 'vol', 'volume', 'pp', 'no', 'issue', 'and', 'the', 'in', 'of', 'eds', 'ed', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december']);

/** The folded names of where a preprint appeared: its server, group, publisher, and any
 *  journal name its record carries. */
function preprintVenueNames(item: any): string[] {
  const names = [
    ...(Array.isArray(item?.institution) ? item.institution.map((x: any) => x?.name) : []),
    item?.publisher, item?.['group-title'], ...(Array.isArray(item?.['container-title']) ? item['container-title'] : []),
  ].filter((x): x is string => typeof x === 'string');
  return names.map((n) => foldForMatch(n)).filter((n) => n.length >= 3);
}

/** A record venue name written whole in `text` ("Advances in ... Science" does not name "Center for Open Science"). */
function namesVenue(text: string, names: readonly string[]): boolean {
  const t = ` ${foldForMatch(text)} `;
  return names.some((n) => t.includes(` ${n} `));
}

/**
 * A preprint record for a reference to another version of the work (0.9.0, d-08c0ea): a record of
 * Crossref type `posted-content`, subtype `preprint` (or none), for a reference that names a
 * journal or other venue after its title. The owner's default is that a preprint and its
 * published version are different works (labelled class doi/owner:preprint-for-published).
 * Silent (null) when the reference holds a URL or DOI, names a preprint or manuscript, names the
 * record's own server, group or publisher, or names no venue: those cannot tell the versions
 * apart. The reverse (a journal record for a reference to a preprint) is not rejected: Crossref
 * holds no arXiv record, so rejecting would leave every arXiv reference without a DOI; it is
 * flagged instead (citedPreprintFor, owner decision 2026-12-19).
 */
function versionMismatch(referenceText: string, item: any, authors: readonly string[]): string | null {
  if (item?.type !== 'posted-content' || (item?.subtype !== undefined && item?.subtype !== 'preprint')) return null;
  if (LOCATOR.test(referenceText) || PREPRINT_MARK.test(referenceText)) return null;
  const fullStems = new Set(distinctive(titleSequence(crossrefTitle(item))).map(titleStem));
  const own = ownTitle(referenceText, item, fullStems, authors);
  if (!own) return null;
  const venue = foldForMatch(own.rest).split(' ').filter((w) => /^\p{L}{3,}$/u.test(w) && !NOT_VENUE.has(w));
  if (venue.length === 0 || namesVenue(own.rest, preprintVenueNames(item))) return null;
  return `the record is a preprint and the reference cites it in "${own.rest.trim()}"`;
}

/** A preprint server or the word "preprint" in a reference (not OSF, which also holds data and materials). */
const CITED_PREPRINT = /(?<![\p{L}])(?:pre-?prints?|\p{L}+rxiv|ssrn|research\s*square|authorea|qeios)(?![\p{L}])/iu;
/** Words after a title that name no venue when a reference cites a preprint ("Available at ..."). */
const NOT_VENUE_PREPRINT = new Set([...NOT_VENUE, 'available', 'online', 'retrieved', 'from', 'accessed', 'abs', 'org', 'com', 'https', 'http', 'www', 'abstract', 'version', 'print', 'prints', 'eprint', 'eprints', 'page', 'pages',
  // Field labels of BibTeX-style output ("arXiv e-prints, Article arXiv:...", "art.", "eid").
  'article', 'art', 'eid', 'number', 'num', 'identifier']);
/**
 * Folded: an old-style arXiv number ("hep-th/9711200" -> "hep th 9711200", "math.AG/0101001",
 * "cond-mat.stat-mech/0001001") and a two-word server name; neither is a venue (consult
 * 2026-12-20 round 7: the real reading-list entry "..., arXiv:hep-th/9711200" was silent).
 */
const NOT_VENUE_PREPRINT_RUN =
  /\b(?:(?:hep|astro|cond|gr|nucl|quant|math|nlin|physics|cs|q|stat|chao|solv|patt|adap|comp|alg|funct|dg|chem|atom|plasm|bayes|supr|mtrl|ao|acc|cmp)(?: [a-z]{1,6}){0,3} \d{7}(?:v\d+)?|research square)\b/gu;

/**
 * A journal (or other non-preprint) record found for a reference that cites a preprint and no
 * other venue (owner decision 2026-12-19, d-05eb50: keep the DOI, flag it). Returns the preprint
 * server or word the reference names, or null. Silent when the record is itself on a preprint
 * prefix (old SSRN records are typed journal-article), or when the reference also names a venue
 * after its title: physics references cite the journal and add the arXiv number
 * ("Phys. Rev. Lett. 127(4), 040505 (2021). arXiv:2009.04092 [quant-ph]"), citing the
 * published version.
 */
function citedPreprintFor(referenceText: string, item: any, authors: readonly string[]): { server: string } | { skipped: keyof CitedPreprintNotFlagged } | null {
  const mark = referenceText.match(CITED_PREPRINT);
  if (!mark) return null;
  // Each reason a reference that names a preprint is not flagged is returned, to be counted
  // (extractor gate R2; 0.12.0, d-b583a3).
  if (item?.type === 'posted-content') return { skipped: 'recordIsPreprint' };
  if (typeof item?.DOI !== 'string' || doiRegistrant(cleanDoiInput(item.DOI))) return { skipped: 'recordOnPreprintPrefix' };
  const fullStems = new Set(distinctive(titleSequence(crossrefTitle(item))).map(titleStem));
  const own = ownTitle(referenceText, item, fullStems, authors);
  if (!own) return { skipped: 'titleNotRead' };
  // The venue may follow the title in its own sentence ("Higher spin black holes, JHEP 05 (2011)
  // 022 [arXiv:1103.4304]", references 4-5 of 10.1007/JHEP12(2013)027; consult 2026-12-20).
  const rest = `${own.after} ${own.rest}`.replace(/https?:\/\/\S+|\b10\.\d{4,9}\/\S+|\barxiv:\s*\S+/giu, ' ');
  const venue = foldForMatch(rest).replace(NOT_VENUE_PREPRINT_RUN, ' ').split(' ').filter((w) => /^\p{L}{3,}$/u.test(w) && !NOT_VENUE_PREPRINT.has(w) && !CITED_PREPRINT.test(w));
  return venue.length === 0 ? { server: mark[0] } : { skipped: 'venueNamed' };
}

/**
 * Title evidence: do the Crossref title's distinctive words occur in the reference text?
 * Fewer than two such words, or a title in another script than the reference (a Russian
 * reference to a record with an English title), is `not_comparable`.
 *
 * Round 11: the subtitle is never required. The main title (`title[0]`) and the full title
 * (with `subtitle[0]`) are each compared; either passing is a match, and a one-word main
 * title found in the reference is `not_comparable`, never `mismatched`. Words compare by
 * stem (see titleStem). A reference that cuts the title with "..." is compared on the title
 * words written before the cut.
 */
/**
 * The reference's words with the record's journal name taken out where the reference writes it
 * as the journal: title words written only there are not title evidence ("Mathematics: The Tao of
 * Data Science" in Harvard Data Science Review matched another paper in that journal on "data"
 * and "science"; 0.9.0, d-d1aed6). An occurrence next to a word of the record's title is kept, as
 * part of the title ("Social psychology as a science" in Social Psychology, cited without the
 * journal). The last such occurrence is taken out, the journal coming after the title.
 */
function withoutJournalName(referenceText: string, item: any, title: string): string[] {
  const words = foldForMatch(referenceText).split(' ').filter(Boolean);
  const journal = typeof item?.['container-title']?.[0] === 'string' ? foldForMatch(item['container-title'][0]).split(' ').filter(Boolean) : [];
  if (journal.length === 0) return words;
  const titleWords = new Set(foldForMatch(title).split(' ').filter(Boolean));
  for (let i = words.length - journal.length; i >= 0; i--) {
    if (!journal.every((w, k) => words[i + k] === w)) continue;
    const before = words[i - 1];
    const after = words[i + journal.length];
    if ((before !== undefined && titleWords.has(before)) || (after !== undefined && titleWords.has(after))) continue;
    return [...words.slice(0, i), ...words.slice(i + journal.length)];
  }
  return words;
}

/** U+200B ZERO WIDTH SPACE: a word break for the readers, also found inside a word. */
const ZERO_WIDTH_SPACE = /\u200B/gu;

/**
 * Title evidence, and once more with every zero-width space removed when the first comparison
 * did not match and either title holds one: PDF extraction leaves U+200B inside words as well as
 * between them, and the readers can only take it as one of the two (0.9.0, d-fa5add).
 */
function checkTitle(referenceText: string, item: any, authors: readonly string[] = []): TitleEvidence {
  const first = checkTitleOnce(referenceText, item, authors);
  const glue = (t: unknown) => (typeof t === 'string' ? t.replace(ZERO_WIDTH_SPACE, '') : t);
  const titles = [...(Array.isArray(item?.title) ? item.title : []), ...(Array.isArray(item?.subtitle) ? item.subtitle : [])];
  if (first.check === 'matched' || ![referenceText, ...titles].some((t) => typeof t === 'string' && t.includes('\u200B'))) return first;
  const glued = { ...item, title: Array.isArray(item?.title) ? item.title.map(glue) : item?.title, subtitle: Array.isArray(item?.subtitle) ? item.subtitle.map(glue) : item?.subtitle };
  const second = checkTitleOnce(referenceText.replace(ZERO_WIDTH_SPACE, ''), glued, authors);
  return second.check === 'matched' ? second : first;
}

function checkTitleOnce(referenceText: string, item: any, authors: readonly string[] = []): TitleEvidence {
  const full = crossrefTitle(item);
  const main = typeof item?.title?.[0] === 'string' ? item.title[0] : '';
  const fullSeq = titleSequence(full);
  if (majorityScript(full) !== majorityScript(referenceText)) return { check: 'not_comparable', words: 0, share: 0 };
  if (distinctive(fullSeq).length < 2 && distinctive(titleSequence(main)).length < 2) {
    // Too short to compare forward, but the reference's own title can still be compared back:
    // "Data trends now" is not the record "Data" (0.9.0, d-db9033).
    const own = ownTitle(referenceText, item, new Set(distinctive(fullSeq).map(titleStem)), authors);
    const ownStems = new Set(fullSeq.map(titleStem));
    if (own && own.words.length >= 2 && shareIn(own.words, ownStems) < TITLE_MATCH_SHARE) {
      return { check: 'mismatched', words: own.words.length, share: shareIn(own.words, ownStems), back: true };
    }
    return { check: 'not_comparable', words: 0, share: 0 };
  }
  const refStems = new Set(withoutJournalName(referenceText, item, full).map(titleStem));
  const fullStems = new Set(distinctive(fullSeq).map(titleStem));
  const own = ownTitle(referenceText, item, fullStems, authors);
  // Another part of a work ("... Part I." against the record of Part II) is another work, also
  // when the title is too short to compare (review 11).
  if (own?.part) return { check: 'mismatched', words: own.words.length, share: 0 };

  const candidates: string[][] = [];
  for (const seq of [titleSequence(main), fullSeq]) {
    const cut = wordsBeforeEllipsis(referenceText, seq);
    candidates.push(distinctive(cut ?? seq));
  }
  let best: TitleEvidence | null = null;
  for (const words of candidates) {
    if (words.length < 2) continue;
    const share = shareIn(words, refStems);
    if (share >= TITLE_MATCH_SHARE) {
      const back = own ? shareIn(own.words, fullStems) : 1;
      // The reference's own title must be the record's too (review 11): "Instrumental Variables
      // Analysis and Mendelian Randomization for Causal Inference" holds every word of the
      // record "Commentary: Mendelian Randomization for Causal Inference" and is another work.
      if (own && back < TITLE_MATCH_SHARE) return { check: 'mismatched', words: own.words.length, share: back };
      return { check: 'matched', words: words.length, share };
    }
    if (!best || share > best.share) best = { check: 'mismatched', words: words.length, share };
  }
  const mainWords = candidates[0];
  if (mainWords.length === 1 && shareIn(mainWords, refStems) === 1) return { check: 'not_comparable', words: 1, share: 1 };
  // The reference's own title, read, has two or more words the record's lacks: another title,
  // not one word changed ("Neural nets" for "Neural networks" keeps the short-title allowance;
  // "Migrant labour in rural Kenya" for "Migrant wage dynamics" does not; 0.9.0, d-d1aed6).
  if (best && own && own.words.filter((w) => !fullStems.has(titleStem(w))).length >= 2) best.back = true;
  // The reference's own title could not be read (no punctuation to bound it): a word it shares
  // with a short record title may sit anywhere in the reference, so the short-title allowance
  // has nothing to rest on (d-c5133a: 'Mathematics: The Tao of Data Science' passed for
  // 'Okafor H 2019 Mathematics education after the pandemic Harvard Data Science Review 1 2').
  if (best && !own) best.unread = true;
  return best ?? { check: 'not_comparable', words: 0, share: 0 };
}

/** Initials of written names: "J. A." and "JA" give j, a; "Jean-Paul" gives j, p. */
function initialsOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const token of text.split(/[\s.,;:'’"()]+/u).filter(Boolean)) {
    const letters = /^\p{Lu}{2,3}$/u.test(token) ? [...token] : token.split('-').filter(Boolean).map((p) => [...p][0]);
    for (const l of letters) {
      const f = foldForMatch(l);
      if (/^\p{L}$/u.test(f)) out.add(f);
    }
  }
  return out;
}

/** Words of an author section with the text between them: "Smith, J. A." gives Smith ", " J ". " A ".". */
interface SectionWord { word: string; after: string }
function sectionWords(section: string): SectionWord[] {
  return [...section.matchAll(/([\p{L}'’-]+)([^\p{L}'’-]*)/gu)].map((m) => ({ word: m[1], after: m[2] }));
}

/** Two neighbouring words are one author entry: no separator, a period after an initial ("J.
 *  Smith"), or a comma before initials ("Little, M."); "and" / "et al." and a period after a
 *  written-out word ("Alex E. Parkevich. Diabetes") end the entry. */
function sameEntry(words: readonly SectionWord[], i: number): boolean {
  const next = words[i + 1]?.word;
  if (next === undefined || isConnector(next) || isConnector(words[i].word)) return false;
  const sep = words[i].after.trim();
  return sep === '' || (sep === '.' && IS_INITIAL.test(words[i].word)) || (sep === ',' && IS_INITIAL.test(next));
}

/** The other words of one author entry holding a record's family name, or null when the order there is not ambiguous. */
type EntryOthers = { all: string[]; after: string[] } | null;

/**
 * The other words of each author entry that holds a record's family name, where the name order
 * there is ambiguous. A family name whose author entry also holds another written-out capitalised
 * word ("Mark Little", "Little Mark", "Rowe Hope", "Michael J. Young", "Wang Xiaoming", "Hoddy K.
 * Sleep") may be a given name: the entry reads family first or given first, and the text cannot
 * tell which (round 17). One element per occurrence of the family name in the section ("Mark
 * Little and Zoe Mark": two); `null` for an occurrence whose order is not ambiguous ("Smith, J.
 * A.", "Smith JA") or whose entry is longer than four words on a side (the given name may be
 * among the words not looked at, round 18). Empty when the family name is not in the section.
 */
/** Generational suffixes, which are not given names ("Smith Jr", round 19). */
const NAME_SUFFIX = /^(?:jr|sr|jnr|snr)$/i;

function entriesOf(words: readonly SectionWord[], family: string, firstWordRead: boolean, titleAt: number): EntryOthers[] {
  const fam = foldForMatch(family);
  const out: EntryOthers[] = [];
  if (!fam) return out;
  for (let at = 0; at < titleAt; at++) {
    let end = -1;
    for (let j = at; j < Math.min(words.length, at + 4); j++) {
      if (words.slice(at, j + 1).map((w) => foldForMatch(w.word)).join(' ') === fam) { end = j; break; }
    }
    if (end < 0) continue;
    const others: string[] = [];
    let i = end;
    for (; i < words.length - 1 && others.length < 4 && sameEntry(words, i); i++) others.push(words[i + 1].word);
    const cutAfter = i < words.length - 1 && sameEntry(words, i);
    let k = at - 1;
    for (let n = 0; k >= 0 && n < 4 && sameEntry(words, k); k--, n++) others.unshift(words[k].word);
    const cutBefore = k >= 0 && sameEntry(words, k);
    const given = others.filter((w) => !NAME_SUFFIX.test(w));
    const after = others.slice(others.length - (i - end)).filter((w) => !NAME_SUFFIX.test(w));
    const ambiguous = given.some((w) => !IS_INITIAL.test(w) && /^\p{Lu}/u.test(w));
    // The sole author entry, first in a section with no "Surname, I." in it, is read family
    // first, as 0.2.x read it ("Hernandez Ruiz (2014)": a second surname, not a given name;
    // round 19; "et al." / "and others" after it, round 20). An entry with an initial ("Hua H.
    // Li et al.") or a list of entries ("Mark Little and Grace Collins") keeps the check.
    const next = words[i + 1]?.word ?? '';
    // A year after the entry ends it too ("Hernandez Ruiz, 2014, Diabetes", no parentheses;
    // round 24).
    const sole = i === words.length - 1 || /[.:;\d]/.test(words[i].after)
      || (/^et$/i.test(next) && /^al$/i.test(words[i + 2]?.word ?? ''))
      || (/^and$/i.test(next) && /^others$/i.test(words[i + 2]?.word ?? ''));
    const readFirst = firstWordRead && at === 0 && sole && !given.some((w) => IS_INITIAL.test(w));
    out.push(ambiguous && !cutAfter && !cutBefore && !readFirst ? { all: given, after } : null);
  }
  return out;
}

/**
 * Where a record's family name opens an author entry that goes on after it with no initial
 * ("Hernandez" in "Hernandez Ruiz and Lopez Garcia"): the index of its first word, for each.
 */
function entryLeads(words: readonly SectionWord[], family: string, titleAt: number): number[] {
  const fam = foldForMatch(family);
  const out: number[] = [];
  if (!fam) return out;
  for (let at = 0; at < titleAt; at++) {
    if (at > 0 && sameEntry(words, at - 1)) continue;
    for (let j = at; j < Math.min(words.length, at + 4); j++) {
      if (words.slice(at, j + 1).map((w) => foldForMatch(w.word)).join(' ') === fam) {
        // An entry with an initial ("Garcia Lopez, M.") is family first already: the given name
        // is in it and the check applies (round 23).
        let e = j;
        let initial = false;
        for (; e < words.length - 1 && sameEntry(words, e); e++) if (IS_INITIAL.test(words[e + 1].word)) initial = true;
        if (e > j && !initial) out.push(at);
        break;
      }
    }
  }
  return out;
}

/**
 * The index of the first word where the title's opening words (up to three) are written, or the
 * number of words. A family name found from there on is a title word, not an author (round 23);
 * the words themselves stay, so the entry before the title ends where it ends.
 */
function titleStart(words: readonly SectionWord[], title: string): number {
  const head = foldForMatch(title).split(' ').filter(Boolean).slice(0, 3);
  if (head.length === 0) return words.length;
  // The title starts a sentence: after a period, colon, question mark or year, never inside an
  // author entry ("Hope Rowe, Anne Bell (2014). Hope." is not titled at "Hope Rowe"; round 24).
  // A period after an initial starts a title only when the words found are not the end of an
  // author entry: in "Zoe A. Mark, Anna B. Hope (2014). Hope." the "Hope" after "B." is Anna's
  // surname (round 29).
  const endsEntry = (last: number) => last + 1 >= words.length || /[,;&]/.test(words[last].after) || /^(?:and|et)$/i.test(words[last + 1].word);
  for (let k = 1; k + head.length <= words.length; k++) {
    const afterInitial = IS_INITIAL.test(words[k - 1].word) && words[k - 1].after.includes('.');
    const sentence = /[.:?!\d]/.test(words[k - 1].after) && !(afterInitial && endsEntry(k + head.length - 1));
    if ((sentence || (head.length >= 2 && words[k - 1].after.includes(','))) && head.every((h, n) => foldForMatch(words[k + n].word) === h)) return k;
  }
  return words.length;
}

/** Two written-out names that may be one: the same first two letters, or the shorter one's letters in order in the longer, first letter first ("tom" / "thomas"). */
function sameStart(a: string, b: string): boolean {
  if (a.slice(0, 2) === b.slice(0, 2)) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length < 3 || s[0] !== l[0]) return false;
  let k = 0;
  for (const ch of l) if (ch === s[k]) k++;
  return k >= s.length;
}

/**
 * A record's given name that does not fit the words written next to its family name in an
 * entry of ambiguous order: it shares no initial with them, and no word of it is a spelling
 * variant of one of them (two edits or fewer, four letters or more: "Yulia" / "Julia", "George" /
 * "Jorge", round 18; the whole name written as one word, "Hsiao-Ming" / "Xiaoming", round
 * 20). Then the record's author is not that person ("Mark Little" and a record by
 * "Mark, Zoe": "Mark" was a given name). No given name in the record, or one in another script,
 * decides nothing.
 */
function givenConflicts(others: readonly string[], given: string | null, strict: boolean): boolean {
  const cited = initialsOf(others.join(' '));
  if (cited.size === 0 || !given) return false;
  const recorded = initialsOf(given);
  if (recorded.size === 0 || [...recorded].some((l) => !/^[a-z]$/.test(l))) return false;
  if (!strict && [...recorded].some((l) => cited.has(l))) return false;
  // Strict, where only a reading 0.2.x did not make matched the family: a shared initial agrees
  // when one side of it is an initial ("Little" / "L.", "L." / "Larry"); two written-out words
  // agree only when they also share the second letter ("Kate" / "Katherine") or the shorter, of
  // three letters or more, is written in order inside the longer ("Tom" / "Thomas"). "Larry" is
  // not "Little", the cited family of "Mark Little" (round 25); "Louis" is not "Lu" (round 26).
  const citedInitials = initialsOf(others.filter((w) => IS_INITIAL.test(w)).join(' '));
  const recordedInitials = initialsOf(given.split(/[\s.]+/u).filter((w) => IS_INITIAL.test(w) || /^\p{L}$/u.test(w)).join(' '));
  if ([...recorded].some((l) => citedInitials.has(l)) || [...recordedInitials].some((l) => cited.has(l))) return false;
  const full = (text: string) => foldForMatch(text).split(' ').filter((w) => w.length >= 2);
  const citedFull = full(others.filter((w) => !IS_INITIAL.test(w)).join(' '));
  if (full(given).some((g) => citedFull.some((w) => sameStart(g, w)))) return false;
  // Each word, and the name written as one word ("Hsiao-Ming" / "Xiaoming", round 20).
  const long = (text: string) => {
    const parts = foldForMatch(text).split(' ');
    return [...parts, parts.join('')].filter((w) => w.length >= 4);
  };
  const written = long(others.filter((w) => !IS_INITIAL.test(w)).join(' '));
  return !long(given).some((g) => written.some((w) => editDistance(g, w) <= 2));
}

/**
 * The record's author with this family name is vetoed: every entry of the reference holding the
 * family name is of ambiguous order and the record's given name fits none of them (round 18: one
 * occurrence only was looked at, so "Mark Little and Zoe Mark" vetoed Zoe Mark's record).
 */
function givenVetoes(words: readonly SectionWord[], family: string, given: string | null, firstWordRead: boolean, titleAt: number, strict: boolean): boolean {
  const entries = entriesOf(words, family, firstWordRead, titleAt);
  // Strict: a written-out word after the family puts the family in given-name position ("J. Mark
  // Little": the "J." is Little's), so only the words after it may be the given name (round 27).
  const side = (e: { all: string[]; after: string[] }) =>
    strict && e.after.some((w) => !IS_INITIAL.test(w) && /^\p{Lu}/u.test(w)) ? e.after : e.all;
  return entries.length > 0 && entries.every((e) => e !== null && givenConflicts(side(e), given, strict));
}

/** A surname written one letter off or two (a typo, "Jonse" / "Jones"): counted as cited when comparing back. */
function nearSurname(a: string, b: string): boolean {
  const ka = foldForMatch(a).replace(/ /g, '');
  const kb = foldForMatch(b).replace(/ /g, '');
  if (ka.length < 4 || kb.length < 4) return false;
  return editDistance(ka, kb) <= (Math.max(ka.length, kb.length) >= 5 ? 2 : 1);
}

/** One cited author whose first initial is no given initial of the record person(s) of that surname. */
interface InitialConflict { surname: string; citedInitial: string; recordGiven: string }

/**
 * The first letters of a record person's given names ("Karen A." gives K, A; "I.J." and "IJ" give
 * I, J; "Jean-Paul" gives J, P: each part of a hyphenated name is a given name), each with its
 * script; null when there is no given name or a part is in a script the initials cannot be
 * compared in (Han, Arabic ...).
 */
function givenInitials(given: string | null): string[] | null {
  if (!given) return null;
  const parts = given.split(/[\s.,\-‐‑–]+/u).filter((w) => /\p{L}/u.test(w))
    .flatMap((w) => (/^\p{Lu}{2,3}$/u.test(w) ? [...w] : [w]));
  if (parts.length === 0 || parts.some((w) => !['latin', 'cyrillic', 'greek'].includes(scriptOf(w)))) return null;
  return parts;
}

/** A cited initial is the first letter of a given name: the folded letters in one script; across scripts, the loose romanisation. */
function initialAgrees(initial: string, givenWord: string): boolean {
  if (scriptOf(initial) === scriptOf(givenWord)) {
    const i = foldForMatch(initial).slice(0, 1);
    const g = foldForMatch(givenWord);
    if (i === g.slice(0, 1)) return true;
    // A romanised Cyrillic Я, Ю, Ё or Е abbreviated to two letters ("Ia.", "Iu.", "Ya."): Yakov G.
    // Sinai is deposited "Ia.G." and cited "Sinai, Y.G." (10.1016/0021-8928(62)90149-1; consult round 3).
    // A written-out name is not read this way: Ian is no J (round 5).
    return /^[iyj][aeou]$/u.test(g) && /^[iyj]$/u.test(i);
  }
  return looseInitial(initial) === looseInitial(givenWord);
}

/**
 * The record's journal as an acronym ("New England Journal of Medicine" NEJM, "Proceedings of the
 * National Academy of Sciences" PNAS, a title in capitals such as "JAMA" itself): four capitals
 * after a cited surname's comma that spell it are the journal, not initials (d-1f0c75).
 */
const ACRONYM_SKIP = new Set(['of', 'the', 'and', 'for', 'in', 'on', 'de', 'la', 'und', 'et']);
function journalAcronyms(item: any): Set<string> {
  const out = new Set<string>();
  for (const key of ['container-title', 'short-container-title']) {
    for (const name of Array.isArray(item?.[key]) ? item[key] : []) {
      if (typeof name !== 'string') continue;
      const words = name.split(/[^\p{L}]+/u).filter(Boolean);
      out.add(words.filter((w) => !ACRONYM_SKIP.has(w.toLowerCase())).map((w) => w[0]).join('').toUpperCase());
      for (const w of words) if (/^\p{Lu}{2,}$/u.test(w)) out.add(w);
    }
  }
  return out;
}

/**
 * Cited authors whose first initial conflicts with the record (owner decision 2026-12-18,
 * d-84296a: "reject any conflict"). Read only where the author entry gives initials in an
 * unambiguous order:
 * - family first ("Smith, J. A.", "Smith JA", "SMITH JA"): the entry opens with the surname and
 *   its initials follow; an entry that runs on into a written-out word ("Smith J Sleep ...") is
 *   not read;
 * - given first, in a list that opens with an initial ("J. A. Smith, K. Jones", "JA Smith"): the
 *   initials before the surname, with no written-out word among them ("J. Michael Smith" is of
 *   ambiguous order and is left to the given-name veto).
 * The cited first initial conflicts when it is not the first letter of any given name of any
 * record person of that surname ("Sinclair J" agrees with "I.J."; "Nyíri KJC" conflicts with
 * "J. C."); a word of the record person's family other than the cited surname counts as a given
 * name (a misfiled deposit: family "Leslie Dutton", given "P."). A record person with no given
 * name, or one in a script that cannot be compared, decides nothing. Written-out given names ("Smith, John", "John Smith") are not read here.
 */
function initialConflicts(words: readonly SectionWord[], titleAt: number, people: ReadonlyArray<{ family: string; given: string | null }>, unread: { order: number; noInitials: number; recordGiven: number }, journals: ReadonlySet<string> = new Set()): InitialConflict[] {
  const out: InitialConflict[] = [];
  // Each stop after a record surname was found is counted (v0.10.0 review, R2): the initials of
  // that person were not compared, and the outcome says how often and why.
  if (words.length === 0) return out;
  const written = (w: string) => /\p{Ll}/u.test(w);
  // A written-out word after an entry runs it on ("J. Smith Jones", "Smith J Sleep"), unless it
  // is a name suffix or ends the entry: "and", or the "et" of "et al." ("Smith J et al.",
  // "J. Smith and K. Lee" were left unread, so a record by Karen Smith was accepted; d-4bf584).
  const runsOn = (w: string) => written(w) && !NAME_SUFFIX.test(w) && !isConnector(w);
  const givenFirst = IS_INITIAL.test(words[0].word) && (words[0].after.includes('.') || (words.length > 1 && written(words[1].word)));
  const end = Math.min(titleAt, words.length);
  for (let at = 0; at < end; at++) {
    for (let j = Math.min(end, at + 4) - 1; j >= at; j--) {
      const run = words.slice(at, j + 1);
      // A surname word has two letters or more and is not "and" / "et al."; after its first word
      // it is no run of capitals ("Smith JA": JA are the initials), and given first it is written out.
      // A name particle in capitals ("VAN DER BERG JH": DER) is part of the surname, never its
      // last word, and a run of particles alone is no surname.
      const particle = (w: string) => PARTICLES.has(foldForMatch(w));
      // A surname that is a particle alone ("Le", "De") counts when the record's family name is
      // that word (Thanh Thao Le against Hao Van Le; v0.10.0 consult round 6).
      if (particle(run[run.length - 1].word) && !(run.length === 1 && people.some((p) => foldForMatch(p.family) === foldForMatch(run[0].word)))) continue;
      // "al" is "et al." unless it is a record person's family name and no "et" comes before it
      // (Umut Al cited "Al, U."; v0.10.0 consult round 8).
      const etAl = (w: SectionWord, i: number) => /^al$/i.test(w.word) && ((at + i > 0 && /^et$/i.test(words[at + i - 1].word)) || !people.some((p) => foldForMatch(p.family) === 'al'));
      if (run.some((w, i) => [...w.word].length < 2 || isConnector(w.word) || etAl(w, i) || (i > 0 && (IS_INITIAL.test(w.word) || (IS_INITIAL4.test(w.word) && written(run[i - 1].word))) && !particle(w.word)) || (givenFirst && !written(w.word)))) continue;
      if (run.slice(0, -1).some((w) => w.after.trim() !== '')) continue;
      const surname = run.map((w) => w.word).join(' ');
      const matched = people.filter((p) => surnamesMatch(surname, p.family) === true);
      if (matched.length === 0) continue;
      const initials: string[] = [];
      if (givenFirst) {
        let k = at - 1;
        for (; k >= 0 && sameEntry(words, k) && IS_INITIAL.test(words[k].word); k--) initials.unshift(words[k].word);
        // The word before the initials ends the entry before ("Smith, K. Jones": the comma), or there is none.
        if (k >= 0 && sameEntry(words, k) && !/[,;&]/u.test(words[k].after)) { unread.order += 1; break; }
        // The surname is the end of the entry (not "J. Smith Jones").
        if (j < words.length - 1 && words[j].after.trim() === '' && runsOn(words[j + 1].word)) { unread.order += 1; break; }
      } else {
        if (at > 0 && sameEntry(words, at - 1)) { unread.order += 1; break; }
        let k = j;
        // Four capitals after the surname's comma are initials ("Kerr, AAFS"), unless they spell
        // the record's journal ("Bibbins-Domingo, NEJM 2010"; v0.10.0 consult rounds 8-9, d-1f0c75).
        const four = words[k + 1]?.word;
        if (k < words.length - 1 && words[k].after.trim() === ',' && four !== undefined && IS_INITIAL4.test(four) && !IS_INITIAL.test(four) && !journals.has(four.replace(/-/gu, ''))) {
          initials.push(four);
          k += 1;
        }
        for (; k < words.length - 1 && sameEntry(words, k) && IS_INITIAL4.test(words[k + 1].word); k++) initials.push(words[k + 1].word);
        if (k < words.length - 1 && words[k].after.trim() === '' && runsOn(words[k + 1].word)) { unread.order += 1; break; }
      }
      if (initials.length === 0) { unread.noInitials += 1; break; }
      const first = [...initials[0]][0];
      const givens = matched.map((p) => givenInitials(p.given));
      if (givens.some((g) => g === null)) { unread.recordGiven += 1; break; }
      // A word of the record's family beside the cited surname counts too: Crossref files a given
      // name or a second surname there ("Leslie Dutton" / P. cited "Dutton L", "Santos Silva" / A.
      // cited "Santos SA"; v0.10.0 consult round 2).
      const cited = new Set(foldForMatch(surname).split(' '));
      const extra = matched.flatMap((p) => foldForMatch(p.family).split(' ').filter((w) => w && !cited.has(w) && !PARTICLES.has(w)));
      if (!givens.some((g) => g!.some((w) => initialAgrees(first, w))) && !extra.some((w) => initialAgrees(first, w))) {
        out.push({ surname, citedInitial: first, recordGiven: matched.map((p) => p.given).join(' / ') });
      }
      break;
    }
  }
  return out;
}

/**
 * A comma-only author list of single capitalised words with no initial, three pieces or more
 * ("Smith, John, Jones, Kate", "Smith, Jones, Brown, Lee", "Smith, Jones, Brown, & Lee"): the
 * text cannot tell surnames from given names (owner decision 2026-12-18, d-8b663f). Read up to
 * the first bracket, period, colon, semicolon or year. "Smith, J., Jones, K.", Vancouver lists and
 * MLA "Smith, John, and Kate Jones" are not of this shape.
 */
function ambiguousAuthorList(referenceText: string): boolean {
  if (typeof referenceText !== 'string') return false;
  const text = withoutInvisibleInWord(referenceText).replace(LIST_NUMBER, '');
  const stop = text.search(/[(:;]|\.(?:\s|$)|\s\d{4}(?!\d)/u);
  const pieces = (stop >= 0 ? text.slice(0, stop) : text).trim().split(/\s*,\s*/u);
  if (pieces.length < 3) return false;
  const word = String.raw`\p{Lu}[\p{L}'’-]*\p{Ll}[\p{L}'’-]*`;
  return pieces.every((p, i) => new RegExp(i === pieces.length - 1 ? `^(?:(?:&|and)\\s+)?${word}$` : `^${word}$`, 'u').test(p));
}

/**
 * How many cited persons the record's persons confirm, each record person confirming at most one
 * (0.10.0, d-67c771). Exact matches are paired first (a maximum one-to-one pairing); a near match
 * then pairs a cited person left over with a record person that matches no cited person exactly.
 */
function personsConfirmed<P>(cited: readonly string[], people: readonly P[], exact: (r: string, p: P) => boolean, near: (r: string, p: P) => boolean): number {
  const owner: number[] = people.map(() => -1);
  const pair = (edges: (r: string, p: P) => boolean, allowed: (k: number) => boolean, ci: number, seen: Set<number>): boolean => {
    for (let k = 0; k < people.length; k++) {
      if (seen.has(k) || !allowed(k) || !edges(cited[ci], people[k])) continue;
      seen.add(k);
      if (owner[k] < 0 || pair(edges, allowed, owner[k], seen)) { owner[k] = ci; return true; }
    }
    return false;
  };
  const done = new Set<number>();
  cited.forEach((_, ci) => { if (pair(exact, () => true, ci, new Set())) done.add(ci); });
  const nearAllowed = (k: number) => !cited.some((r) => exact(r, people[k]));
  cited.forEach((_, ci) => { if (!done.has(ci) && pair(near, nearAllowed, ci, new Set())) done.add(ci); });
  return done.size;
}

/**
 * The persons a reference lists in an unambiguous list (0.10.0, d-84296a): three or more Vancouver
 * entries ("Smith J, Jones K, Brown L.") or "Surname, I." pairs ("Smith, J., Jones, K., & Brown,
 * L."); empty otherwise (given-first lists, a list read two ways, fewer than three names).
 */
// APA_AUTHOR's repeated ", I." also takes the first letter of the next surname ("Smith, J., J|ones"),
// so it reads every other author of a "Surname, I." list; here an initial is not followed by a
// lower-case letter.
const APA_PAIR = new RegExp(`(?<![\\p{L}'’-])(${SURNAME})(?:\\s*,\\s*\\p{Lu}\\.?(?!\\p{Ll}))+`, 'gu');
function citedList(section: string): string[] {
  const v = vancouverReading(section);
  const names = v.alternative === null && v.surnames.length >= 2 ? v.surnames : [...section.matchAll(APA_PAIR)].map((m) => m[1]);
  const out: string[] = [];
  // Each entry is a person: two persons may share a surname ("Chen L, Chen P, Lin Z", 10.1109/ACCESS.2020.2988510;
  // consult round 4, d-126965).
  for (const n of names) if (!isGroupName(n)) out.push(n);
  return out.length >= 3 ? out : [];
}

/**
 * One-letter surnames ("R" for a name written "Shakthi Kiran R", deposited in Crossref as family
 * "R", given "Shakthi Kiran"), read from a list that opens with one (0.10.0, d-b12723): APA "R, S.
 * K., A, S.", Vancouver "R SK, A S" or "R S.K., A S.", IEEE "S. K. R, S. A". Each entry is its
 * letter and its initials. The other readers read no surname there (a surname has two letters or
 * more), so the author check was not_comparable and a same-title record by anyone was accepted.
 */
interface OneLetterEntry { letter: string; initials: string }
const ONE_LETTER_APA = /^\s*(?:(?:&|and)\s+)?(\p{Lu}),\s*((?:\p{Lu}\.[\s-]*){1,3})(?:,\s*|\s*$)/u;
const ONE_LETTER_VANCOUVER = /^(\p{Lu})\s+(\p{Lu}(?:\.\s?\p{Lu}|\p{Lu}){0,2})\.?$/u;
const ONE_LETTER_VANCOUVER_LAST = /^(\p{Lu})\s+(\p{Lu}(?:\.\s?\p{Lu}|\p{Lu}){0,2})\.\s+\S/u;
const ONE_LETTER_IEEE = /^((?:\p{Lu}\.\s?-?\s?){1,3})(\p{Lu})$/u;
function oneLetterEntries(section: string): OneLetterEntry[] {
  const out: OneLetterEntry[] = [];
  const letters = (text: string) => text.replace(/[^\p{Lu}]/gu, '');
  let rest = section;
  for (let m = rest.match(ONE_LETTER_APA); m; m = rest.match(ONE_LETTER_APA)) {
    out.push({ letter: m[1], initials: letters(m[2]) });
    rest = rest.slice(m[0].length);
    if (!rest) break;
  }
  if (out.length > 0) return out;
  const pieces = section.split(/\s*(?:[,;]|\s&\s|\sand\s)\s*/u).map((p) => p.trim());
  const ieee = ONE_LETTER_IEEE.test(pieces[0] ?? '');
  for (const piece of pieces) {
    if (ieee) {
      const m = piece.match(ONE_LETTER_IEEE);
      if (!m) break;
      out.push({ letter: m[2], initials: letters(m[1]) });
      continue;
    }
    const m = piece.match(ONE_LETTER_VANCOUVER) ?? piece.match(ONE_LETTER_VANCOUVER_LAST);
    if (!m) break;
    out.push({ letter: m[1], initials: letters(m[2]) });
    if (!ONE_LETTER_VANCOUVER.test(piece)) break;
  }
  return out;
}

/** A one-letter entry is a record's person of that one-letter family whose given name starts with the entry's first initial. */
function oneLetterMatches(entries: readonly OneLetterEntry[], record: any): boolean {
  const people = Array.isArray(record?.author) ? record.author : [];
  return entries.some((e) => people.some((a: any) => {
    if (typeof a?.family !== 'string' || foldForMatch(a.family).replace(/ /g, '') !== foldForMatch(e.letter)) return false;
    if (typeof a?.given !== 'string' || scriptOf(a.given) !== 'latin') return true;
    return foldForMatch(a.given).slice(0, 1) === foldForMatch(e.initials).slice(0, 1);
  }));
}

/**
 * Check a DOI candidate against the reference: year within one, at least one surname in
 * common, and the title's words present. A `mismatched` check rejects the candidate (year
 * first, then author, then title, for the reason given); a `not_comparable` one does not.
 */
/** The opening of a grouped reference: an optional list number ("21.", "(12)", "[3]"), then the
 * first sub-entry label "(a)" or "a)" before a capital, a digit ("(a) 1,3-Dipolar Cycloaddition
 * Chemistry") or a name particle ("(a) van Gunsteren, W. F."; ACS, Wiley ChemSusChem, physics). The
 * list number may be bare ("4 (a)") and a lead-in ending in "see" or a colon may precede a label
 * ("For selected reviews, see: (a)", "For selected examples, see (a)", "See, for example: (a)",
 * ". For representative examples, see: b)"; RSC and ACS, 0.9.0 consult rounds 8-9). A lead-in
 * without "see" opens a group only when (b) follows. A label may hold spaces ("( j)" in extracted
 * PDF text) and the first sub-entry may be a web address ("(a) www.mt.com/ReactIR"; round 10). */
// A short bracket may stand in a lead-in: "cyclopenta[b]indoles, see:" (10.1039/C6OB00319B ref. 3).
const LEAD_IN = String.raw`(?:[^()\[\].;\n]|\[[^\]\n]{1,10}\]){0,200}?(?:\b[Ss]ee\b|:)\s*`;
const SUB_ENTRY_A = new RegExp(String.raw`^\s*(?:(?:\[\d{1,3}\]|\(\d{1,3}\)|\d{1,3}[.)]|\d{1,3}(?=\s))\s*)?(${LEAD_IN})?(?:\(\s*a\s*\)|a\))\s+(?=\p{Lu}|\p{N}|www\.|https?:|(?:van|von|de|del|der|den|di|du|da|la|le|ten|ter)\s+\p{Lu})`, 'u');

/** A "see" lead-in with no (a) label after it, before a capital or a digit (see subEntries). */
const SUB_ENTRY_UNLABELLED = new RegExp(String.raw`^\s*(?:(?:\[\d{1,3}\]|\(\d{1,3}\)|\d{1,3}[.)]|\d{1,3}(?=\s))\s*)?((?:[^()\[\].;\n]|\[[^\]\n]{1,10}\]){0,200}?\b[Ss]ee\b:?\s*)(?=\p{Lu}|\p{N})`, 'u');

/**
 * The sub-entries of a grouped reference ("(a) Becke, A. D. ... 5648. (b) Lee, C. ..."), each
 * without its label, in order; null for a reference that is not grouped. Labels must run in
 * order (a, b, c, ...) after a ; , or . so a "(b)" inside a title does not split it (0.9.0,
 * d-31fa15 and consult round 1).
 */
export function subEntries(text: string): string[] | null {
  if (typeof text !== 'string') return null;
  // A group may omit its first label after a "see" lead-in: "For recent reviews, see: <citation>;
  // (b) ..." (10.1039/C5OB00322A ref. 16; d-21251d). Then a (b) must follow.
  const labelled = SUB_ENTRY_A.exec(text);
  const open = labelled ?? SUB_ENTRY_UNLABELLED.exec(text);
  if (!open) return unletteredEntries(text);
  const unlabelled = !labelled;
  const rest = text.slice(open[0].length);
  const out: string[] = [];
  let from = 0;
  // Through (z): a group may hold more than eight works (ten in 10.1039/C5DT01801C ref. 4; consult round 7).
  for (let code = 98; code <= 122; code++) {
    const l = String.fromCharCode(code);
    // A note or a lead-in may stand before a label: ". [PubMed: 21305626] b)" (10.1002/anie.201304239
    // ref. 3), ". See also: (b)" (10.1039/D4DT01433B ref. 2).
    const re = new RegExp(String.raw`[;,.]\s*(?:\[[^\]\n]{1,60}\]\s*)?(?:${LEAD_IN})?(?:\(\s*${l}\s*\)|${l}\))\s+(?=\S)`, 'gu');
    re.lastIndex = from;
    const m = re.exec(rest);
    if (!m) {
      if (out.length === 0 && (unlabelled || (open[1] !== undefined && !/\b[Ss]ee\b/u.test(open[1])))) return null;
      break;
    }
    out.push(rest.slice(from, m.index + 1).replace(/[;,]$/u, '').trim());
    from = m.index + m[0].length;
  }
  out.push(rest.slice(from).trim());
  return out;
}

/**
 * Works under one number with no labels, as physics lists write them: each ends with its year in
 * brackets and a semicolon, and the next opens with initials ("A. deRujula, ..., Nucl. Phys. B35, 365
 * (1971); M. Gorchtein, ...", arXiv:0802.2266 ref. 2; d-209987, consult v0.9.0 round 9). Every work
 * has a bracketed year; works joined by prose ("(2003) and I.B. Khriplovich") are not split.
 */
const UNLETTERED_SPLIT = /(?<=\(\d{4}[a-z]?\));\s+(?=(?:\p{Lu}\.(?:-?\p{Lu}\.)*\s*)+\p{L})/gu;
const LIST_LABEL = /^\s*(?:\[\d{1,3}\]|\(\d{1,3}\)|\d{1,3}[.)]|\d{1,3}(?=\s))\s*/u;
function unletteredEntries(text: string): string[] | null {
  const parts = text.replace(LIST_LABEL, '').split(UNLETTERED_SPLIT).map((p) => p.trim());
  if (parts.length < 2 || !parts.every((p) => /\(\d{4}[a-z]?\)/u.test(p))) return null;
  return parts;
}

/** The first sub-entry of a grouped reference, without its label; any other reference as it is. */
function firstSubEntry(text: string): string {
  return subEntries(text)?.[0] ?? text;
}

/** Words a journal abbreviation drops (ISO 4: "The Journal of Chemical Physics" = "J. Chem. Phys."). */
const JOURNAL_DROPPED: ReadonlySet<string> = new Set(['the', 'of', 'and', 'for', 'in', 'on', 'a', 'an', 'de', 'la', 'le', 'des', 'der', 'die', 'und', 'y', 'e', 'et']);

/**
 * Does a reference WRITTEN WITHOUT A TITLE identify this record by its volume, issue and first
 * page (0.9.0, d-31fa15; consult rounds 1 and 2)? All must hold:
 * - the record's volume and first page (two or more characters, leading zeros allowed: JHEP's
 *   article 82 is written "082") are written together: "77: 3865", "77, 3865", "77(18):3865",
 *   "vol. 77, no. 18, pp. 3865-3868", "77 (1996) 3865" (a year in brackets is not an issue),
 *   "B45, 13244" (a series letter on the volume), or with the issue first, "JHEP 03 (2019) 082",
 *   "JCAP 04, 003 (2019)";
 * - an issue written with them is the record's issue, when it has one: JHEP reuses article
 *   numbers across issues (10.1007/JHEP03(2019)082, 10.1007/JHEP11(2019)082);
 * - the reference has no title of its own: before the volume, fewer than two words of four or more
 *   letters written in lower case that are not stopwords or author names. A sentence-case title
 *   has them ("Magnetic ordering in transition metal oxides"); an author list and a journal name
 *   ("Phys Rev B Condens Matter", "J. Chem. Phys.") do not. The journal need not be written
 *   (Fournier and Boroukhovskaia 2004, ref. 22: "Almeida LM, Perdew JP, Fiolhais C (2002) 66: 075115").
 */
function locatorMatches(referenceText: string, record: any, authorNames: readonly string[]): boolean {
  const at = locatorAt(referenceText, record);
  if (at < 0) return false;
  const names = new Set(authorNames.flatMap((n) => foldForMatch(n).split(' ')));
  const own = withoutInvisibleInWord(referenceText.slice(0, at)).split(/[^\p{L}\p{M}'’-]+/u)
    .filter((w) => /^\p{Ll}/u.test(w) && matchLength(w) >= 4)
    .map((w) => foldForMatch(w))
    .filter((w) => !TITLE_STOPWORDS.has(w) && !JOURNAL_DROPPED.has(w) && !names.has(w) && w !== 'et' && w !== 'al');
  return own.length < 2;
}

/**
 * Whether the record is a data set, a review, a figure, a grant or a report (a working paper: 10.3386/w4509
 * was returned for American Economic Review 84(4), 772-793) with no volume of its own, while the
 * reference cites a journal's volume and page. Such a record repeats the title and authors of the
 * article it is about: the Protein Data Bank entry 10.2210/pdb4ci1/pdb was returned for Nature 512,
 * 49-53, and a Faculty Opinions recommendation, 10.3410/f.735346535.793561284, for a Lancet Neurology
 * article (0.12.0).
 */
function recordAboutAnArticle(referenceText: string, record: any): boolean {
  if (!['dataset', 'peer-review', 'component', 'grant', 'report'].includes(record?.type) || record.volume) return false;
  const read = journalAndLocator(referenceText);
  // A volume and a page right after the name: not "Version 2.0", "(1.0). (2023)" or a date.
  if (!read || !/^[\s.,;:]*(?:(?:19|20)\d{2}[\s.,;:]+)?(?:vol\.?\s*)?[A-Za-z]?\d{1,4}\s*(?:\([^()]{1,25}\)\s*)?[,:;]?\s*(?:no\.?\s*\d+\s*[,:;]?\s*)?(?:pp?\.?\s*)?(?<!\d)[A-Za-z]?\d+(?!\.\d)/u.test(read.after)) return false;
  const journal = read.name;
  // The record's own series and number are no journal and volume: "NBER Working Paper No. 4509, 1993",
  // "U.S. Geological Survey Circular 1376, 84 p." (10.3133/cir1376), "PsycTESTS Dataset. 1983".
  if (/\b(?:paper|(?:working|discussion|occasional)\s+papers|report|memorandum|circular|fact\s+sheet|technical\s+notes?|data\s?(?:sets?|series|bank|base)|PsycTESTS|repository)\b/iu.test(journal)) return false;
  const names = [record.publisher, ...(Array.isArray(record['container-title']) ? record['container-title'] : []), ...(Array.isArray(record.institution) ? record.institution.map((i: any) => i?.name) : [])]
    .filter((x): x is string => typeof x === 'string').flatMap((x) => foldForMatch(x).split(/[^\p{L}]+/u)).filter((w) => matchLength(w) >= 5);
  return !(['report', 'dataset'].includes(record.type) && foldForMatch(journal).split(/[^\p{L}]+/u).some((w) => names.includes(w)));
}

/**
 * Where the reference writes the record's volume and first page (and issue, when both give one)
 * together, or -1. Two numbers, not one cut in two: "(2019)" is no volume 20, page 19.
 */
function locatorAt(referenceText: string, record: any): number {
  const volume = typeof record?.volume === 'string' || typeof record?.volume === 'number' ? String(record.volume).trim() : '';
  const pageField = typeof record?.page === 'string' ? record.page : typeof record?.['article-number'] === 'string' ? record['article-number'] : '';
  const first = pageField.split(/[-–—,]/u)[0].trim();
  if (!/^\d{1,4}$/u.test(volume) || !/^[A-Za-z]?\d{2,8}$/u.test(first)) return -1;
  const recordIssue = typeof record?.issue === 'string' || typeof record?.issue === 'number' ? String(record.issue).trim() : '';
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const page = String.raw`(?:pp?\.?\s*)?0*${esc(first)}(?![\p{L}\p{N}])`;
  const volumeFirst = new RegExp(String.raw`(?<!\p{N})(?<!\p{L}\p{L})${esc(volume)}(?!\p{N})(?:\s*\(\s*([\p{L}\p{N}–-]{1,12})\s*\))?\s*[,:;]?\s*(?:no\.?\s*([\p{N}–-]{1,8})\s*[,:;]?\s*)?${page}`, 'iu');
  let at = -1;
  // Volume, then the record's own issue and a colon: "PLoS. Negl. Trop. Dis. 17, 5:e0011287" (0.12.0, d-b2deae).
  if (/^\d{1,3}$/u.test(recordIssue)) {
    at = referenceText.search(new RegExp(String.raw`(?<!\p{N})(?<!\p{L}\p{L})${esc(volume)}\s*,\s*0*${esc(recordIssue)}\s*:\s*${page}`, 'iu'));
  }
  const m = at < 0 ? volumeFirst.exec(referenceText) : null;
  if (m) {
    const written = m[2] ?? (m[1] && !new RegExp(String.raw`^(?:${YEAR_SRC})$`, 'u').test(m[1]) ? m[1] : undefined);
    if (!(written && recordIssue && foldForMatch(written).replace(/^0+/u, '') !== foldForMatch(recordIssue).replace(/^0+/u, ''))) at = m.index;
  }
  if (at < 0 && recordIssue && /^\d{1,3}$/u.test(recordIssue)) {
    const issueFirst = new RegExp(String.raw`(?<![\p{L}\p{N}])0*${esc(recordIssue)}\s*\(\s*${esc(volume)}\s*\)\s*[,:;]?\s*${page}`, 'iu');
    const k = issueFirst.exec(referenceText);
    if (k) at = k.index;
    // JCAP's issue, article number, then the year-volume: "JCAP 04, 003 (2019)" (round 3).
    const issuePage = new RegExp(String.raw`(?<![\p{L}\p{N}])0*${esc(recordIssue)}\s*,\s*${page}\s*\(\s*${esc(volume)}\s*\)`, 'iu');
    const q = at < 0 ? issuePage.exec(referenceText) : null;
    if (q) at = q.index;
  }
  return at;
}

/**
 * A list number before the first author: "15. ", "[3] ", "(4) ", "4) " (round 30); also with no
 * space ("[1]Smith", "1.Smith"), before a name particle ("[1] van der Berg JH"), and a bare number
 * before an author entry ("1 Smith J,", "1 Smith, J."), which a title opening with a number ("10
 * Simple Rules") is not (0.10.0, d-d9791f: the author list was read empty and any record with the
 * title was accepted).
 */
const LIST_AUTHOR_ENTRY = `(?:${PARTICLE_ANY_CASE}\\s+)*\\p{Lu}[\\p{L}'’-]*\\p{Ll}[\\p{L}'’-]*(?:\\s+\\p{Lu}[\\p{L}'’-]*\\p{Ll}[\\p{L}'’-]*){0,2}(?:\\s*,\\s*\\p{Lu}\\.|\\s+\\p{Lu}{1,3}(?![\\p{L}]))`;
const LIST_NUMBER = new RegExp(`^\\s*(?:(?:\\[\\d{1,3}\\]|\\(\\d{1,3}\\)|\\d{1,3}[.)])\\s*(?=(?:${PARTICLE_ANY_CASE}\\s+)*\\p{Lu})|\\d{1,3}\\s+(?=${LIST_AUTHOR_ENTRY}))`, 'u');

function validateDOIMatch(rawReferenceText: string, crossrefResult: any): MatchValidation {
  // The list number is not part of the reference: "15. Mansournia MA, Nazemipour M" read with
  // it gave the authors "MA" and "AI" (round 30; a real reference list).
  // Invisible format characters inside a word are removed first, as foldForMatch removes them:
  // the readers below split on `\s`, which matches U+FEFF (0.9.0, d-fa5add).
  // A grouped entry "(a) article; (b) Erratum ..." is matched on its first sub-entry: the
  // reference cites the work in (a), and the (b) notice is linked to it (0.9.0, d-31fa15:
  // the label was read as an author, "[jp]", and the erratum's year and pages were in play).
  const referenceText = firstSubEntry(withoutInvisibleInWord(rawReferenceText).replace(LIST_NUMBER, ''));
  // Years as sets (0.8.0, d-83c186): any year the reference may give within one of any of the
  // record's dates (published, online, print, issued). A single picked year was wrong for some
  // real shape whatever the rule (a year in the title, an access date, online-first vs print),
  // and a wrong year rejects the right DOI. The 0.2.x pick is in the set, so nothing 0.2.x
  // accepted is rejected; the author and title checks still decide among same-year candidates.
  const refYears = referenceYears(referenceText);
  const recordYears = crossrefYears(crossrefResult);
  const yearCheck: DoiMatchCheck = refYears.length === 0 || recordYears.length === 0
    ? 'not_comparable'
    : closestYearGap(refYears, recordYears) > 1 ? 'mismatched' : 'matched';

  const read = extractAuthorsFromReference(referenceText);
  // A surname of the uncertain reading with a word that is a word of this record's title may be
  // that title word, so it says nothing about the author: drop it for this record (round 13:
  // the first title word only was tested, so "Hoddy K. The Sleep and ..." or a reordered title
  // still matched a record by an author named Sleep).
  const titleWords = new Set(foldForMatch(crossrefTitle(crossrefResult)).split(' '));
  // A reference that starts with this record's title ("Instrumental Variables Analysis and
  // Mendelian Randomization ... (2024)") names no author before it: a word of that title read
  // as a surname ("Instrumental", the "and" read as joining two authors) is not one (review 11).
  const titleFirst = opensWithTitle(referenceText, crossrefTitle(crossrefResult));
  // A reference opening with a group's name ("Cholesterol Treatment Trialists, Collaboration.") reads
  // no person from the words of that name (consult round 4, 10.1016/S0140-6736(18)31942-1).
  const groupHead = (referenceText.split(/\(\d{4}/)[0] || '').split(/[.,;(]/)[0].trim();
  const groupWords = isGroupName(groupHead) ? new Set(foldForMatch(groupHead).split(' ')) : null;
  const refAuthors = read.names
    .filter((r) => !(read.uncertain.has(r) || titleFirst) || !foldForMatch(r).split(' ').some((w) => titleWords.has(w)))
    .filter((r) => groupWords === null || !foldForMatch(r).split(' ').every((w) => groupWords.has(w)));
  // A family of one letter is an initial filed as the family ("R" with given "Shakthi Kiran",
  // a common deposit of names written "Shakthi Kiran R"): the surname is then in `given`, and
  // there is no given name to compare. A given in capitals ("SHAKTHI KIRAN") is a written-out
  // name too (round 18: only one with a lower-case letter was moved).
  // An `author` that is not a list is no authors, never a throw that ends the whole search (round 3).
  const crossrefPeople: Array<{ family: string; given: string | null }> = (Array.isArray(crossrefResult.author) ? crossrefResult.author : [])
    .map((a: any) => (typeof a?.family === 'string' && foldForMatch(a.family).replace(/ /g, '').length === 1 && typeof a?.given === 'string' && /\p{Ll}|\p{Lu}{4,}/u.test(a.given)
      ? { family: a.given, given: null }
      : { family: a?.family, given: typeof a?.given === 'string' ? a.given : null }))
    .filter((p: { family: unknown }) => typeof p.family === 'string' && p.family.trim().length > 0);
  const crossrefAuthors = crossrefPeople.map((p) => p.family);
  const authorSectionText = (referenceText.split(/\(\d{4}/)[0] || '').trim();
  const words = sectionWords(authorSectionText);
  // A family name written inside the record's title is not an author, and a title word next to
  // it is not a given name ("WangL. 2014. Wang Group Studies", round 23).
  const titleAt = titleStart(words, crossrefTitle(crossrefResult));
  // 0.2.x read the first word only, judged by its own ASCII reading: an accent can hide a comma
  // pair from it ("Núñez, L"), and then it read the first word (round 28).
  // 0.2.x read the raw text, list number included.
  const read02 = readAs02(rawReferenceText);
  const firstWordRead = read02.firstWord;
  // A family name 0.2.x matched too (a read name and the family hold one another): a given name
  // sharing an initial with the entry agrees, so a spelling ("Mohamed" / "Muhammad", "Piotr" /
  // "Peter") keeps the right record. A family matched only by a reading 0.2.x did not make
  // ("Mark" in "Mark Little, G.") is held to the strict compare (round 26).
  // 0.2.x read no surname at all ("Núñez ..."): it compared no authors, so none is held strict.
  const legacyMatched = (family: string) => read02.names.length === 0 || read02.names.some((n) => {
    const a = n.toLowerCase();
    const b = family.toLowerCase();
    return a.includes(b) || b.includes(a);
  });
  let authorCheck: DoiMatchCheck = 'not_comparable';
  // A comma-only list of single words cannot be read one way (owner decision 2026-12-18,
  // d-8b663f): the author check is not judged on it, and the search outcome flags it.
  // A title-first reference whose title is a comma list ("News, Notes, and Queries.") has no
  // author section (v0.10.0 consult round 1, 10.1017/S0025727300064759).
  const ambiguousList = !titleFirst && ambiguousAuthorList(referenceText);
  let conflicts: InitialConflict[] = [];
  const initialsNotRead = { order: 0, noInitials: 0, recordGiven: 0 };
  if (!ambiguousList && refAuthors.length > 0 && crossrefAuthors.length > 0) {
    // Crossref authors none of the reference's surnames can be compared with (Han against
    // Latin ...), and ones that were compared and differ.
    let incomparable = 0;
    let compared = 0;
    authorCheck = 'mismatched';
    // Two or more of the record's authors each open a different author entry: the reference
    // lists them family name first ("Hernandez Ruiz and Lopez Garcia" and a record by Hernandez
    // and Lopez), so their given names are not in it and decide nothing (round 20). A record by
    // one person named like a cited given name ("Mark Little and Grace Collins" and Zoe Mark)
    // opens one entry only.
    const leads = crossrefPeople.map((p) => entryLeads(words, p.family, titleAt));
    // Only where 0.2.x read the first word too, i.e. no "Surname, I." pair: "Mark Little, Grace
    // Collins" against a record by Zoe Mark and Quinn Grace stays vetoed (0.2.x read Little;
    // round 24).
    const familyFirst = firstWordRead && new Set(leads.flat()).size >= 2 && leads.filter((l) => l.length > 0).length >= 2;
    for (const [n, { family: c, given }] of crossrefPeople.entries()) {
      let comparable = false;
      // A family name read where the order is ambiguous matches only when the record's given
      // name agrees with the words written after it (round 17).
      const vetoed = !(familyFirst && leads[n].length > 0) && givenVetoes(words, c, given, firstWordRead, titleAt, !legacyMatched(c));
      for (const r of refAuthors) {
        const m = surnamesMatch(r, c);
        if (m === true && !vetoed) authorCheck = 'matched';
        if (m !== null) comparable = true;
      }
      if (comparable) compared += 1;
      else incomparable += 1;
    }
    // No surname matched: a mismatch when any Crossref author could be compared (round 11: a
    // record listing "Jones" and "李" against a reference by "Smith" was not_comparable and
    // accepted on the title alone; 0.9.0, d-a652d9: also when the other-script authors are
    // the majority); not_comparable only when none could be.
    if (authorCheck !== 'matched' && compared === 0 && incomparable > 0) authorCheck = 'not_comparable';
    // Compare back (0.10.0, d-84296a): a list of three or more cited persons of which at most one
    // is among the record's two or more persons is another work's list, whatever surname they
    // share. A misspelt name (two letters off) and a person deposited given and family swapped
    // count as cited; a name whose script cannot be compared counts too.
    // Each record person confirms at most one cited person, and a near name is used only for a
    // record person no cited name matches exactly (d-67c771: "Sinha" two letters from "Singh"
    // made the record's one Singh count for both, and a wrong DOI was accepted).
    const cited = citedList(authorSectionText);
    if (authorCheck === 'matched' && cited.length > 0 && crossrefPeople.length >= 2) {
      const exact = (r: string, p: { family: string; given: string | null }) => surnamesMatch(r, p.family) !== false || (p.given !== null && surnamesMatch(r, p.given) === true);
      if (personsConfirmed(cited, crossrefPeople, exact, (r, p) => nearSurname(r, p.family)) <= 1) authorCheck = 'mismatched';
    }
    // A cited first initial that is no given initial of the record person of that surname
    // rejects (owner decision 2026-12-18, d-84296a: "reject any conflict"; 0.10.0 and earlier
    // accepted "Smith, J. A." for a record by Karen Smith).
    if (authorCheck === 'matched') {
      conflicts = initialConflicts(words, titleAt, crossrefPeople, initialsNotRead, journalAcronyms(crossrefResult));
      if (conflicts.length > 0) authorCheck = 'mismatched';
    }
  }
  // A group author on both sides: the same group is the same author (0.10.0, d-1a3b00). Crossref
  // deposits a group as author.name ("Open Science Collaboration", "The CMS collaboration").
  const recordGroups = (Array.isArray(crossrefResult.author) ? crossrefResult.author : [])
    .filter((a: any) => typeof a?.name === 'string' && !(typeof a?.family === 'string' && a.family.trim()))
    .map((a: any) => groupKey(a.name));
  // The author section may also open with the record's group name in words the group reader does
  // not know ("DDD study et al.", "UNESCO, World Bank, ..."; v0.10.0 consult round 2).
  const opening = foldForMatch(authorSectionText).replace(/^the /u, '');
  const opensWithGroup = (g: string) => g.replace(/ /gu, '').length >= 3 && (opening === g || opening.startsWith(`${g} `));
  // Never after an initial conflict: the conflict rejects, and the checks must say so (v0.10.0 review, d-f55e34).
  // Never when the reference opens with the record's title: a title that starts with the group's
  // name ("OECD Employment Outlook 2019", "World Bank Annual Report") is no author section
  // (d-03797d, consult v0.10.0 round 3).
  if (!titleFirst && !ambiguousList && conflicts.length === 0 && authorCheck !== 'matched' && recordGroups.length > 0 && (referenceGroups(authorSectionText, read.names).some((g) => recordGroups.includes(g)) || recordGroups.some(opensWithGroup))) authorCheck = 'matched';
  // One-letter surnames (0.10.0, d-b12723): a person of the record with that one-letter family
  // and a given name starting with the cited initial matches; with no other surname read, a
  // record of persons none of whom is one of them is another work.
  const oneLetter = ambiguousList ? [] : oneLetterEntries(authorSectionText);
  if (oneLetter.length > 0 && conflicts.length === 0 && authorCheck !== 'matched') {
    if (oneLetterMatches(oneLetter, crossrefResult)) authorCheck = 'matched';
    else if (authorCheck === 'not_comparable' && refAuthors.length === 0 && crossrefPeople.some((p) => scriptOf(p.family) === 'latin')) authorCheck = 'mismatched';
  }

  // The surnames agree, whatever the initials say: the title rules below that lean on the author
  // check, and whether the initials alone rejected the candidate, are judged on this.
  const surnamesAgree = authorCheck === 'matched' || conflicts.length > 0;
  const title = checkTitle(referenceText, crossrefResult, read.names);
  let titleCheck = title.check;
  // A notice (correction, erratum, retraction) and the work it is about share authors, a title
  // and often a year within one: only a notice matches a reference to a notice, and only a work
  // matches a reference to a work (0.8.0, consult round 1: JAMA 2004 and its 2005 correction,
  // the ApJ 2019 article and its 2025 erratum, each passed for the other's reference).
  const notNotice = noticeMismatch(referenceText, crossrefResult);
  if (notNotice) titleCheck = 'mismatched';
  // With no author to compare, the title alone says which work it is: every word of the record's
  // must be there, unless the record is at the cited volume and page. "Global, regional, and
  // national burden of suicide mortality 1990 to 2016: ..." (10.1136/bmj.l94) passed for the
  // study of neurological disorders. On real references 6 wrong records lacked a word and one of 111
  // right ones did, by its form ("Competences" for "competencies"), so such a form counts (0.12.0).
  if (titleCheck === 'matched' && authorCheck === 'not_comparable' && title.share < 1 && titleWordMissing(referenceText, crossrefResult) && locatorAt(referenceText, crossrefResult) < 0) titleCheck = 'mismatched';
  // A short title (two or three distinctive words) that shares some but too few words, for
  // a candidate whose author AND year matched: the title cannot decide (one changed word is
  // a third or half of it), so it is `not_comparable`, not a rejection (round 11). A short
  // title sharing no word still rejects.
  if (titleCheck === 'mismatched' && !notNotice && !title.back && !title.unread && title.words <= 3 && title.share > 0 && surnamesAgree && yearCheck === 'matched') {
    titleCheck = 'not_comparable';
  }
  // A reference written without a title (physics, chemistry: "Perdew JP, Burke K, Ernzerhof M
  // (1996) Phys Rev Lett 77: 3865"): authors, year, and the record's volume and first page
  // together identify the work, and the title cannot be compared (0.9.0, d-31fa15).
  if (titleCheck === 'mismatched' && !notNotice && surnamesAgree && yearCheck === 'matched' && locatorMatches(referenceText, crossrefResult, [...refAuthors, ...crossrefAuthors])) {
    titleCheck = 'not_comparable';
  }
  const unreadAny = initialsNotRead.order + initialsNotRead.noInitials + initialsNotRead.recordGiven > 0;
  const checks = { authorCheck, yearCheck, titleCheck, ...(unreadAny ? { initialsNotRead } : {}) };

  if (yearCheck === 'mismatched') {
    return { isValid: false, reason: `Year mismatch: reference has ${refYears.join(', ')}, but DOI result has ${recordYears.join(', ')}`, ...checks };
  }
  const otherVersion = versionMismatch(referenceText, crossrefResult, read.names);
  if (conflicts.length > 0) {
    // Flagged when nothing else fails: a likely typo in the reference (owner: "if it's a typo,
    // should be flagged"); the candidate is still rejected.
    const only = !notNotice && titleCheck !== 'mismatched' && !otherVersion;
    const said = conflicts.map((c) => `reference has "${c.surname}, ${c.citedInitial}.", DOI author is ${c.surname}, ${c.recordGiven}`).join('; ');
    return { isValid: false, reason: `Initial mismatch: ${said}`, ...checks, ...(only ? { initialOnly: conflicts } : {}) };
  }
  if (authorCheck === 'mismatched') {
    return {
      isValid: false,
      reason: `Author mismatch: reference authors [${refAuthors.map(foldForMatch).join(', ')}] don't match DOI authors [${crossrefAuthors.map(foldForMatch).join(', ')}]`,
      ...checks,
    };
  }
  if (notNotice) {
    return { isValid: false, reason: `Notice mismatch: ${recordIsNotice(crossrefResult) ? `"${crossrefTitle(crossrefResult)}" is a notice and the reference is not` : 'the reference cites a notice and the record is not one'}`, ...checks };
  }
  if (titleCheck === 'mismatched') {
    return { isValid: false, reason: `Title mismatch: the reference does not contain the words of "${crossrefTitle(crossrefResult)}"`, ...checks };
  }
  if (otherVersion) {
    return { isValid: false, reason: `Version mismatch: ${otherVersion}`, ...checks };
  }
  return { isValid: true, ...checks };
}

/** Why a Crossref candidate was not accepted as a reference's DOI. */
export interface RejectedDoiCandidate {
  doi: string;
  /** The stage that proposed the candidate: the Crossref search (the only stage since 0.5.0). */
  stage: 'search';
  reason: string;
  /** The three checks, when the candidate was checked (absent for "DOI did not validate"). */
  authorCheck?: DoiMatchCheck;
  yearCheck?: DoiMatchCheck;
  titleCheck?: DoiMatchCheck;
}

/**
 * The DOI search with its coverage stated (2026-11-18).
 *
 * `findDOIFromReference` returns `null` for four different things: no candidate matched,
 * the reference is a thesis or similar and was skipped, every candidate was rejected by the
 * author/year check, and Crossref could not be reached. A caller reporting "no DOI found"
 * could not tell them apart, and rejected candidates were only logged: a reject path with
 * no count. This variant says which it was and lists every rejected candidate.
 *
 * `status`:
 *  - `found`: `result` is the accepted match.
 *  - `no_match`: the search answered and nothing passed; see `rejected` and `belowScoreThreshold`.
 *  - `skipped_unpublishable`: not looked up (thesis, unpublished, in preparation, ...).
 *  - `lookup_failed`: the search stage never got an answer. NOT evidence that no DOI exists.
 */
/**
 * Why a reference that names a preprint ("PsyArXiv", "preprint", "SSRN" ...) was not flagged
 * `published_version_of_cited_preprint` for the record accepted, one count per reason:
 * `recordIsPreprint` (the record is itself a preprint: no other version), `recordOnPreprintPrefix`
 * (the record is on a preprint server's DOI prefix, as old SSRN records typed journal-article
 * are), `titleNotRead` (the reference's own title could not be read, so what follows it is not
 * known), `venueNamed` (a journal or other venue is named after the title: the reference cites
 * the published version and adds the preprint, as physics references add the arXiv number).
 */
export interface CitedPreprintNotFlagged { recordIsPreprint: number; recordOnPreprintPrefix: number; titleNotRead: number; venueNamed: number }

export interface DoiSearchOutcome {
  result: CrossrefResult | null;
  status: 'found' | 'no_match' | 'skipped_unpublishable' | 'lookup_failed';
  rejected: RejectedDoiCandidate[];
  /** Search candidates dropped for a relevance score under 50 and not at the cited volume and page, before any author/year check. */
  belowScoreThreshold: number;
  /** Errors from the search, in order (an unreadable candidate is recorded here too). */
  errors: string[];
  /**
   * Candidates (accepted and rejected) whose author, year or title check was
   * `not_comparable`: evidence the search could not use, counted so it is not silent.
   */
  notComparable: { author: number; year: number; title: number };
  /**
   * Candidates' record surnames found in the reference whose initials the initial check did not
   * compare (0.10.0), by reason: `order` (where the initials stand cannot be read, e.g. a name
   * followed by a written-out word), `noInitials` (no initial written beside the surname),
   * `recordGiven` (a record person of that surname has no given name, or one in a script that
   * cannot be compared). Counted so a skipped initial check is not read as a passed one.
   */
  initialsNotRead: { order: number; noInitials: number; recordGiven: number };
  /**
   * The reference names a preprint and the record accepted is not flagged
   * `published_version_of_cited_preprint` (0.12.0, d-b583a3), by reason; present only when one
   * happened. See {@link CitedPreprintNotFlagged}.
   */
  citedPreprintNotFlagged?: CitedPreprintNotFlagged;
  /**
   * A grouped reference ("(a) ...; (b) ...") is looked up on its first sub-entry; the text of each
   * later sub-entry is listed here, not looked up (0.9.0). A later sub-entry may be another work
   * or a notice about the first: look each up on its own to check it.
   */
  otherSubEntries?: string[];
  /**
   * Issues with the reference a consumer may report (owner decisions 2026-12-18). Present only
   * when there is one; a flag never changes `status` or `result`. See {@link DoiSearchFlag}.
   */
  flags?: DoiSearchFlag[];
}

/**
 * An issue the DOI search found in the reference (owner decisions 2026-12-18):
 * - `author_initial_conflict` (d-84296a): a candidate that would have been accepted (year, title,
 *   notice and version checks pass, surnames agree) was rejected only because a cited first
 *   initial is not the first letter of any given name of the record's author of that surname
 *   ("Smith, J. A." against Karen Smith): a likely typo in the initial, or a name the author also goes by. `doi`
 *   is the candidate, `author` names the surname, the reference's initial and the record's given
 *   name. One flag per conflicting author per candidate; the candidate is in `rejected` with a
 *   reason starting "Initial mismatch: ". Dropped when a later candidate is accepted (its authors
 *   agree with the reference); the rejection stays in `rejected`.
 * - `ambiguous_author_list` (d-8b663f): the author section is a comma-only list of three or more
 *   single capitalised words with no initial ("Smith, John, Jones, Kate", "Smith, Jones, Brown,
 *   Lee"), which cannot be read one way; the author check of every candidate is
 *   `not_comparable`, so title and year decide. No `doi`.
 * - `published_version_of_cited_preprint` (d-05eb50, owner decision 2026-12-19): the reference
 *   cites a preprint ("arXiv preprint", "Preprint at arXiv", "PsyArXiv", "SSRN") and names no
 *   other venue, and the DOI found is a journal article, chapter or proceedings paper: the DOI is
 *   kept (the published version) and the author is told the two are different versions. `doi` is
 *   the DOI found.
 * - `other_candidate_fits` (0.12.0, d-0999e2): the DOI found may not be the only one, or the one
 *   meant. `doi` is another candidate: it has the same title, passes the same checks and the cited
 *   volume and page do not decide, or it is at the cited volume and page and failed another check, while the DOI
 *   found is not there. One flag per such candidate.
 */
export interface DoiSearchFlag {
  code: 'author_initial_conflict' | 'ambiguous_author_list' | 'published_version_of_cited_preprint' | 'other_candidate_fits';
  /** A sentence for a report. */
  detail: string;
  /** The candidate DOI the flag is about (author_initial_conflict). */
  doi?: string;
  /** The author whose initial conflicts (author_initial_conflict). */
  author?: { surname: string; citedInitial: string; recordGiven: string };
}

function addFlag(outcome: DoiSearchOutcome, flag: DoiSearchFlag): void {
  (outcome.flags ??= []).push(flag);
}

function countNotComparable(outcome: DoiSearchOutcome, v: MatchValidation): void {
  if (v.authorCheck === 'not_comparable') outcome.notComparable.author += 1;
  if (v.yearCheck === 'not_comparable') outcome.notComparable.year += 1;
  if (v.titleCheck === 'not_comparable') outcome.notComparable.title += 1;
  if (v.initialsNotRead) {
    outcome.initialsNotRead.order += v.initialsNotRead.order;
    outcome.initialsNotRead.noInitials += v.initialsNotRead.noInitials;
    outcome.initialsNotRead.recordGiven += v.initialsNotRead.recordGiven;
  }
}

function checksOf(v: MatchValidation): Pick<MatchValidation, 'authorCheck' | 'yearCheck' | 'titleCheck'> {
  return { authorCheck: v.authorCheck, yearCheck: v.yearCheck, titleCheck: v.titleCheck };
}

/** One Crossref work record as a CrossrefResult. Shared by validateDOI and the search (was two copies). */
function toCrossrefResult(message: any, score: number): CrossrefResult {
  return {
    found: true,
    // Cleaned: a record may hold its DOI padded or as a link (0.6.0).
    doi: cleanDoiInput(String(message.DOI ?? '')),
    // Decoded: Crossref serves some names escaped ("Oral Health &amp; Cosmesis"; 0.12.0).
    title: decodeEntities(message.title?.[0] || message['short-title']?.[0]),
    authors: (Array.isArray(message.author) ? message.author : undefined)?.map((a: any) =>
      a.family ? `${a.family}${a.given ? `, ${a.given}` : ''}` : ''
    ).filter(Boolean) || [],
    publishedDate: workPublicationDate(message),
    journal: decodeEntities(message['container-title']?.[0] || message['short-container-title']?.[0]),
    score,
    rawData: message,
  };
}

/**
 * Find the DOI of a free-text reference with the Crossref search, each candidate checked
 * against the reference (authors, year, title) to prevent false matches.
 * Returns null for every kind of miss; use {@link findDOIFromReferenceDetailed} to tell
 * "no DOI matched" from "could not search".
 */
export async function findDOIFromReference(referenceText: string, creds?: MetadataCredentials): Promise<CrossrefResult | null> {
  return (await findDOIFromReferenceDetailed(referenceText, creds)).result;
}

export async function findDOIFromReferenceDetailed(
  referenceText: string,
  creds?: MetadataCredentials
): Promise<DoiSearchOutcome> {
  const outcome: DoiSearchOutcome = {
    result: null,
    status: 'no_match',
    rejected: [],
    belowScoreThreshold: 0,
    errors: [],
    notComparable: { author: 0, year: 0, title: 0 },
    initialsNotRead: { order: 0, noInitials: 0, recordGiven: 0 },
  };

  // Skip DOI lookup for works that typically don't have DOIs
  if (isUnpublishableWork(referenceText)) {
    log.debug(`Skipping DOI lookup for unpublishable work: ${referenceText.substring(0, 80)}...`);
    outcome.status = 'skipped_unpublishable';
    return outcome;
  }

  // Crossref's Simple Text Query was asked first until 0.5.0. Its endpoint answers every POST
  // with a 302 to an HTML form (measured 2026-12-09), so it never yielded a DOI: the stage is
  // removed, not kept as a request that cannot succeed.
  const parts = subEntries(referenceText);
  if (parts && parts.length > 1) outcome.otherSubEntries = parts.slice(1);
  const first = parts ? parts[0] : referenceText;
  await findDOIFromSearchAPI(first, creds, outcome);
  // Flagged after the search: when the record found opens the reference with its title, the comma
  // list is that title, not an author list.
  if (ambiguousAuthorList(first) && !(outcome.result?.title && opensWithTitle(first, outcome.result.title))) {
    addFlag(outcome, { code: 'ambiguous_author_list', detail: 'The reference opens with a comma-only list of single words and no initials: if it is the author list, surnames cannot be told from given names, so the authors were not compared.' });
  }
  return outcome;
}

/**
 * Find DOI using Crossref search API with improved validation. Writes into `outcome`.
 */
async function findDOIFromSearchAPI(
  referenceText: string,
  creds: MetadataCredentials | undefined,
  outcome: DoiSearchOutcome
): Promise<void> {
  try {
    const response = await crossrefGet(CROSSREF_API, {
      params: {
        'query.bibliographic': referenceText,
        rows: 5, // Get top 5 results to find a valid match
        sort: 'relevance',
      },
      timeout: 15000,
    }, creds);

    if (response.status !== 200) {
      outcome.status = 'lookup_failed';
      outcome.errors.push(`search: HTTP ${response.status}`);
      return;
    }

    const items = response.data?.message?.items;
    if (!Array.isArray(items)) {
      // A 200 without a result list is no search answer: lookup_failed, not no_match
      // (v0.3.0 review 12).
      outcome.status = 'lookup_failed';
      outcome.errors.push('search: 200 without a result list');
      return;
    }

    // Try each result until we find a valid match. A candidate that is not a record with a
    // DOI (`10.<digits>/<suffix>`; deliberately looser than DOI_SHAPE, which also checks the
    // prefix length) cannot be a match and is counted (review round 2: before, one with no
    // DOI could be accepted, and `found` came back with no DOI).
    // Every candidate is checked before one is taken (0.12.0, d-0999e2): a preprint and its article, a
    // retraction notice repeating the article's title, or the two parts of one paper all pass the
    // author, year and title checks, and the first in Crossref's order was returned.
    // The volume and page of the work itself, not of an erratum noted after it.
    const ownText = withoutLinkedNotes(referenceText);
    const atPlace = (item: any): boolean => locatorAt(ownText, item) >= 0;
    let unreadable = 0;
    const passed: Array<{ item: any; validation: MatchValidation; unreadableBefore: number }> = [];
    const atCitedPlace: string[] = [];
    for (const item of items) {
      // Under the score threshold a candidate could never be accepted, readable or not: it is
      // below threshold, not unreadable (round 4: a nameless score-49 row made the search fail).
      // Only a numeric score is under it; a row with no score is unreadable (round 5).
      // One at the cited volume and page that passes every check is taken all the same: the score
      // ranks title words, and a letter or an editorial repeating the title outranks the article
      // (10.1056/nejmoa1406011, score 45, under 10.1056/nejmc1504302, 57). On 473 real searches 6
      // such candidates, all the work cited; away from the cited place 1 of 19 was (0.12.0).
      if (typeof item?.score === 'number' && !(item.score >= 50) && !(item.score > 0 && typeof item.DOI === 'string' && DOI_SHAPE.test(cleanDoiInput(item.DOI)) && atPlace(item))) {
        outcome.belowScoreThreshold += 1;
        continue;
      }
      // An `author` present but not a list makes the candidate unreadable too (review round 3).
      if (!item || typeof item !== 'object' || typeof item.score !== 'number' || (item.author != null && !Array.isArray(item.author)) || typeof item.DOI !== 'string' || !DOI_SHAPE.test(cleanDoiInput(item.DOI))) {
        unreadable += 1;
        continue;
      }

      if (recordAboutAnArticle(referenceText, item)) {
        outcome.rejected.push({ doi: cleanDoiInput(item.DOI), stage: 'search', reason: `Record type: a ${String(item.type)} record, and the reference cites a journal's volume and page` });
        continue;
      }

      // Validate the match against the reference
      const matchValidation = validateDOIMatch(referenceText, item);
      countNotComparable(outcome, matchValidation);
      if (!matchValidation.isValid) {
        log.debug(`DOI ${item.DOI} rejected (score: ${item.score}): ${matchValidation.reason}`);
        outcome.rejected.push({ doi: cleanDoiInput(item.DOI), stage: 'search', reason: matchValidation.reason ?? 'mismatch', ...checksOf(matchValidation) });
        if (atPlace(item)) atCitedPlace.push(cleanDoiInput(item.DOI));
        for (const c of matchValidation.initialOnly ?? []) {
          addFlag(outcome, {
            code: 'author_initial_conflict',
            detail: `The reference gives ${c.surname} the initial ${c.citedInitial}, but ${cleanDoiInput(item.DOI)} lists ${c.surname}, ${c.recordGiven}; no other check failed, so the initial may be a typo or a name the author also goes by.`,
            doi: cleanDoiInput(item.DOI),
            author: { ...c },
          });
        }
        continue;
      }

      passed.push({ item, validation: matchValidation, unreadableBefore: unreadable });
    }

    if (passed.length > 0) {
      // The one at the volume and page the reference cites; else the first, in Crossref's order.
      const placed = passed.filter((p) => atPlace(p.item));
      const chosen = placed[0] ?? passed[0];
      const { item, validation: matchValidation } = chosen;
      // An unreadable candidate ranked above the one taken is still recorded (round 3).
      const unreadable = chosen.unreadableBefore;
      if (unreadable > 0) outcome.errors.push(`search: ${unreadable} unreadable candidate(s) (no readable DOI or score)`);
      log.debug(`DOI ${item.DOI} accepted (score: ${item.score})`);
      outcome.result = { ...toCrossrefResult(item, item.score), ...checksOf(matchValidation) };
      outcome.status = 'found';
      // A rejected candidate's initial conflict no longer describes the result: the accepted
      // record's authors agree with the reference (d-125539, consult v0.10.0 round 2). The
      // rejection and its reason stay in `rejected`.
      if (outcome.flags) {
        outcome.flags = outcome.flags.filter((f) => f.code !== 'author_initial_conflict');
        if (outcome.flags.length === 0) delete outcome.flags;
      }
      const read = citedPreprintFor(referenceText, item, extractAuthorsFromReference(referenceText).names);
      if (read && 'skipped' in read) {
        const n = (outcome.citedPreprintNotFlagged ??= { recordIsPreprint: 0, recordOnPreprintPrefix: 0, titleNotRead: 0, venueNamed: 0 });
        n[read.skipped] += 1;
      }
      const cited = read && 'server' in read ? read.server : null;
      if (cited) {
        addFlag(outcome, {
          code: 'published_version_of_cited_preprint',
          detail: `The reference cites a preprint ("${cited}"); ${cleanDoiInput(item.DOI)} is the ${String(item.type ?? 'published').replace(/-/g, ' ')} version: a different version of the work.`,
          doi: cleanDoiInput(item.DOI),
        });
      }
      // What the choice leaves open: others that fit as well, or, when the record taken is not at the
      // cited volume and page, a rejected one that is.
      // A record with another title is not as good a fit: the book a cited chapter is in, or another
      // chapter of it, passes too (8 of 9 such flags in 125 real searches, none of them the work cited).
      const titleKey = (r: any) => foldForMatch(crossrefTitle(r)).replace(/[^\p{L}\p{N}]+/gu, '');
      const others = (placed.length > 0 ? placed : passed).filter((p) => p !== chosen && titleKey(p.item) === titleKey(item))
        .map((p) => cleanDoiInput(p.item.DOI)).filter((d) => doiIdentityKey(d) !== doiIdentityKey(item.DOI));
      for (const d of others) {
        addFlag(outcome, { code: 'other_candidate_fits', detail: `${d} has the same title and passes the same author, year and title checks as ${cleanDoiInput(item.DOI)}, and the reference's volume and page do not decide between them.`, doi: d });
      }
      if (placed.length === 0) {
        for (const d of atCitedPlace) {
          addFlag(outcome, { code: 'other_candidate_fits', detail: `${d} is at the volume and page the reference cites, but failed another check; ${cleanDoiInput(item.DOI)} passed the checks and is not at that volume and page.`, doi: d });
        }
      }
      return;
    }

    if (unreadable > 0) {
      // An unreadable candidate could have been the match: no answer, not "no match" (review
      // round 3; round 2 said so only when nothing at all was readable).
      outcome.errors.push(`search: ${unreadable} unreadable candidate(s) (no readable DOI or score)`);
      outcome.status = 'lookup_failed';
      return;
    }
    // No valid match found among the results
    log.debug(`No valid DOI match found for: ${referenceText.substring(0, 80)}...`);
    outcome.status = 'no_match';
  } catch (error: any) {
    log.error('Crossref search API error:', error?.message);
    outcome.status = 'lookup_failed';
    outcome.errors.push(`search: ${error?.message ?? String(error)}`);
  }
}

/**
 * Batch validate multiple DOIs
 */
export async function validateMultipleDOIs(dois: string[], creds?: MetadataCredentials): Promise<Map<string, {
  valid: boolean;
  data?: CrossrefResult;
  error?: string;
  unavailable?: Unavailable;
}>> {
  const results = new Map<string, {
    valid: boolean;
    data?: CrossrefResult;
    error?: string;
    unavailable?: Unavailable;
  }>();

  // Process in batches to avoid rate limiting
  const batchSize = 5;
  for (let i = 0; i < dois.length; i += batchSize) {
    const batch = dois.slice(i, i + batchSize);

    const batchResults = await Promise.all(
      batch.map(async (doi) => {
        const result = await validateDOI(doi, creds);
        return { doi, result };
      })
    );

    batchResults.forEach(({ doi, result }) => {
      results.set(doi, result);
    });

    // Rate limiting: wait 1 second between batches
    if (i + batchSize < dois.length) {
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }

  return results;
}
