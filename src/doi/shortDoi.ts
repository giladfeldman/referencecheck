/**
 * Short-DOI expansion.
 *
 * `10/gt3vmw` is a shortDOI — a redirect alias issued by shortdoi.org that
 * stands for exactly one canonical DOI. It is NOT a different identifier, and
 * it is not malformed: `https://doi.org/10/gt3vmw` answers 301 and points at
 * `https://doi.org/10.1111/ECIN.13244`, a real Economic Inquiry article.
 *
 * Callers that hand a shortDOI straight to a bibliographic API get a 404 (the
 * register is keyed by canonical DOI) or, worse, a spurious fuzzy match. The
 * existing defence for that is `isShortFormDoi` in `doiShape.ts`, which lets a
 * caller refuse the lookup. This module is the other half: resolve the alias
 * first, then look the real DOI up.
 *
 * MEASURED 2026-09-12 against the live resolver — the four branches and the
 * signature that separates them:
 *
 *   10/gt3vmw               301  location: https://doi.org/10.1111/ECIN.13244
 *   10/b77m95               301  location: https://doi.org/10.1037/H0054651
 *   10                      400  (no location — genuinely malformed)
 *   10/zzzzzzzzzz           404  (well-formed, not registered)
 *   10.1111/1467-9280.00441 302  location: https://journals.sagepub.com/...
 *
 * The discriminator is therefore NOT "there was a redirect". A canonical DOI
 * also redirects — straight to the publisher. Expansion is only accepted when
 * the resolver hands back another **doi.org** URL whose path is a canonical
 * DOI. That is what makes this an alias lookup rather than a link follow, and
 * it is why exactly one hop is taken: following further would walk into
 * publisher redirect chains that carry no DOI at all.
 *
 * Recorded responses for all six cases: `tests/fixtures/doiorg/`.
 */

import axios from 'axios';
import { formatError } from '../util/formatError.js';
import type { MetadataCredentials } from '../http/credentials.js';
import { DEFAULT_POLITE_EMAIL } from '../http/credentials.js';
import { doiSkippedNote, isShortFormDoi, referenceDoi, referenceDoiCandidates, type SkippedDoiField } from './doiShape.js';
import { cleanDoiInput, DOI_SHAPE, doiIdentityKey, PAGE_ENDING, parseDoi } from '../util/normalize.js';
import { classifyRequestError, type Unavailable } from '../util/unavailable.js';

/** The resolver, and the only host an expansion is accepted from. */
const DOI_RESOLVER = 'https://doi.org/';
const RESOLVER_HOSTS = new Set(['doi.org', 'dx.doi.org']);

/** A full DOI (`DOI_SHAPE`); `isMalformedDoi` also accepts the short form `10/abc`. */
const CANONICAL_DOI = DOI_SHAPE;

/**
 * Why an expansion did or did not happen. Every value is a distinct,
 * observable outcome; there is no catch-all "failed". A caller that maps
 * several of these onto one user-facing verdict should do so explicitly —
 * a silent `else` here would hide the difference between "this alias is not
 * registered" and "we could not reach the resolver", which are opposite
 * facts about the reference.
 */
export type ShortDoiExpansionReason =
  /** Resolved: `doi` holds the canonical DOI. */
  | 'expanded'
  /** Input is not the shortDOI form. No request was made. */
  | 'not-short-form'
  /** Resolver answered 404 — well-formed alias, not registered. */
  | 'not-registered'
  /** Resolver answered 400 — the resolver itself rejects the string. */
  | 'malformed'
  /** Resolver answered without a usable redirect (2xx, or 3xx with no Location). */
  | 'no-redirect'
  /** Redirect left doi.org — a link, not an alias expansion. */
  | 'off-resolver'
  /** Redirect stayed on doi.org but its path is not a canonical DOI. */
  | 'unexpanded-target'
  /** No answer: resolver unreachable, timed out, still failing after retries, or a 404 the handle API did not confirm (`unavailable` says which). */
  | 'network-error';

