/**
 * Expression of Concern Detection Service
 * Detects papers with formal expressions of concern from journals
 * Expressions of concern are issued when there are concerns about a paper
 * but it hasn't been retracted yet
 *
 * ## "Clean" and "could not check" are different answers (v0.1.2, 2026-08-21)
 *
 * Every source function used to return `ExpressionOfConcernIssue | null`, and
 * `null` meant all of: no expression of concern, DOI not found, rate limited,
 * server error, timeout. A caller could not tell "we asked and there is nothing"
 * from "we never got an answer", so a Crossref rate-limit storm rendered an entire
 * bibliography clean.
 *
 * That is not hypothetical. Measured on the Scimeto platform, 2026-08-21: a single
 * real document run logged **81 Crossref 429s** while the Expression-of-Concern
 * plugin recorded `outcome: completed, issuesFound: 0, referencesChecked: 56`. The
 * user was shown an all-clear over references nobody had successfully looked up.
 *
 * The sources now return a discriminated `EocSourceOutcome`, and
 * `checkReferenceForEOCDetailed` reports which sources answered and which did not.
 * `checkReferenceForEOC` keeps its original signature for existing callers.
 */

import type { ReferenceInput } from '../types.js';
import type { MetadataCredentials } from '../http/credentials.js';
import { doiSkippedNote, referenceDoi, referenceDoiRejected, type SkippedDoiField } from '../doi/doiShape.js';
import { doiForLookup, NO_DOI_READ } from '../doi/shortDoi.js';
import axios, { AxiosError } from 'axios';
import { crossrefGet } from '../http/crossref.js';
import { cleanDoiInput, compareNoticeDays, doiIdentityKey, noticeDay } from '../util/normalize.js';
import { sameDoi } from '../abstract/index.js';
import { codeFault, europePmcDoiQuery, isCrossrefOwnMiss, europePmcUnreadHits, expect200, isJsonObject, readRecords } from '../util/unavailable.js';
import { log } from '../util/log.js';
import { isWithdrawnCorrectionTitle } from '../util/notices.js';
import { isWorkStamp, workDays } from '../util/workStamp.js';

export interface ExpressionOfConcernIssue {
  type: 'expression-of-concern';
  severity: 'warning' | 'error';
  code: string;
  description: string;
  location: string;
  suggestion?: string;
  affectedText?: string;
  metadata?: {
    doi?: string;
    journalName?: string;
    dateIssued?: string;
    /** 0.12.0: the journal withdrew the concern: every notice named is itself titled "Withdrawn: Expression of Concern". */
    withdrawn?: true;
    details?: string;
    source?: string;
  };
}

/** Why a source could not answer. Every value here means "we do not know". */
export type EocUnavailableReason =
  | 'rate_limited' | 'timeout' | 'server_error' | 'network' | 'malformed_response'
  /** A fault in this library or its setup, never the network (0.7.0). */
  | 'internal_error'
  /** Any other HTTP status, a search route's 404 included (a search answers "none" with an empty list). */
  | 'http_error'
  /** Crossref has no record of this DOI (a DataCite or Zenodo DOI, or a typo): no answer about the paper. */
  | 'not_indexed'
  /** No DOI was read from the reference: nothing was asked (0.12.0, d-7b5636). */
  | 'invalid_doi';

/**
 * One source's verdict for one DOI.
 *
 * `clean` is a POSITIVE finding — the source was reached and reports no expression
 * of concern. `unavailable` means the source was never reached, which is a
 * different fact and must never be rendered as `clean`.
 */
export type EocSourceOutcome =
  | { status: 'clean' }
  /** 0.12.0: the source answered that it holds no record of this DOI, so it says nothing about it. */
  | { status: 'not_covered' }
  | { status: 'issue'; issue: ExpressionOfConcernIssue }
  | { status: 'unavailable'; reason: EocUnavailableReason; detail?: string };

/** What one source reported, with its name attached. */
export interface EocSourceReport {
  source: string;
  reason: EocUnavailableReason;
  detail?: string;
}

