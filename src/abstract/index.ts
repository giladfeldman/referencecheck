/**
 * Abstract lookup by DOI, with a cache shared across documents.
 *
 * Sources, in order, first one that yields an abstract of at least
 * MIN_ABSTRACT_CHARS wins:
 *   1. Crossref   (publisher-deposited JATS <jats:abstract>)
 *   2. OpenAlex   (abstract_inverted_index, rebuilt into text)
 *   3. Semantic Scholar (graph API `abstract` field)
 *   4. Europe PMC (search by DOI, `abstractText`)
 *
 * Three outcomes, never collapsed into one another:
 *   - found:     an abstract, with the source that supplied it
 *   - not_found: every source answered and none had a usable abstract
 *   - error:     no source had one AND at least one source failed (network,
 *                5xx, rate limit), so absence is not established
 * Only `found` and `not_found` are cached; an `error` is retried next time.
 */
import axios from 'axios';
import type { MetadataCredentials } from '../http/credentials.js';
import { doiForLookup } from '../doi/shortDoi.js';
import { DEFAULT_POLITE_EMAIL } from '../http/credentials.js';
import { DOI_SHAPE, doiIdentityKey } from '../util/normalize.js';
import { workPublicationDate } from '../util/workStamp.js';
import { europePmcDoiQuery, europePmcUnreadHits, expect200, isCrossrefOwnMiss } from '../util/unavailable.js';

/** Shortest text accepted as an abstract; shorter is usually a title echo or a stub. */
export const MIN_ABSTRACT_CHARS = 200;

export type AbstractSource = 'crossref' | 'openalex' | 'semanticscholar' | 'europepmc';
export const ABSTRACT_SOURCES: readonly AbstractSource[] = ['crossref', 'openalex', 'semanticscholar', 'europepmc'];

/** `invalid_doi` is returned only by fetchAbstracts, for an input that is not a DOI. */
export type AbstractStatus = 'found' | 'not_found' | 'error' | 'invalid_doi';

export interface AbstractAttempt {
  source: AbstractSource;
  /** found: usable abstract; absent: source has the work but no abstract (or no record); too_short: under MIN_ABSTRACT_CHARS; error: request failed */
  outcome: 'found' | 'absent' | 'too_short' | 'error';
  detail?: string;
}

export interface AbstractResult {
  doi: string;
  status: AbstractStatus;
  abstract: string | null;
  source: AbstractSource | null;
  title: string | null;
  year: number | null;
  attempts: AbstractAttempt[];
  /** The sources this lookup consulted, in order. A cached not_found is reused only by a lookup asking no more than these. */
  sourcesTried: AbstractSource[];
  /** The longest abstract text seen that was under MIN_ABSTRACT_CHARS (a brief report, a stub), or null. */
  shortAbstract: string | null;
  retrievedAt: string;
}

/** Cross-document cache, keyed by normalised DOI. The host may back it with a database. */
export interface AbstractCache {
  get(doi: string): Promise<AbstractResult | undefined>;
  set(doi: string, result: AbstractResult): Promise<void>;
}

/** Default in-process cache. */
export class MemoryAbstractCache implements AbstractCache {
  private readonly store = new Map<string, AbstractResult>();
  // Copies in and out: a caller mutating a returned result must not change
  // what every later lookup of that DOI receives (consult 2026-10-14).
  async get(doi: string): Promise<AbstractResult | undefined> {
    const r = this.store.get(doi);
    return r ? structuredClone(r) : undefined;
  }
  async set(doi: string, result: AbstractResult): Promise<void> {
    this.store.set(doi, structuredClone(result));
  }
  get size(): number {
    return this.store.size;
  }
}

/** HTTP GET returning parsed JSON, or null for a 404. Throws on any other failure. Injected for tests. */
export type JsonGet = (url: string, headers: Record<string, string>) => Promise<unknown | null>;