export interface ShortDoiExpansion {
  /** True only for `reason === 'expanded'`; `doi` is then always populated. */
  expanded: boolean;
  /** The canonical DOI. Present if and only if `expanded` is true. */
  doi?: string;
  reason: ShortDoiExpansionReason;
  /** HTTP status from the resolver, when one was received. */
  status?: number;
  /** Human-readable cause, present for `network-error`. */
  error?: string;
  /** Why doi.org gave no answer, when it gave none (`network-error`, or a 2xx `no-redirect`): carried to every caller (d-e26f15). */
  unavailable?: Unavailable;
}

export interface ExpandShortDoiOptions {
  creds?: MetadataCredentials;
  /** Per-attempt timeout in ms. Default 8000. */
  timeoutMs?: number;
  /** Bypass the in-memory cache for this call. */
  noCache?: boolean;
}

/**
 * In-memory expansion cache. A shortDOI maps to one canonical DOI forever —
 * that is what the alias IS — so a long TTL is safe, and the worker calls
 * this on a per-reference hot path where the same alias recurs across a
 * document and across re-processes of it.
 *
 * `network-error` is kept for one minute only (0.6.0): long enough that the checks of one
 * reference share it (before, each of them retried with its own back-off), short enough that an
 * unreachable resolver is not remembered for the rest of a long run.
 */
const expansionCache = new Map<string, { result: ShortDoiExpansion; timestamp: number }>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24h
/** How long "doi.org gave no answer" is kept (0.6.0). */
const NO_ANSWER_TTL_MS = 60 * 1000;
/** Lookups in progress, shared by concurrent callers (0.6.0: before, each made its own requests). */
const expansionInFlight = new Map<string, Promise<ShortDoiExpansion>>();
/** Bumped by clearShortDoiCache(); a request started before a clear does not write its answer. */
let cacheGeneration = 0;

/** Clear the expansion cache. Exposed for tests and for long-lived hosts. */
export function clearShortDoiCache(): void {
  cacheGeneration++;
  expansionCache.clear();
  expansionInFlight.clear();
  registeredCache.clear();
}

/**
 * Percent-encode a DOI for a resolver URL while KEEPING the `/` separator.
 *
 * doi.org itself accepts `%2F` in the path (measured 2026-12-09: `10%2Fgt3vmw`
 * answers 301 to the full DOI, `10.5281%2Fzenodo.3242074` answers 302), so this
 * is not needed there; the literal slash is kept because it is the form the
 * Handle System documents and other resolvers and proxies may require. (An
 * earlier comment here said doi.org rejects `%2F`; that was never measured.)
 */
function encodeDoiPath(doi: string): string {
  return doi.split('/').map(encodeURIComponent).join('/');
}

/**
 * The doi.org link for a DOI already read (`cleanDoiInput`'s output; it is not read again, so a
 * `%3F` in it is not decoded twice): `https://doi.org/` + the DOI, each `/`-separated part
 * percent-encoded. Every link this library reports is built here (0.6.0 review round 2: a
 * published-version suggestion and a retraction notice link wrote the DOI raw, so a DOI holding
 * `#` - `10.15475/dhz/kfn/1918/12/28#page-1` - linked to the DOI before the `#`).
 */
export function doiResolverLink(doi: string): string {
  return `https://doi.org/${encodeDoiPath(doi)}`;
}

function politeUserAgent(creds?: MetadataCredentials): string {
  return `referencecheck (mailto:${creds?.crossrefEmail || DEFAULT_POLITE_EMAIL})`;
}

/**
 * Read the canonical DOI out of a resolver redirect, or explain why there
 * isn't one. Pure — every network concern is in the caller.
 */