/** Result of checking one reference across every source. */
export interface EocReferenceResult {
  /** The DOI fields written before the one checked and not read as its DOI (0.12.0, d-d13463; `skippedDoiFields`). */
  doiSkipped?: SkippedDoiField[];
  issues: ExpressionOfConcernIssue[];
  /** Sources that actually answered — the only basis for a "no concerns" claim. */
  sourcesChecked: string[];
  /**
   * 0.12.0: sources that answered but hold no record of this DOI (Europe PMC, reported as `PubMed`, holds the
   * biomedical literature: no record of 29 of 48 real cited DOIs, 2026-12-22). They checked nothing,
   * so they are not in `sourcesChecked`; nor did they fail, so `complete` is not lowered.
   */
  sourcesNotCovering: string[];
  /** Sources that did not answer, and why. */
  sourcesUnavailable: EocSourceReport[];
  /**
   * True only when EVERY source answered. When false, an empty `issues` array
   * means "we did not find out", NOT "there is nothing to find". Callers that
   * report coverage to a user must branch on this.
   */
  complete: boolean;
}

/**
 * Classify a thrown error into a source outcome.
 *
 * No status is an answer here: a 429, a 5xx or a timeout means the source never answered.
 * A Crossref 404 is about Crossref (the DOI is not registered there), not about the paper, so
 * it is not_indexed. A search source answers "no record" with an empty result list, so its 404
 * is no answer either (before 0.5.0 a Europe PMC 404 read as clean; consult 2026-12-09).
 */
function classifyEocError(error: unknown, on404: 'not_indexed' | 'http_error' = 'http_error'): EocSourceOutcome {
  if (axios.isAxiosError(error)) {
    const err = error as AxiosError;
    const status = err.response?.status;
    if (status === 404) {
      // Only Crossref's own "Resource not found." is not_indexed; a route miss is no answer (d-7f4447).
      return on404 === 'not_indexed' && isCrossrefOwnMiss(err.response?.data)
        ? { status: 'unavailable', reason: 'not_indexed', detail: '404' }
        : { status: 'unavailable', reason: 'http_error', detail: on404 === 'not_indexed' ? '404 that is not Crossref answering' : '404 from a search route' };
    }
    if (status === 429) return { status: 'unavailable', reason: 'rate_limited', detail: '429' };
    if (status !== undefined && status >= 500) {
      return { status: 'unavailable', reason: 'server_error', detail: String(status) };
    }
    if (err.code === 'ECONNABORTED' || /timeout/i.test(err.message ?? '')) {
      return { status: 'unavailable', reason: 'timeout' };
    }
    return { status: 'unavailable', reason: 'network', detail: err.code ?? err.message };
  }
  const fault = codeFault(error);
  if (fault) return { status: 'unavailable', reason: 'internal_error', detail: fault };
  const message = error instanceof Error ? error.message : String(error);
  if (/timeout/i.test(message)) return { status: 'unavailable', reason: 'timeout' };
  return { status: 'unavailable', reason: 'network', detail: message };
}

const malformed = (detail: string): EocSourceOutcome => ({ status: 'unavailable', reason: 'malformed_response', detail });

/** The titles of a notice's own Crossref record, or why they could not be read. */
async function noticeTitles(doi: string, creds?: MetadataCredentials): Promise<{ ok: boolean; titles: string[] }> {
  try {
    const m = (await crossrefGet(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, { timeout: 5000 }, creds)).data?.message;
    if (!m || !sameDoi(m.DOI, doi)) return { ok: false, titles: [] };
    return { ok: true, titles: (Array.isArray(m.title) ? m.title : []).filter((t: unknown): t is string => typeof t === 'string') };
  } catch {
    return { ok: false, titles: [] };
  }
}

/**
 * Check Crossref for an expression of concern on a DOI.
 *
 * Crossref records one as an `updated-by` entry of type `expression_of_concern`
 * (measured 2026-11-18: 4,475 notices carry it; recorded in
 * tests/fixtures/crossref/eoc-*.json). Before 0.3.0 this read
 * `relation['has-expression-of-concern' | 'is-expression-of-concern-for']` and a
 * `relationship` field: Crossref has no such relation type (its API rejects the
 * filter as `relation-type-not-valid`) and no such field, so the check never fired.
 * A 200 whose body has no work record is `malformed_response`, never `clean`.
 */