/** Whether a 404 body is the source's own "no record" for the DOI in `url` (see axiosJsonGet). */
function isOwnMiss(url: string, body: unknown): boolean {
  if (typeof body === 'string') return isCrossrefOwnMiss(body);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  const said = [(body as any).message, (body as any).error].filter((x): x is string => typeof x === 'string');
  const named = said
    .map((t) => /^\s*(?:Work doi|Paper with id DOI):(\S+) not found\s*$/iu.exec(t)?.[1])
    .find((d): d is string => !!d);
  if (!named) return false;
  let path: string;
  try { path = decodeURIComponent(new URL(url).pathname); } catch { return false; }
  // The decoded path ends with the DOI, whatever it holds: '?' and '#' were percent-encoded in
  // the URL, so they belong to the DOI here (round 4: '[^?#]' rejected a DOI ending in '#').
  const requested = /(?:doi:)?(10\..+)$/iu.exec(path)?.[1];
  return !!requested && sameDoi(named, requested);
}

export const axiosJsonGet: JsonGet = async (url, headers) => {
  try {
    const r = await axios.get(url, { headers, timeout: 20000 });
    expect200(r);
    // Only a 404 means "no record". A 200 with an empty body is a failure, not absence.
    if (r.data === null || r.data === undefined || r.data === '') throw new Error(`empty 200 body from ${new URL(url).host}`);
    return r.data;
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.status === 404) {
      // Only a source's own miss is "no record", in the forms measured 2026-12-09: Crossref's
      // text "Resource not found.", OpenAlex's {"message": "Work doi:<doi> not found"},
      // Semantic Scholar's {"error": "Paper with id DOI:<doi> not found"}, the DOI being the one
      // requested. An HTML page, a gateway's JSON, or a miss naming another DOI is no answer
      // (review rounds 2 and 3).
      if (isOwnMiss(url, err.response.data)) return null;
      throw err;
    }
    throw err;
  }
};

export interface FetchAbstractOptions {
  credentials?: MetadataCredentials;
  cache?: AbstractCache;
  /**
   * Sources to try, in order. Default: ABSTRACT_SOURCES, except that semanticscholar is
   * skipped unless credentials.semanticScholarApiKey is set (its keyless pool answers
   * HTTP 429 so often that a miss would almost always read as `error`).
   */
  sources?: readonly AbstractSource[];
  httpGet?: JsonGet;
  /** Clock for retrievedAt and cache age; injected for tests. */
  now?: () => Date;
  /**
   * A cached not_found older than this many days is looked up again (a source may
   * have deposited an abstract since). Default 30. A cached found does not expire.
   */
  notFoundMaxAgeDays?: number;
}

export function normalizeAbstractDoi(doi: string): string | null {
  // The shared reader (src/util/normalize.ts). An escape it could not decode survives
  // it and is rejected here, as before.
  const d = doiIdentityKey(doi);
  if (/%[0-9a-f]{2}/i.test(d)) return null;
  // The shared DOI shape (review 10: this reader alone accepted `10.1/x`, a 1-digit registrant).
  return DOI_SHAPE.test(d) ? d : null;
}

/**
 * Do two DOI strings name the same work? Compared by `doiIdentityKey`: ASCII case, the
 * resolver or label, percent-encoding, and a repeated slash right after the prefix are
 * ignored (real records write 10.1037//0882-7974.17.4.677 for 10.1037/0882-7974.17.4.677,
 * 1 of 40 sampled OpenAlex works, 2026-10-14); a doubled slash inside the suffix is not.
 */
export function sameDoi(a: string | null | undefined, b: string | null | undefined): boolean {
  // The one DOI key (src/util/normalize.ts doiIdentityKey); both sides must be DOI-shaped.
  const key = (x: string | null | undefined) => {
    const k = doiIdentityKey(typeof x === 'string' ? x : '');
    return DOI_SHAPE.test(k) ? k : null;
  };
  const ka = key(a);
  return ka !== null && ka === key(b);
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '–', mdash: '—', minus: '−', le: '≤', ge: '≥', ne: '≠', plusmn: '±',
  times: '×', deg: '°', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', eta: 'η', theta: 'θ',
  kappa: 'κ', lambda: 'λ', mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ',
  phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Delta: 'Δ', Sigma: 'Σ', Omega: 'Ω',
};

/**
 * One abstract out of a JATS/HTML field. When the field holds several
 * <jats:abstract> blocks (translations, graphical abstracts) the English one, else
 * the first, is used, never a concatenation. Section titles are dropped, tags are
 * removed (only tag-shaped text: a literal "p<0.05" survives), entities are
 * decoded, and a leading "Abstract"/"Summary" HEADING (followed by ':' or '.', or
 * by a capitalised word) is removed, never the first word of a sentence.
 */