export function readExpansionTarget(
  location: string | undefined | null
): { doi: string } | { reason: Extract<ShortDoiExpansionReason, 'no-redirect' | 'off-resolver' | 'unexpanded-target'> } {
  if (!location || typeof location !== 'string' || !location.trim()) {
    return { reason: 'no-redirect' };
  }

  // A lone surrogate would be replaced by U+FFFD in the URL parser, giving another DOI (0.6.0
  // review round 4).
  if (/\p{Cs}/u.test(location)) return { reason: 'unexpanded-target' };

  let url: URL;
  try {
    url = new URL(location, DOI_RESOLVER);
  } catch {
    return { reason: 'off-resolver' };
  }

  if (!RESOLVER_HOSTS.has(url.hostname.toLowerCase())) {
    return { reason: 'off-resolver' };
  }

  let candidate: string;
  try {
    // The whole target: a DOI may hold a '#' or '?' that the Location carries raw (0.6.0:
    // before, only the path was read, so 10.15475/dhz/kfn/1918/12/28#page-1 lost its '#page-1').
    candidate = decodeURIComponent(`${url.pathname}${url.search}${url.hash}`.replace(/^\/+/, ''));
  } catch {
    return { reason: 'unexpanded-target' };
  }
  candidate = candidate.trim();

  // A shortDOI pointing at another shortDOI is not an expansion. Only one hop
  // is taken, deliberately — see the module note.
  if (isShortFormDoi(candidate)) return { reason: 'unexpanded-target' };
  if (!CANONICAL_DOI.test(candidate)) return { reason: 'unexpanded-target' };

  return { doi: candidate };
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Expand a shortDOI (`10/<token>`) to its canonical DOI.
 *
 * Anything that is not the shortDOI form — a canonical DOI, a bare `10`, a
 * typo, a non-string — returns `not-short-form` WITHOUT a network call. That
 * is the negative control the caller relies on: this function can only ever
 * change the verdict for inputs `isShortFormDoi` already identifies.
 */
export async function expandShortDoi(
  doi: string,
  options: ExpandShortDoiOptions = {}
): Promise<ShortDoiExpansion> {
  if (typeof doi !== 'string' || !isShortFormDoi(doi)) {
    return { expanded: false, reason: 'not-short-form' };
  }

  const alias = cleanDoiInput(doi);
  // A shortDOI's token is ASCII, so ASCII case-folding is its identity.
  const cacheKey = alias.toLowerCase();

  if (!options.noCache) {
    const hit = expansionCache.get(cacheKey);
    const ttl = hit?.result.reason === 'network-error' ? NO_ANSWER_TTL_MS : CACHE_TTL_MS;
    if (hit && Date.now() - hit.timestamp < ttl) return hit.result;
    const pending = expansionInFlight.get(cacheKey);
    if (pending) return pending;
  }

  const generation = cacheGeneration;
  const run = resolveAlias(alias, options).then((result) => {
    // A transient failure is kept for a minute only — see the cache note above. It never
    // replaces a fresh definite answer (0.6.0 review round 2: a failed noCache refresh did), and
    // a request started before clearShortDoiCache() writes nothing (it could overwrite a newer answer).
    const prior = expansionCache.get(cacheKey);
    const priorFresh = prior && prior.result.reason !== 'network-error' && Date.now() - prior.timestamp < CACHE_TTL_MS;
    if (generation === cacheGeneration && !(result.reason === 'network-error' && priorFresh)) {
      expansionCache.set(cacheKey, { result, timestamp: Date.now() });
    }
    return result;
  }).finally(() => {
    // Only this request's own entry: one started before clearShortDoiCache(), or a noCache one,
    // removed a newer request's entry and a third caller asked again (0.6.0 review round 3).
    if (expansionInFlight.get(cacheKey) === run) expansionInFlight.delete(cacheKey);
  });
  if (!options.noCache) expansionInFlight.set(cacheKey, run);
  return run;
}

async function resolveAlias(
  alias: string,
  options: ExpandShortDoiOptions
): Promise<ShortDoiExpansion> {
  const maxAttempts = 3;
  const timeout = options.timeoutMs ?? 8000;
  let lastError: any;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let status: number;
    let location: string | undefined;
    try {
      const response = await axios.head(`${DOI_RESOLVER}${encodeDoiPath(alias)}`, {
        timeout,
        maxRedirects: 0, // one hop, read manually
        validateStatus: () => true,
        headers: { 'User-Agent': politeUserAgent(options.creds) },
      });
      status = response.status;
      location = response.headers?.location as string | undefined;
    } catch (err: any) {
      lastError = err;
      if (attempt < maxAttempts - 1) {
        await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
        continue;
      }
      // A code fault is `internal_error`, never the network (d-e26f15).
      return {
        expanded: false,
        reason: 'network-error',
        error: formatError(err, 'DOI resolver'),
        unavailable: classifyRequestError(err, 'route') ?? { reason: 'network' },
      };
    }

    if (REDIRECT_STATUSES.has(status)) {
      const target = readExpansionTarget(location);
      if ('doi' in target) return { expanded: true, doi: target.doi, reason: 'expanded', status };
      return { expanded: false, reason: target.reason, status };
    }

    // A resolver 404 is an HTML page any proxy can serve: the alias is unregistered only when the
    // handle API says so (404 with responseCode 100; d-d882de, measured 2026-12-20: 10/notreal9z).
    if (status === 404) {
      const registered = await isRegistered(alias, options.creds);
      if (registered === false) return { expanded: false, reason: 'not-registered', status };
      return { expanded: false, reason: 'network-error', status, error: 'DOI resolver returned 404 the handle API did not confirm',
        unavailable: { reason: 'http_error', detail: 'doi.org 404 the handle API did not confirm' } };
    }
    if (status === 400) return { expanded: false, reason: 'malformed', status };
    // A page in place of the alias redirect (200, 206) is no answer about the alias (d-d882de).
    if (status >= 200 && status < 300) {
      return { expanded: false, reason: 'no-redirect', status, unavailable: { reason: 'malformed_response', detail: `doi.org ${status} without a redirect` } };
    }

    // 429 and 5xx: retry, then report the status rather than inventing a verdict.
    if (attempt < maxAttempts - 1) {
      await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
      continue;
    }
    return {
      expanded: false,
      reason: 'network-error',
      status,
      error: `DOI resolver returned ${status} after ${maxAttempts} attempts`,
      unavailable: { reason: status === 429 ? 'rate_limited' : status >= 500 ? 'server_error' : 'http_error', detail: `doi.org ${status} after ${maxAttempts} attempts` },
    };
  }

  return {
    expanded: false,
    reason: 'network-error',
    error: formatError(lastError, 'DOI resolver'),
  };
}