async function checkCrossrefForEOC(doi: string, creds?: MetadataCredentials): Promise<EocSourceOutcome> {
  try {
    const response = await crossrefGet(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
      timeout: 5000,
    }, creds);

    const data = response.data?.message;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return malformed('Crossref 200 without a work record');
    }
    // A record of another work is no answer about this one (v0.4.0 consult, Sol B1). A record is checked whatever the input's shape (0.6.0: before, a
    // non-DOI-shaped input took any record).
    if (!sameDoi(data.DOI, doi)) {
      return malformed(`Crossref record is for another DOI (${String(data.DOI).slice(0, 80)})`);
    }
    // `updated-by` is read entry by entry (an entry must be a record with a type). A concern
    // read from the readable entries is reported; with none, an unreadable entry (or a field
    // that is not a list) is no answer, never "no notices" (Sol B4; consult 2026-12-09).
    const updates = readRecords(data['updated-by'], 'type');
    // Any case, like the correction and retraction readers (final review 2026-11-20).
    const eocs = updates.records.filter((u) => u.type.toLowerCase() === 'expression_of_concern');
    if (eocs.length === 0) {
      return updates.unreadable ? malformed('Crossref updated-by has an entry that is not a readable record') : { status: 'clean' };
    }

    // Earliest notice date: a concern recorded by both the publisher and Retraction
    // Watch is one concern, raised on the first date.
    // A date that is the work's own publication stamp is not the concern's date (owner decision
    // 2026-12-20): 10.2166/ws.2023.293 carries an in-place entry dated its own 2023-11-03, while
    // its concern notice 10.2166/ws.2026.161 is dated 2026-06-20.
    const ownDates = workDays(data);
    const dates = eocs
      .map((u) => noticeDay(u.updated))
      .filter((d): d is string => !!d && !isWorkStamp(d, ownDates))
      .sort(compareNoticeDays);
    // Cleaned, and one per DOI however it is written (review round 9).
    const noticeByKey = new Map<string, string>();
    for (const u of eocs) {
      const d = typeof u.DOI === 'string' ? cleanDoiInput(u.DOI) : '';
      if (d && !sameDoi(d, doi) && !noticeByKey.has(doiIdentityKey(d))) noticeByKey.set(doiIdentityKey(d), d);
    }
    // Sorted: the order of a record's entries carries no meaning, so it must not change the
    // text (d-825ee9: eoc-two-sources.json read "retraction-watch, publisher" or the reverse).
    const notices = [...noticeByKey.values()].sort();
    // A concern that was itself withdrawn ("Withdrawn: Expression of Concern", 10.1093/ecco-jcc/jjab227,
    // which Retraction Watch lists as a concern about many posters; also 10.1016/j.orcp.2015.05.012)
    // is said to be: the notice's own record is read, one request each, for a work with a concern
    // (0.12.0; the withdrawn-correction case, d-d92542). An entry naming no notice still stands.
    const inPlace = eocs.some((u) => typeof u.DOI !== 'string' || !cleanDoiInput(u.DOI) || sameDoi(cleanDoiInput(u.DOI), doi));
    const readings = await Promise.all(notices.slice(0, 5).map((d) => noticeTitles(d, creds)));
    const withdrawn = !inPlace && notices.length > 0 && notices.length <= 5 && readings.every((r) => r.ok && r.titles.some(isWithdrawnCorrectionTitle));
    const notRead = notices.filter((_, i) => readings[i] && !readings[i].ok);
    const recordedBy = [...new Set(eocs.map((u) => u.source).filter((x): x is string => typeof x === 'string'))].sort();
    return {
      status: 'issue',
      issue: {
        type: 'expression-of-concern',
        severity: 'warning',
        code: 'EOC_DETECTED',
        description: withdrawn
          ? 'The journal issued an expression of concern for this paper and has withdrawn it'
          : 'This paper has an expression of concern from the journal',
        location: doi,
        suggestion: withdrawn ? 'Read the notice: it says the expression of concern was withdrawn' : 'Review the expression of concern and contact the authors if needed',
        metadata: {
          doi,
          journalName: Array.isArray(data['container-title']) ? data['container-title'][0] : undefined,
          dateIssued: dates[0],
          ...(withdrawn ? { withdrawn: true as const } : {}),
          details: [
            notices.length ? `notice: ${notices.join(', ')}` : '',
            recordedBy.length ? `recorded by: ${recordedBy.join(', ')}` : '',
            notRead.length ? `notice record not read: ${notRead.join(', ')}` : '',
          ].filter(Boolean).join('; ') || undefined,
          source: 'CrossRef',
        },
      },
    };
  } catch (error: any) {
    const outcome = classifyEocError(error, 'not_indexed');
    if (outcome.status === 'unavailable' && outcome.reason === 'server_error') {
      log.warn(`Error checking CrossRef for EOC on ${doi}:`, error?.message ?? error);
    }
    return outcome;
  }
}