export function cleanAbstractMarkup(raw: string): string {
  let s = raw;
  const blocks = [...s.matchAll(/<(?:jats:)?abstract\b([^>]*)>([\s\S]*?)<\/(?:jats:)?abstract>/gi)];
  if (blocks.length > 1) {
    const en = blocks.find((b) => /xml:lang\s*=\s*["']en/i.test(b[1])) ?? blocks.find((b) => !/xml:lang/i.test(b[1]));
    s = (en ?? blocks[0])[2];
  }
  s = s.replace(/<(?:jats:)?title\b[^>]*>[\s\S]*?<\/(?:jats:)?title>/gi, ' ');
  s = s.replace(/<\/?[A-Za-z][A-Za-z0-9:_-]*(?:\s[^<>]*)?\/?>/g, ' ');
  s = s.replace(/&#x([0-9a-f]+);/gi, (m, h) => safeCodePoint(parseInt(h, 16)) ?? m);
  s = s.replace(/&#(\d+);/g, (m, d) => safeCodePoint(parseInt(d, 10)) ?? m);
  s = s.replace(/&([A-Za-z]+);/g, (m, n) => ENTITIES[n] ?? ENTITIES[n.toLowerCase()] ?? m);
  s = s.replace(/\s+/g, ' ').trim();
  return s.replace(/^(abstract|summary)\s*[:.]\s*/i, '').replace(/^(?:Abstract|ABSTRACT|abstract|Summary|SUMMARY|summary)\s+(?=[A-Z])/, '');
}

function safeCodePoint(cp: number): string | null {
  return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : null;
}

/**
 * Rebuild text from an OpenAlex abstract_inverted_index. Positions must be exactly
 * 0..n-1, each used once; a gap or a duplicate means the index cannot be read back
 * faithfully, so this throws (the lookup records an error) rather than returning a
 * silently altered text. Measured 2026-10-14: 0 of 40 real OpenAlex indices had either.
 */
export function invertedIndexToText(index: Record<string, number[]>): string {
  if (!index || typeof index !== 'object' || Array.isArray(index)) throw new Error('inverted index is not an object');
  const pos: string[] = [];
  let n = 0;
  for (const [word, idxs] of Object.entries(index)) {
    if (!Array.isArray(idxs)) throw new Error('inverted index entry is not a list');
    for (const i of idxs) {
      if (!Number.isInteger(i) || i < 0 || i > 100000) throw new Error(`inverted index position ${i} is invalid`);
      if (pos[i] !== undefined) throw new Error(`inverted index position ${i} is used twice`);
      pos[i] = word;
      n++;
    }
  }
  if (n !== pos.length) throw new Error('inverted index has gaps');
  return pos.join(' ');
}

interface Hit {
  abstract: string | null;
  title: string | null;
  year: number | null;
}

type SourceFn = (doi: string, get: JsonGet, creds?: MetadataCredentials) => Promise<Hit | null>;

const enc = (doi: string) => encodeURIComponent(doi);
const mail = (c?: MetadataCredentials) => c?.crossrefEmail || DEFAULT_POLITE_EMAIL;

const SOURCE_FNS: Record<AbstractSource, SourceFn> = {
  async crossref(doi, get, creds) {
    const d = (await get(`https://api.crossref.org/works/${enc(doi)}`, {
      'User-Agent': `referencecheck (mailto:${mail(creds)})`,
    })) as { message?: any } | null;
    if (d === null) return null;
    const m = (d as { message?: any })?.message;
    if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('crossref: unexpected response shape');
    if (!sameDoi(m.DOI, doi)) throw new Error(`crossref: record is for another DOI (${String(m.DOI).slice(0, 80)})`);
    const day = workPublicationDate(m);
    return { abstract: m.abstract ? cleanAbstractMarkup(String(m.abstract)) : null,
      title: Array.isArray(m.title) ? m.title[0] ?? null : null, year: day ? Number(day.slice(0, 4)) : null };
  },
  async openalex(doi, get, creds) {
    const email = creds?.openAlexEmail || creds?.crossrefEmail || DEFAULT_POLITE_EMAIL;
    const w = (await get(`https://api.openalex.org/works/doi:${enc(doi)}?mailto=${encodeURIComponent(email)}`, {})) as any;
    if (w === null) return null;
    if (!w || typeof w !== 'object' || typeof w.id !== 'string') throw new Error('openalex: unexpected response shape');
    if (!sameDoi(w.doi, doi)) throw new Error(`openalex: record is for another DOI (${String(w.doi).slice(0, 80)})`);
    const inv = w.abstract_inverted_index;
    if (inv !== null && inv !== undefined && (typeof inv !== 'object' || Array.isArray(inv))) {
      throw new Error('openalex: unexpected abstract_inverted_index shape');
    }
    return { abstract: inv ? invertedIndexToText(inv) : null, title: w.title ?? null,
      year: Number.isInteger(w.publication_year) ? w.publication_year : null };
  },
  async semanticscholar(doi, get, creds) {
    const headers: Record<string, string> = {};
    if (creds?.semanticScholarApiKey) headers['x-api-key'] = creds.semanticScholarApiKey;
    const p = (await get(`https://api.semanticscholar.org/graph/v1/paper/DOI:${enc(doi)}?fields=title,year,abstract,externalIds`, headers)) as any;
    if (p === null) return null;
    if (!p || typeof p !== 'object' || typeof p.paperId !== 'string') throw new Error('semanticscholar: unexpected response shape');
    if (!sameDoi(p.externalIds?.DOI, doi)) throw new Error('semanticscholar: record is for another DOI (or names none)');
    return { abstract: p.abstract ?? null, title: p.title ?? null, year: Number.isInteger(p.year) ? p.year : null };
  },
  async europepmc(doi, get) {
    const q = encodeURIComponent(europePmcDoiQuery(doi));
    const d = (await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${q}&format=json&resultType=core`, {})) as any;
    // A search answers "no record" with an empty list; its 404 is no answer (consult 2026-12-09).
    if (d === null) throw new Error('europepmc: 404 from the search route');
    const list = d?.resultList?.result;
    if (!Array.isArray(list)) throw new Error('europepmc: unexpected response shape');
    // A page shorter than Europe PMC's own hitCount is no "no record" (d-03e018).
    const unread = europePmcUnreadHits(d, list.length);
    const short = () => new Error(`europepmc: ${list.length + unread} hits counted, ${list.length} read`);
    if (list.length === 0) { if (unread > 0) throw short(); return null; }
    // The search is by DOI, but the hit is only accepted when it names that DOI; hits that all
    // name another DOI are no answer about this one (before 0.5.0 they read as not_found).
    const matching = list.filter((x: any) => sameDoi(x?.doi, doi));
    if (matching.length === 0) throw new Error('europepmc: hits name only another DOI');
    // The hit whose abstract is usable, else the longest one: a DOI can have several records
    // (a preprint and the article), and a short first one ("Erratum.") used to hide a usable
    // second one (0.7.0, d-8600d9).
    const textOf = (x: any) => (typeof x?.abstractText === 'string' ? cleanAbstractMarkup(x.abstractText).trim() : '');
    const r = matching.find((x: any) => textOf(x).length >= MIN_ABSTRACT_CHARS)
      ?? matching.reduce((best: any, x: any) => (textOf(x).length > textOf(best).length ? x : best), matching[0]);
    if (textOf(r).length < MIN_ABSTRACT_CHARS && unread > 0) throw short();
    const year = parseInt(r.pubYear, 10);
    return { abstract: textOf(r) || null,
      title: r.title ?? null, year: Number.isInteger(year) ? year : null };
  },
};

/**
 * Fetch the abstract for one DOI through the source cascade, using the cache.
 * Never throws for a source failure; the result says what happened per source.
 * Throws only for an invalid DOI (a caller bug, not a data condition).
 */
export async function fetchAbstract(doi: string, options: FetchAbstractOptions = {}): Promise<AbstractResult> {
  // A shortDOI is expanded through doi.org first (0.6.0); one that cannot be is no DOI to
  // look up, and the error says why (not registered, or doi.org unreachable).
  const looked = await doiForLookup(doi, options.credentials);
  if (looked.unexpanded) throw new Error(`fetchAbstract: ${looked.unexpanded.detail}`);
  const key = normalizeAbstractDoi(looked.doi);
  if (!key) throw new Error(`fetchAbstract: not a DOI: ${JSON.stringify(doi)}`);
  const sources = options.sources ?? ABSTRACT_SOURCES.filter(
    (s) => s !== 'semanticscholar' || !!options.credentials?.semanticScholarApiKey);
  if (sources.length === 0) throw new Error('fetchAbstract: no source to consult');
  const nowFn = options.now ?? (() => new Date());
  const cached = await options.cache?.get(key);
  // Reuse rules (review and consult 2026-10-14): a found abstract answers a lookup
  // that allows its source; a not_found answers only a lookup that asks no more
  // sources than it consulted, and only while it is younger than notFoundMaxAgeDays.
  if (cached) {
    const reuseFound = cached.status === 'found' && cached.source !== null && sources.includes(cached.source);
    const ageDays = (nowFn().getTime() - Date.parse(cached.retrievedAt)) / 86400000;
    const reuseMiss = cached.status === 'not_found' && ageDays <= (options.notFoundMaxAgeDays ?? 30)
      && sources.every((s) => (cached.sourcesTried ?? []).includes(s));
    if (reuseFound || reuseMiss) return cached;
  }

  const get = options.httpGet ?? axiosJsonGet;
  const attempts: AbstractAttempt[] = [];
  let title: string | null = null;
  let year: number | null = null;
  let found: { abstract: string; source: AbstractSource } | null = null;
  let shortAbstract: string | null = null;
  for (const source of sources) {
    try {
      const hit = await SOURCE_FNS[source](key, get, options.credentials);
      title = title ?? hit?.title ?? null;
      year = year ?? hit?.year ?? null;
      const text = hit?.abstract?.trim() ?? '';
      if (!text) {
        attempts.push(hit === null ? { source, outcome: 'absent', detail: 'no record' } : { source, outcome: 'absent' });
      } else if (text.length < MIN_ABSTRACT_CHARS) {
        attempts.push({ source, outcome: 'too_short', detail: `${text.length} chars` });
        if (!shortAbstract || text.length > shortAbstract.length) shortAbstract = text;
      } else {
        attempts.push({ source, outcome: 'found' });
        found = { abstract: text, source };
        // Title and year from the record that supplied the abstract, when it has them.
        title = hit?.title ?? title;
        year = hit?.year ?? year;
        break;
      }
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      attempts.push({ source, outcome: 'error',
        detail: status ? `HTTP ${status}` : (err instanceof Error ? err.message : String(err)).slice(0, 200) });
    }
  }
  const status: AbstractStatus = found ? 'found' : attempts.some((a) => a.outcome === 'error') ? 'error' : 'not_found';
  const result: AbstractResult = {
    doi: key, status, abstract: found?.abstract ?? null, source: found?.source ?? null, title, year, attempts,
    sourcesTried: [...sources], shortAbstract: found ? null : shortAbstract,
    retrievedAt: nowFn().toISOString(),
  };
  if (status !== 'error') await options.cache?.set(key, result);
  return result;
}

/**
 * Fetch many DOIs sequentially (polite to free APIs); duplicates are fetched once.
 * The map is keyed by the NORMALISED DOI; an input that is not a DOI is kept
 * under its original text with status `invalid_doi`, never dropped.
 */
export async function fetchAbstracts(dois: string[], options: FetchAbstractOptions = {}): Promise<Map<string, AbstractResult>> {
  const cache = options.cache ?? new MemoryAbstractCache();
  const out = new Map<string, AbstractResult>();
  const now = options.now ?? (() => new Date());
  for (const doi of dois) {
    // A shortDOI is expanded first (0.6.0): unreachable doi.org is an error, not a bad DOI.
    const looked = await doiForLookup(doi, options.credentials);
    const key = looked.unexpanded ? null : normalizeAbstractDoi(looked.doi);
    if (!key) {
      out.set(doi, { doi, status: looked.unexpanded && looked.unexpanded.reason !== 'not_indexed' ? 'error' : 'invalid_doi', abstract: null, source: null, title: null, year: null,
        attempts: [], sourcesTried: [], shortAbstract: null, retrievedAt: now().toISOString() });
      continue;
    }
    if (out.has(key)) continue;
    out.set(key, await fetchAbstract(key, { ...options, cache }));
  }
  return out;
}