/** A DOI ready for a lookup, and why a shortDOI in it could not be expanded. */
/**
 * The DOI every lookup asks about, or why none can be asked about. The two answers are told apart
 * by `unexpanded`; only the first carries `doi`, so no caller can look up a DOI without handling
 * "could not resolve" (0.12.0, d-9fb101: before, both carried `doi`, and the DOI as written could
 * be looked up by a caller that forgot the check).
 */
export type DoiForLookup =
  | {
      /** The full DOI a shortDOI expands to; otherwise the DOI as given. */
      doi: string;
      unexpanded?: undefined;
      /** `false` when doi.org's handle API said neither the DOI as written nor it without its page ending or fragment is registered (0.12.0, d-74617e): a source's "no record" is then no clean answer. */
      registered?: false;
    }
  | {
      doi?: undefined;
      /** The DOI as given, for reporting only: it is not known to be the DOI meant. */
      written: string;
      /** Why the DOI to look up is not known: a shortDOI doi.org did not expand, or a DOI with a page ending or fragment doi.org gave no answer about. */
      unexpanded: UnexpandedShortDoi;
    };

/** Why a shortDOI could not be looked up: doi.org's own reason when it gave no answer, or `not_indexed` (no full DOI behind it). */
export interface UnexpandedShortDoi extends Unavailable { detail: string }

/** The "could not check" answer for a shortDOI whose expansion failed. */
function unexpandedAnswer(e: ShortDoiExpansion): UnexpandedShortDoi {
  return {
    reason: e.unavailable?.reason ?? (e.reason === 'network-error' ? 'network' : 'not_indexed'),
    detail: `shortDOI not expanded (${e.reason}${e.error ? `: ${e.error}` : e.unavailable?.detail ? `: ${e.unavailable.detail}` : ''})`,
  };
}