/**
 * Check Europe PMC (which carries PubMed's comment/correction links) for an
 * expression of concern on a DOI.
 *
 * The search is scoped to the DOI field (`DOI:"..."`) and asks for `resultType=core`,
 * the only result type that includes `commentCorrectionList`. A paper with a concern
 * carries an entry of type "Expression of concern in" (the notice itself carries
 * "Expression of concern for", which is not a concern about the notice). Before
 * 0.3.0 the query was unscoped, the result type was `lite`, and the field read was
 * `commentsCorrectionsList`, so the check never fired. An empty result list is a
 * definitive "no record"; a 200 without a result list is `malformed_response`.
 */
/** A sort key for a Europe PMC hit: its PubMed id, zero-padded so it orders as a number, then its record id. */
function hitKey(article: any): string {
  const pmid = typeof article?.pmid === 'string' && /^\d{1,12}$/.test(article.pmid) ? article.pmid.padStart(12, '0') : '~';
  return `${pmid} ${String(article?.id ?? '')}`;
}

async function checkPubmedForEOC(doi: string): Promise<EocSourceOutcome> {
  try {
    const response = await axios.get('https://www.ebi.ac.uk/europepmc/webservices/rest/search', {
      params: {
        query: europePmcDoiQuery(doi),
        format: 'json',
        // More than one hit: a DOI can have several Europe PMC records (a preprint and the
        // article), and the concern may be on any (review round 3).
        pageSize: 5,
        resultType: 'core',
      },
      // `core` is slow on a record's first request: measured 2026-11-18 on six DOIs
      // not requested before, 10.8 s and 3.2 s for two of them (the `lite` search,
      // which lacks the field, took under 1.5 s). 5 s made this source time out.
      timeout: 15000,
    });
    expect200(response);

    const results = response.data?.resultList?.result;
    if (!Array.isArray(results)) return malformed('Europe PMC 200 without a result list');

    // An empty list is Europe PMC's "no record of that DOI". Hits that all name another DOI
    // are no answer about this one (before 0.5.0 they read as clean).
    // A page shorter than Europe PMC's own hitCount is no "no record" (d-03e018).
    const unread = europePmcUnreadHits(response.data, results.length);
    const short = () => malformed(`Europe PMC counts ${results.length + unread} hits, the page holds ${results.length}`);
    if (results.length === 0) return unread > 0 ? short() : { status: 'not_covered' };
    const articles = results.filter((r: any) => typeof r?.doi === 'string' && sameDoi(r.doi, doi));
    if (articles.length === 0) return malformed('Europe PMC hits name only another DOI');

    // Every hit of this DOI is read, entry by entry: a list that is not an object, or an entry
    // that is not a record with a type, is unreadable (review rounds 2 and 3).
    let unreadable = false;
    const eoc: Record<string, any>[] = [];
    let eocArticle: any = null;
    for (const article of articles) {
      const list = article.commentCorrectionList;
      if (list != null && !isJsonObject(list)) { unreadable = true; continue; }
      const raw = list?.commentCorrection;
      // Europe PMC's own absent list (null or missing) stays absent; the null rule above is Crossref's.
      const links = readRecords(raw == null ? undefined : Array.isArray(raw) ? raw : [raw], 'type');
      if (links.unreadable) unreadable = true;
      const found = links.records.filter((c) => /^expression of concern in$/i.test(c.type.trim()));
      // The hit named is the one with the lowest PubMed id, not the first returned: hit order
      // carries no meaning (d-825ee9).
      if (found.length > 0 && (!eocArticle || hitKey(article) < hitKey(eocArticle))) eocArticle = article;
      eoc.push(...found);
    }
    if (eoc.length === 0) {
      if (unreadable) return malformed('Europe PMC commentCorrection is not a readable list of records');
      return unread > 0 ? short() : { status: 'clean' };
    }
    const article = eocArticle;

    return {
      status: 'issue',
      issue: {
        type: 'expression-of-concern',
        severity: 'warning',
        code: 'EOC_PUBMED',
        description: 'PubMed records an expression of concern for this paper',
        location: article.pmid || doi,
        metadata: {
          doi,
          journalName: article.journalInfo?.journal?.title ?? article.journalTitle,
          // One notice carried by two hits is named once (round 4).
          // Sorted, like the Crossref reader: entry order carries no meaning (d-825ee9).
          details: [...new Set(eoc.map((c) => (c.id ? `notice: ${c.source ?? 'MED'} ${c.id}` : '')).filter(Boolean))].sort().join('; ') || undefined,
          source: 'PubMed',
        },
      },
    };
  } catch (error) {
    const outcome = classifyEocError(error);
    if (outcome.status === 'unavailable' && outcome.reason === 'server_error') {
      log.warn(`Error checking PubMed for EOC on ${doi}:`, (error as Error)?.message ?? error);
    }
    return outcome;
  }
}

