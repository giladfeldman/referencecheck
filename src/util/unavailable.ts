import { cleanDoiInput, DOI_SHAPE, parseDoi, RESOLVER_HOST_SRC, resolverLinkLeadsElsewhere } from './normalize.js';
/**
 * "Could not check" as a value of its own.
 *
 * A source that was never reached (rate limit, server error, timeout, network) or that answered
 * with something that is not an answer (a 200 without the expected body) must never read as the
 * source's clean answer ("not open access", "not a preprint", "no citations", "journal not
 * listed"). Every lookup that can fail reports one of these reasons instead.
 */
export type UnavailableReason =
  /** The source has no record of the identifier (a Crossref 404 for a DataCite DOI): no answer about the work. */
  | 'not_indexed'
  | 'rate_limited'
  | 'server_error'
  | 'timeout'
  /** Any other HTTP status (400, 401, 403, 410): the source answered and refused. */
  | 'http_error'
  | 'network'
  /** A 200 whose body is not the source's answer (HTML, an empty body, a record of another work). */
  | 'malformed_response'
  /** A fault in this library or its setup (a TypeError while building or reading the request), never the network. */
  | 'internal_error'
  /** No DOI was read from the input (empty, or a doi.org link that leads to no DOI): nothing was asked (0.12.0, d-7b5636). */
  | 'invalid_doi';

export interface Unavailable {
  reason: UnavailableReason;
  detail?: string;
}

/**
 * Classify a thrown request error. `on404` says what a 404 means for this source: `'answer'`
 * when the source is the authority for the question (a 404 is a definitive "no", and `null` is
 * returned), `'not_indexed'` when the 404 only says the source does not know the identifier,
 * `'route'` when the source answers an unknown work with a 200 and its 404 only says the
 * route does not exist (OpenCitations: "the operation requested does not exist").
 *
 * `answerIf`, with `'answer'` or `'not_indexed'`: a 404 is the source's own answer only when its
 * body passes this test (OpenAlex answers an unknown DOI with a JSON 404, Crossref with the text
 * "Resource not found."; an HTML 404 from a proxy, or a gateway's route miss, is no answer).
 */
/**
 * Whether a Crossref 404 body is Crossref's own "no such work": the plain text "Resource not
 * found." (measured 2026-12-20 on api.crossref.org/works/<unknown DOI>). Any other 404 body, such
 * as a gateway's {"message-type": "route-not-found", "message": "Route not found"}, or a 404 with
 * no body, is about the route, not the DOI: no answer (d-7f4447).
 */
export function isCrossrefOwnMiss(body: unknown): boolean {
  return typeof body === 'string' && /^\s*Resource not found\.?\s*$/iu.test(body);
}

export function classifyRequestError(
  error: unknown,
  on404: 'answer' | 'not_indexed' | 'route',
  answerIf?: (body: unknown) => boolean,
): Unavailable | null {
  const err = error as any;
  const status: unknown = err?.response?.status;
  if (status === 404) {
    if (on404 === 'route') return { reason: 'http_error', detail: '404 (no such route)' };
    if (answerIf && !answerIf(err?.response?.data)) return { reason: 'http_error', detail: '404 that is not the source answering' };
    if (on404 === 'not_indexed') return { reason: 'not_indexed', detail: '404' };
    return null;
  }
  if (status === 429) return { reason: 'rate_limited', detail: '429' };
  if (typeof status === 'number' && status >= 500) return { reason: 'server_error', detail: String(status) };
  if (typeof status === 'number') return { reason: 'http_error', detail: String(status) };
  const fault = codeFault(error);
  if (fault) return { reason: 'internal_error', detail: fault };
  const message = typeof err?.message === 'string' ? err.message : String(error);
  if (err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT' || /timeout/i.test(message)) return { reason: 'timeout' };
  return { reason: 'network', detail: typeof err?.code === 'string' ? err.code : message };
}

/**
 * A fault in our own code, not the network: a TypeError, ReferenceError, RangeError or
 * SyntaxError that is not a request error. A TypeError with a `cause` is how fetch reports a
 * network failure, so it is not a code fault. Returns "<name>: <message>", or null.
 * (0.7.0, d-f499ed: such a fault read as `network`, hiding a bug behind "source unreachable".)
 */
export function codeFault(error: unknown): string | null {
  const err = error as any;
  if (!err || err.isAxiosError || err.response || err.cause !== undefined) return null;
  const isFault = error instanceof TypeError || error instanceof ReferenceError || error instanceof RangeError || error instanceof SyntaxError;
  return isFault ? `${err.name}: ${String(err.message).slice(0, 120)}` : null;
}

/**
 * Only a 200 carries a whole answer. Throws a request-shaped error for any other status that
 * reached the caller (a 206 partial answer, a 203, a 204), so the caller's error path reports it
 * as `http_error` instead of reading part of a body as the answer (0.7.0, d-e1d716).
 */
export function expect200<T extends { status?: number; data?: unknown }>(response: T): T {
  const status = response?.status;
  if (status === 200) return response;
  throw Object.assign(new Error(`Request answered with status ${String(status)}, not 200`), {
    isAxiosError: true,
    response: { status, data: response?.data, headers: {} },
  });
}

/**
 * Read a list field of a record (`updated-by`, `relation.has-preprint`): absent is an empty
 * list; a list of JSON objects is read; anything else (a bare object, `[null]`, a string) is
 * `null`, which the caller reports as `malformed_response` rather than reading as "none".
 */
export function readRecordList(value: unknown, field?: string): Record<string, any>[] | null {
  const read = readRecords(value, field);
  return read.unreadable ? null : read.records;
}

/**
 * Read a list field entry by entry: the entries that are records (with a non-empty string
 * `field`, when one is named: `type` for an `updated-by` entry, `id` for a relation), and
 * whether any entry could not be read. A caller that finds something in the readable entries
 * reports it and marks the lookup incomplete; one that finds nothing reports could-not-check
 * (0.5.0 review round 2: an unreadable sibling must not erase a readable finding).
 */
export function readRecords(value: unknown, field?: string): { records: Record<string, any>[]; unreadable: boolean } {
  // Absent is an empty list. An explicit null is not: Crossref leaves an empty list out and never
  // sends null, so a null is a damaged answer (d-322f26: `updated-by: null` read a retracted work as clean).
  if (value === undefined) return { records: [], unreadable: false };
  if (value === null) return { records: [], unreadable: true };
  if (!Array.isArray(value)) return { records: [], unreadable: true };
  const records = value.filter((entry): entry is Record<string, any> =>
    isJsonObject(entry) && (!field || (typeof entry[field] === 'string' && entry[field].trim() !== '')));
  return { records, unreadable: records.length !== value.length };
}

/** A body that is a JSON object (not an array, not a string of HTML). */
export function isJsonObject(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * A Europe PMC search query scoped to one DOI: `DOI:"<doi>"`, with the two characters that
 * would break out of the quoted phrase (`"` and `\`) escaped. Unescaped, a DOI holding a quote
 * made a malformed query whose empty answer read as "no record" (consult F15).
 */
export function europePmcDoiQuery(doi: string): string {
  return `DOI:"${doi.replace(/[\\"]/g, (c) => '\\' + c)}"`;
}