/**
 * What a copied journal page leaves after a DOI: a page ending (`PAGE_ENDING`) or a `#...`
 * fragment. Some registered DOIs end in one (10.58079/pdf,
 * 10.15475/dhz/kfn/1918/12/28#page-1), so it is kept unless doi.org says the DOI as written
 * is not registered. A final `#` (Wiley SICI DOIs end `CO;2-#`) is not a fragment.
 */
const registeredCache = new Map<string, { answer: Promise<boolean | undefined>; at: number; definite?: boolean }>();

/**
 * Is this DOI registered? doi.org's handle API: 200 with responseCode 1 is yes, 404 with
 * responseCode 100 is no (measured 2026-12-09: 10.3389/fpsyg.2017.01234/full 404/100, the DOI
 * without /full 200/1, 10.58079/pdf 200/1). Anything else, or no answer: undefined.
 */
export function isRegistered(doi: string, creds?: MetadataCredentials): Promise<boolean | undefined> {
  // doi.org folds ASCII case only (10.20364/2015_thes_PÄDIATRIE is not registered, the
  // lower-case form is; measured 2026-12-10), so the key does too (0.6.0 review: a Unicode
  // fold made two DOIs share one answer).
  // The doubled slash is not merged here: doi.org holds 10.1037//0022-3514.82.6.878 and
  // 10.1037/0022-3514.82.6.878 as two handles (measured 2026-12-10, round 2), so one answer
  // is not the other's.
  const key = cleanDoiInput(doi).replace(/[A-Z]/gu, (c) => c.toLowerCase());
  const hit = registeredCache.get(key);
  // Shared while in progress; a definite answer kept as long as an expansion (CACHE_TTL_MS: a
  // DOI registered later is seen, 0.6.0 review round 3), "no answer" for a minute.
  const ttl = hit?.definite === false ? NO_ANSWER_TTL_MS : CACHE_TTL_MS;
  if (hit && (hit.definite === undefined || Date.now() - hit.at < ttl)) return hit.answer;
  const entry: { answer: Promise<boolean | undefined>; at: number; definite?: boolean } = { answer: Promise.resolve(undefined), at: Date.now() };
  entry.answer = askHandleApi(doi, creds).then((a) => {
    entry.at = Date.now();
    entry.definite = a !== undefined;
    return a;
  });
  registeredCache.set(key, entry);
  return entry.answer;
}

async function askHandleApi(doi: string, creds?: MetadataCredentials): Promise<boolean | undefined> {
  try {
    const r = await axios.get(`https://doi.org/api/handles/${encodeDoiPath(doi)}?type=URL`, {
      timeout: 8000,
      headers: { 'User-Agent': politeUserAgent(creds) },
      validateStatus: () => true,
    });
    const code = r?.data?.responseCode;
    return r?.status === 200 && code === 1 ? true : r?.status === 404 && code === 100 ? false : undefined;
  } catch {
    return undefined;
  }
}

/** No DOI could be read from the input (a doi.org link that leads elsewhere, 0.6.0 review round 5): the source was not asked. */
export const NO_DOI_READ: Unavailable = { reason: 'invalid_doi', detail: 'no DOI read from the input' };

/**
 * The DOI every check looks up. A shortDOI (`10/abc`) is expanded through doi.org; every
 * DOI-keyed check calls this first (0.6.0): before, only `validateDOI` expanded a shortDOI,
 * and every other check reported it as not indexed. A full DOI ending in a page ending or a
 * fragment (`10.3389/x.01234/full`, copied from a journal page) is looked up without it when
 * doi.org says the DOI as written is not registered and the DOI without it is (0.6.0; before,
 * every source answered "no record" for it). Any other DOI is returned unchanged, with no
 * request; so is one doi.org gave no answer about.
 */