/**
 * The sources asked, every one of which performs a real lookup. A third source, `KnownList`,
 * was listed here until 0.5.0: it performed no lookup and always answered `clean`, so it was
 * named in `sourcesChecked` without having checked anything. It is removed, not stubbed.
 */
const SOURCES: Array<{ name: string; check: (doi: string, creds?: MetadataCredentials) => Promise<EocSourceOutcome> }> = [
  { name: 'CrossRef', check: checkCrossrefForEOC },
  { name: 'PubMed', check: checkPubmedForEOC },
];

/**
 * Comprehensive expression of concern check for a reference, reporting COVERAGE
 * as well as findings.
 *
 * Prefer this over `checkReferenceForEOC` anywhere the result is shown to a user:
 * an empty `issues` array with `complete: false` is not an all-clear, and only
 * this signature can say so.
 */
export async function checkReferenceForEOCDetailed(
  reference: ReferenceInput,
  creds?: MetadataCredentials,
): Promise<EocReferenceResult> {
  return { ...(await eocForReference(reference, creds)), ...doiSkippedNote(reference) };
}

async function eocForReference(
  reference: ReferenceInput,
  creds?: MetadataCredentials,
): Promise<EocReferenceResult> {
  const written = referenceDoi(reference);

  // No DOI is not a failure to check — there is nothing to look up. `complete`
  // stays true so a bibliography of DOI-less references is not reported as
  // partially checked; the CALLER decides whether such a reference is in scope.
  // A DOI written as a doi.org link that gives none was not checked (0.6.0 review round 6).
  if (referenceDoiRejected(reference)) {
    return { issues: [], sourcesChecked: [], sourcesNotCovering: [], complete: false, sourcesUnavailable: SOURCES.map((s) => ({ source: s.name, ...NO_DOI_READ })) };
  }
  if (!written) {
    return { issues: [], sourcesChecked: [], sourcesNotCovering: [], sourcesUnavailable: [], complete: true };
  }
  // A shortDOI (`10/abc`) is expanded through doi.org first (0.6.0): a source's record could
  // otherwise be another work's. One that cannot be expanded gets no answer from any source.
  const { doi, unexpanded } = await doiForLookup(written, creds);
  if (unexpanded) {
    return {
      issues: [], sourcesChecked: [], sourcesNotCovering: [], complete: false,
      sourcesUnavailable: SOURCES.map((s) => ({ source: s.name, ...unexpanded })),
    };
  }

  const outcomes = await Promise.all(SOURCES.map(async (s) => {
    try {
      return { name: s.name, outcome: await s.check(doi, creds) };
    } catch (error) {
      // A source function should never throw — it classifies its own errors. If
      // one ever does, that is still "we did not get an answer", not "clean".
      return { name: s.name, outcome: classifyEocError(error) };
    }
  }));

  const issues: ExpressionOfConcernIssue[] = [];
  const sourcesChecked: string[] = [];
  const sourcesNotCovering: string[] = [];
  const sourcesUnavailable: EocSourceReport[] = [];

  for (const { name, outcome } of outcomes) {
    if (outcome.status === 'unavailable') {
      sourcesUnavailable.push({ source: name, reason: outcome.reason, detail: outcome.detail });
      continue;
    }
    if (outcome.status === 'not_covered') {
      sourcesNotCovering.push(name);
      continue;
    }
    sourcesChecked.push(name);
    if (outcome.status === 'issue') issues.push(outcome.issue);
  }

  return {
    issues,
    sourcesChecked,
    sourcesNotCovering,
    sourcesUnavailable,
    complete: sourcesUnavailable.length === 0,
  };
}

/**
 * Comprehensive expression of concern check for a reference.
 *
 * Back-compatible signature: returns findings only. It CANNOT distinguish "no
 * expression of concern" from "no source answered" — that is the whole reason
 * `checkReferenceForEOCDetailed` exists. Use this only where coverage genuinely
 * does not matter.
 */
export async function checkReferenceForEOC(
  reference: ReferenceInput,
  creds?: MetadataCredentials,
): Promise<ExpressionOfConcernIssue[]> {
  return (await checkReferenceForEOCDetailed(reference, creds)).issues;
}

/**
 * Get severity counts for summary
 */
export function getSeverityCounts(issues: ExpressionOfConcernIssue[]): {
  errors: number;
  warnings: number;
} {
  return {
    errors: issues.filter(i => i.severity === 'error').length,
    warnings: issues.filter(i => i.severity === 'warning').length,
  };
}