/**
 * How many hits Europe PMC counted beyond the `read` it returned on this page: its `hitCount`
 * minus `read` when that is a whole number above `read`, else 0. A reader that found no answer on
 * a short page cannot call the DOI clean or absent; the answer may be on the next page (d-03e018).
 */
export function europePmcUnreadHits(data: unknown, read: number): number {
  const n = isJsonObject(data) ? data.hitCount : undefined;
  return typeof n === 'number' && Number.isInteger(n) && n > read ? n - read : 0;
}


/** The DOI resolver's host, in any form a link writes it (a trailing root dot included). */
const RESOLVER_HOST = new RegExp(String.raw`^${RESOLVER_HOST_SRC}$`, 'iu');

/**
 * A web address usable as a pointer to a preprint: one the URL parser accepts, http(s). On the
 * DOI resolver only a shortDOI path (`/10/<code>`) points at a work: the bare resolver, its help
 * pages, a query or a fragment do not (rounds 11-13). Elsewhere the address is named as given.
 */
export function isWebAddress(link: string): boolean {
  if (/\s/u.test(link)) return false;
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  // Judged on the link as written: the parser's normalized path ("/10/a/../x" -> "/10/x") is
  // not where the DOI reader looked (0.6.0 review round 6).
  // A port that is not the scheme's default reaches no resolver (0.6.0 review round 8).
  if (RESOLVER_HOST.test(u.hostname)) return !u.port && /^\/10\/[A-Za-z0-9]+$/u.test(u.pathname) && !u.search && !u.hash && !resolverLinkLeadsElsewhere(link);
  return true;
}

/** A DOI as a relation id may carry it: the shared `DOI_SHAPE` (dotted subprefixes allowed). */
const RELATION_DOI = DOI_SHAPE;

/**
 * A doi.org link that does not lead to the DOI read from it. Dot segments are checked on the
 * DOI read and on the link's own path (cleanDoiInput trims a trailing "/../", round 14), up to
 * its query or fragment (round 15), `%2e` read as '.'; a raw backslash separates segments as a
 * browser reads it (rounds 15-16; an encoded one does not, 0.6.0 review round 3). Defined in
 * the shared DOI reader since 0.6.0 review round 5, so `cleanDoiInput` gives no DOI for such a link.
 */
export { resolverLinkLeadsElsewhere };

/**
 * The first relation entry declared a DOI (`id-type: doi`) whose cleaned id is DOI-shaped, as
 * the cleaned DOI. One picker for every DOI reported from a Crossref relation (review rounds
 * 8-9): the raw first id gave a padded DOI, a URL, or an `other` id that only looks like a DOI.
 */
export function relationDoi(records: readonly any[]): string | undefined {
  for (const r of records) {
    if (typeof r?.id !== 'string') continue;
    // Declared a DOI, or a `uri` that is a doi.org link (round 10). The link is read as written,
    // by cleanDoiInput (a URL parser drops a SICI DOI's final '#' and decodes twice, round 12);
    // a DOI read from a link with a `.` or `..` segment, after decoding, is no DOI: the link
    // leads elsewhere ("https://doi.org/10.1/%2e%2e/help", rounds 11-13).
    const type = String(r?.['id-type']).toLowerCase();
    const raw: string = r.id.trim();
    // Read by the shared reader, so every spelling a `doi` relation reads is read here too (0.6.0
    // review round 10: a percent-encoded resolver host was read in one and dropped in the other).
    const isLink = type === 'uri' && parseDoi(raw).link;
    if (type !== 'doi' && !isLink) continue;
    // A root-dot host ("doi.org./10...") is the resolver (round 15); cleanDoiInput reads it.
    const d = cleanDoiInput(raw);
    // A doi.org link that leads elsewhere gives no DOI whichever id-type declares it (0.6.0
    // review round 4: an `id-type: doi` link was read).
    if (parseDoi(raw).link && resolverLinkLeadsElsewhere(raw)) continue;
    if (RELATION_DOI.test(d)) return d;
  }
  return undefined;
}