export async function doiForLookup(doi: string, creds?: MetadataCredentials): Promise<DoiForLookup> {
  if (typeof doi !== 'string') return { doi };
  if (!isShortFormDoi(doi)) {
    const { doi: written, base, fragment } = parseDoi(doi);
    // Without the fragment, then also without a page ending before it ("/full#sec2", 0.6.0
    // review); without a fragment, without the page ending.
    const bare = [...new Set(fragment ? [base, base.replace(PAGE_ENDING, '')] : [written.replace(PAGE_ENDING, '')])]
      .filter((b) => b !== written && DOI_SHAPE.test(b));
    if (bare.length === 0) return { doi };
    const asWritten = await isRegistered(written, creds);
    if (asWritten === true) return { doi };
    let noAnswer = asWritten === undefined;
    if (asWritten === false) {
      for (const b of bare) {
        const r = await isRegistered(b, creds);
        if (r === true) return { doi: b };
        // A closer candidate doi.org gave no answer about may be the DOI meant: a shorter one
        // is not tried past it (0.6.0 review round 2).
        if (r === undefined) { noAnswer = true; break; }
      }
    }
    // Which DOI the author meant is not known, so no source is asked about either (0.6.0
    // review: before, the DOI as written was looked up, and every source's "no record" for it
    // read as clean).
    if (noAnswer) return { written: doi, unexpanded: { reason: 'network', detail: `doi.org handle API gave no answer about ${written}` } };
    return { doi, registered: false };
  }
  const e = await expandShortDoi(doi, { creds });
  return e.expanded && e.doi ? { doi: e.doi } : { written: doi, unexpanded: unexpandedAnswer(e) };
}

/** The DOI fields of a reference (`doi`, `suggested_doi`, a doi.org `url`). */
interface DoiFields { doi?: string | null; suggested_doi?: string | null; url?: string | null }

/**
 * A copy of the reference with every shortDOI in `doi`, `suggested_doi` or a doi.org `url`
 * expanded to its full DOI, and why the first one that could not be expanded was not.
 * Fields without a shortDOI are left as written.
 */
export async function referenceForLookup<T extends DoiFields>(
  reference: T,
  creds?: MetadataCredentials,
): Promise<{
  reference: T;
  unexpanded?: UnexpandedShortDoi;
  unexpandedFields: Array<'doi' | 'suggested_doi' | 'url'>;
  unexpandedReasons: Partial<Record<'doi' | 'suggested_doi' | 'url', UnexpandedShortDoi>>;
}> {
  let unexpanded: UnexpandedShortDoi | undefined;
  // Each field's own reason (0.6.0 review round 3: a field was given another field's reason).
  const unexpandedReasons: Partial<Record<'doi' | 'suggested_doi' | 'url', UnexpandedShortDoi>> = {};
  // Every field left as written because doi.org could not say which DOI it is (0.6.0 review
  // round 2: the preprint check could not tell whether its DOI was one of them).
  const unexpandedFields: Array<'doi' | 'suggested_doi' | 'url'> = [];
  // reason: copies a caller-typed reference and writes back only the DOI fields it read.
  const out: any = { ...reference };
  for (const field of ['doi', 'suggested_doi', 'url'] as const) {
    const value = reference?.[field];
    if (typeof value !== 'string') continue;
    // A url is replaced only when it is a doi.org link, never a web page.
    // The same links referenceDoiCandidates reads (0.6.0 review: "doi.org/10/abc" with no
    // scheme was read there and not expanded here).
    // A doi.org link that leads elsewhere gives no DOI in any field (0.6.0 review round 3: in
    // `doi` it was rewritten to the bare DOI read from it and looked up).
    if (!referenceDoiCandidates({ [field]: value }).some((c) => c.field === field)) continue;
    // The same reading as doiForLookup: a shortDOI expanded, a page ending doi.org does not
    // know dropped.
    const looked = await doiForLookup(value, creds);
    if (looked.unexpanded) { unexpanded ??= looked.unexpanded; unexpandedFields.push(field); unexpandedReasons[field] = looked.unexpanded; }
    // A DOI put back in a link is encoded, so its own '#', '?' or '%' stays part of it (0.6.0 review).
    else if (looked.doi !== value) out[field] = field === 'url' ? doiResolverLink(looked.doi) : looked.doi;
  }
  return { reference: out as T, unexpanded, unexpandedFields, unexpandedReasons };
}

/**
 * The DOI a per-reference check asked its sources about, and how it was read from the reference
 * (0.12.0, d-7a322a). Before, a DOI whose page ending was dropped, a shortDOI expanded, or a `url`
 * naming another work left no trace in the result.
 */
export interface ReferenceDoiRead {
  /** The DOI the sources were asked about. */
  doi: string;
  /** The field it was read from. */
  field: 'doi' | 'url' | 'suggested_doi';
  /** What that field holds, as written (up to 200 characters). */
  written: string;
  /** How `doi` differs from the DOI written, when it does: a shortDOI doi.org expanded, or a page ending or fragment doi.org does not know dropped. */
  derived?: 'short_doi_expanded' | 'page_ending_removed';
  /** The other fields that hold a different full DOI. A shortDOI there is not expanded, so not compared. */
  conflicts?: Array<{ field: 'doi' | 'url' | 'suggested_doi'; doi: string }>;
}

/** What each per-reference check adds to its result about the DOI it checked. */
export interface ReferenceDoiNotes { doiRead?: ReferenceDoiRead; doiSkipped?: SkippedDoiField[] }

type DoiReference = Parameters<typeof referenceDoiCandidates>[0];

/** The notes for a DOI read from `field`: which it was, how derived, and what the other fields say. */
export function doiNotes(reference: DoiReference, field: ReferenceDoiRead['field'], doi: string): ReferenceDoiNotes {
  const key = (d: string) => doiIdentityKey(d.replace(PAGE_ENDING, ''));
  const all = referenceDoiCandidates(reference);
  const own = all.find((c) => c.field === field)?.doi ?? doi;
  const conflicts = all.filter((c) => c.field !== field && DOI_SHAPE.test(c.doi) && key(c.doi) !== key(doi));
  const derived = isShortFormDoi(own) ? 'short_doi_expanded' as const : doiIdentityKey(own) !== doiIdentityKey(doi) ? 'page_ending_removed' as const : undefined;
  return {
    doiRead: {
      doi, field, written: String(reference?.[field] ?? '').trim().slice(0, 200),
      ...(derived ? { derived } : {}),
      ...(conflicts.length > 0 ? { conflicts } : {}),
    },
    ...doiSkippedNote(reference, field),
  };
}

/**
 * The DOI a reference is checked under, resolved once for every check: the first of its fields
 * (`doi`, a doi.org `url`, `suggested_doi`) that holds a full DOI or a shortDOI doi.org expands to
 * one. Before 0.12.0 a shortDOI in `doi` was passed over for a full `suggested_doi` in every check
 * but the preprint one, so two checks of one reference could be about two works. Undefined `doi`
 * with `unexpanded`: a DOI is written and which one is meant is not known.
 */
export async function resolveReferenceDoi(
  reference: DoiReference,
  creds?: MetadataCredentials,
): Promise<{ doi?: string; unexpanded?: UnexpandedShortDoi; notes: ReferenceDoiNotes }> {
  let looked: DoiForLookup | undefined;
  let field: ReferenceDoiRead['field'] | undefined;
  for (const c of referenceDoiCandidates(reference)) {
    if (!DOI_SHAPE.test(c.doi) && !isShortFormDoi(c.doi)) continue;
    const l = await doiForLookup(c.doi, creds);
    if (DOI_SHAPE.test(c.doi) || (l.doi && DOI_SHAPE.test(l.doi))) { looked = l; field = c.field; break; }
  }
  if (!looked || !field) {
    // No full DOI: the shortDOI that did not expand, or the DOI as written, malformed as it is.
    const written = referenceDoi(reference);
    if (!written) return { notes: {} };
    looked = await doiForLookup(written, creds);
    field = referenceDoiCandidates(reference).find((c) => c.doi === written)?.field ?? 'doi';
  }
  if (looked.unexpanded) return { unexpanded: looked.unexpanded, notes: doiSkippedNote(reference, field) };
  return { doi: looked.doi, notes: doiNotes(reference, field, looked.doi) };
}
