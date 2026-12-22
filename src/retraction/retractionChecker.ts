/**
 * Retraction Detection Service
 * Checks whether a paper has been retracted, withdrawn or removed, using
 * Crossref (and, optionally, the OpenRetractions index).
 *
 * ## "Not retracted" and "could not check" are different answers (2026-09-10)
 *
 * `checkRetraction` returned `{ isRetracted: false }` for a Crossref **429 or
 * timeout** as well as for a genuine clean answer, and callers read the boolean
 * bare. So a rate-limit storm printed a clean bibliography over references
 * nobody had successfully looked up — a retraction check that silently passes
 * when it did not run, on a tool whose whole purpose is that check.
 *
 * This is the SAME defect v0.1.2 already fixed one directory away, for
 * Expression of Concern (see expressionOfConcernService.ts). The remedy is the
 * idiom EOC already uses, so the two paths read alike: a per-source outcome, a
 * `checked` flag, and a `checkRetractionDetailed` that names which sources
 * answered. The v0.1.2 CHANGELOG records **81 Crossref 429s in a single real
 * SciMeto run**, so this failure mode is measured, not hypothetical.
 *
 * ## v0.1.3 read a field Crossref does not serve
 *
 * v0.1.3 shipped those coverage flags over detection code that could never
 * fire. It read `message.update`; the field Crossref serves is
 * `message['updated-by']`. Its test hard-coded the fictional field, so the
 * suite was green over dead code. Measured through the compiled library against
 * the live API on 2026-09-12, v0.1.3 got **four of six** test DOIs wrong and
 * reported `complete: true` on every one — two retracted papers called clean,
 * and two healthy works called retracted.
 *
 * The fixtures are now verbatim recorded Crossref bodies
 * (`tests/fixtures/crossref/`). A synthetic fixture cannot tell you the rule is
 * wrong, only that your fixture is.
 *
 * ## What counts as "do not cite this normally"
 *
 * Crossref's `updated-by` carries several update types, and a first pass at
 * v0.1.4 matched only `retraction`. A three-model review then found — and the
 * following was reproduced through the compiled library against live Crossref
 * on 2026-09-12 — that this reports genuinely pulled papers as clean:
 *
 *   | DOI | `updated-by` types | matched `retraction` only |
 *   |---|---|---|
 *   | 10.1002/14651858.cd009522 (Cochrane) | `withdrawal` | reported CLEAN |
 *   | 10.1016/j.crad.2024.02.007 | `withdrawal`, `erratum` | reported CLEAN |
 *   | 10.1016/j.asr.2025.03.045 (Elsevier) | `erratum`, `removal` | reported CLEAN |
 *
 * So detection covers `retraction`, `partial_retraction`, `removal` and
 * `withdrawal`. `isRetracted` means **"this work has been pulled and must not
 * be cited as an ordinary reference"** — one flag, so a consumer that reads only
 * the boolean cannot silently drop a withdrawal.
 *
 * **`retractionType` says which it actually was, and `retractionReason` names it
 * in words.** Reporting a withdrawn preprint as "retracted" is its own false
 * claim about a real paper: `10.31234/osf.io/etvnm_v1` is a PsyArXiv preprint
 * titled simply "WITHDRAWN", and OSF preprints are routinely withdrawn because
 * the work was published elsewhere, not because of misconduct. Anything
 * rendering this to a reader must use `retractionType`, not the word
 * "retracted".
 *
 * Among entries of the selected type the EARLIEST usable date is taken. A date that is the
 * work's OWN publication date to the day is not a notice date: `10.1007/s11277-021-09072-0`
 * carries a publisher `retraction` entry dated 2021-09-11 (its publication date) and a
 * Retraction Watch record dated 2022-12-06, and the publisher's page says it was retracted on
 * 6 December 2022. Selection is by severity, never by array position —
 * `10.33552/ojdoh.2018.01.000503` lists `partial_retraction` before `retraction`,
 * and the first pass reported the weaker one.
 *
 * ## `update-to` points the other way — do not read it as a retraction
 *
 * The LaCour retraction notice (10.1126/science.aac6638) carries `update-to`
 * naming the paper it retracts, and no `updated-by`. So `update-to` on a work
 * means "this work retracts something else". Reading it as evidence about the
 * queried DOI would invert the relation and report every retraction notice as a
 * retracted paper.
 *
 * ## A Crossref 404 is NOT a clean bill of health
 *
 * OpenRetractions is a retraction index: a 404 there means "this DOI is not
 * retracted". Crossref is a bibliographic register: a 404 there means "this is
 * not a Crossref work", which says nothing at all about retraction. Treating
 * both alike reported DataCite/Zenodo DOIs and mistyped DOIs as checked cleans
 * — reproduced on `10.5281/zenodo.3242591` and on LaCour's DOI with one
 * character appended. A Crossref 404 is now `not_indexed`, an unavailable
 * source.
 *
 * ## Why OpenRetractions is off by default
 *
 * `api.openretractions.com` does not serve its API. Measured 2026-09-12: `EAI_AGAIN`
 * on both `api.openretractions.com` and `openretractions.com`, while
 * `api.crossref.org` resolved on the same call. Re-measured 2026-11-22: the name
 * resolves again (13.248.169.48, 76.223.54.146), but to a parked domain: HTTP 200
 * with an HTML redirect to `/lander`, and HTTPS fails the TLS handshake. Under the strict completeness
 * rule below, leaving it in the default source list would mark **every** lookup
 * incomplete forever — an alarm that fires on every reference tells a reader
 * nothing, and would drown the genuine Crossref failures it exists to surface.
 *
 * Crossref's `updated-by` entries carry `source: "retraction-watch"`, so
 * Crossref relays the same data OpenRetractions was built on. The source is not
 * deleted — pass `sources` to re-enable it if the host returns — and
 * `sourcesChecked` records which sources actually produced each answer, so the
 * substitution is never silent.
 *
 * **Known limit, stated rather than implied:** Crossref detection can only find
 * what a publisher has deposited. On five well-known retractions chosen
 * independently of Crossref's own update filter (Mehra 2020, STAP, Stapel 2011,
 * Séralini 2012, Hwang 2005) `updated-by` carried the retraction 5/5 and a
 * capitalised title marker only 3/5. But `10.1109/icaccs60874.2024.10717184`
 * is retracted with an EMPTY `updated-by`, caught only by its title. Coverage is
 * good, not total, and no single signal suffices — which is why the title
 * fallback stays. (`10.3892/ol.2018.7943`, once listed here, is the retraction
 * NOTICE for 10.3892/ol.2017.7467; from 0.11.0 it reads clean, see
 * `isNoticeForAnotherWork`.)
 */

import axios from 'axios';
import { crossrefGet } from '../http/crossref.js';
import type { MetadataCredentials } from '../http/credentials.js';
import {
  cleanDoiInput, DOI_SHAPE, doiIdentityKey, foldForMatch, formatDateParts, formatRawDateParts, isCalendarDate,
  normalizeIssn, PAGE_ENDING, splitDoiFragment,
} from '../util/normalize.js';
import { isShortFormDoi } from '../doi/doiShape.js';
import { doiForLookup, doiResolverLink } from '../doi/shortDoi.js';
import { DEFAULT_POLITE_EMAIL } from '../http/credentials.js';
import { log } from '../util/log.js';
import { codeFault, isCrossrefOwnMiss, isJsonObject } from '../util/unavailable.js';
import { decodeEntities } from '../util/entities.js';
import { isWithdrawnCorrectionTitle, recordIsNotice } from '../util/notices.js';

export type RetractionUnavailableReason =
  | 'rate_limited'
  /** A fault in this library or its setup, never the network (0.7.0). */
  | 'internal_error'
  | 'timeout'
  | 'server_error'
  /** Any other status, or a 404 that is not the source answering (0.7.0: was server_error). */
  | 'http_error'
  /** A 200 whose body is not this source's answer about this DOI (0.7.0: was server_error). */
  | 'malformed_response'
  | 'network'
  /** The source has no record of this DOI at all, so it could not answer. */
  | 'not_indexed'
  /**
   * The DOI given is not DOI-shaped (empty, or not `10.<digits>/<suffix>` /
   * `10/<token>`). Nothing was asked: an empty DOI used to reach Crossref as
   * `/works/`, which answers 200 with a LIST of works, and read as a clean.
   */
  | 'invalid_doi';

/**
 * The answers a retraction check can give, as one field.
 *
 * - `flagged` — a source reports the work retracted, withdrawn or removed.
 * - `clean` — every source asked actually answered, and none flags it.
 * - `could_not_check` — no flag, and at least one source did not answer (or none
 *   was asked, or the DOI was not DOI-shaped). This is NOT a clean.
 * - `disputed` (0.13.0) — the sources disagree: every retraction entry Crossref lists only
 *   withdraws a correction of the work, and PubMed marks the work itself retracted. Neither a
 *   clean nor a confirmed retraction; see `withdrawnCorrections` and `pubmedCheck`.
 *
 * Derived from `isRetracted`, `checked` and `pubmedCheck`, never computed separately, so it
 * can never disagree with the fields it summarises.
 */
export type RetractionVerdict = 'clean' | 'flagged' | 'could_not_check' | 'disputed';

/**
 * When the retraction happened relative to the CITING paper's publication.
 *
 * - `before_citing` — the work was already retracted when the citing paper was
 *   published.
 * - `after_citing` — the citing paper was published before the retraction.
 *
 * This is publication ORDER only. It says nothing about what the citing authors knew: a
 * citation can be written before a retraction and published after it, and a paper can be
 * under an expression of concern before it is retracted.
 * - `unknown` — one of the two dates is missing, unparseable, or the two fall in
 *   the same period at the precision available (see `unknownReason`).
 */
export type RetractionTiming = 'before_citing' | 'after_citing' | 'unknown';

export type RetractionTimingUnknownReason =
  /** The caller supplied neither `citing.publishedDate` nor `citing.doi`. */
  | 'no_citing_date'
  /** The citing DOI was looked up on Crossref and gave no usable date. */
  | 'citing_date_unavailable'
  /** The retraction has no date (e.g. found only by a title marker). */
  | 'no_retraction_date'
  /** The source gave a retraction date this library cannot read. */
  | 'unparseable_retraction_date'
  /**
   * Both dates fall in the same year (or month, or day) at the precision the
   * sources give, so the order cannot be told: `2019` vs `2019-10-08`, or the
   * same day.
   */
  | 'same_period';

/** Where the citing paper's publication date came from. Never a guess. */
export type CitingDateSource = 'caller' | 'crossref';

export interface RetractionTimingInfo {
  timing: RetractionTiming;
  /** The retraction date compared (the same value as `RetractionInfo.retractionDate`). */
  retractionDate?: string;
  /** The citing paper's publication date compared, as given or as Crossref holds it. */
  citingPublishedDate?: string;
  /** `caller` = `citing.publishedDate`; `crossref` = looked up from `citing.doi`. */
  citingDateSource?: CitingDateSource;
  /**
   * Which Crossref field the citing date came from: `published` (Crossref's
   * earliest of print and online), else `issued`.
   */
  citingDateField?: 'published' | 'issued';
  /** Set exactly when `timing` is `unknown`. */
  unknownReason?: RetractionTimingUnknownReason;
  /** For `citing_date_unavailable`: why the citing lookup gave no date. */
  detail?: string;
}

/**
 * Whether a retracted work was replaced by a corrected version ("retract and
 * replace", "retracted and republished").
 *
 * - `replaced` — a source says so (see `evidence`).
 * - `not_recorded` — every replacement lookup answered and none says so.
 *   **This is not "not replaced".** Measured 2026-11-18: Crossref Labs returned
 *   an EMPTY Retraction Watch block for 10.1093/carcin/bgs140, whose own title
 *   reads "RETRACTED AND REPLACED"; and the Crossref `updated-by` entry of every
 *   retract-and-replace case probed is a plain `retraction` with no reason.
 *   From 0.11.0 an empty Labs answer is `unknown` / `source_incomplete` when Crossref's
 *   `updated-by` names a Retraction Watch record Labs does not hold (Labs is out of date:
 *   3 of 24 Retraction Watch retractions sampled 2026-12-19 had an empty Labs block, each
 *   recorded in 2026, and so does bgs140). Labs is still read because it alone serves the Retraction Watch REASON
 *   ("Retract and Replace") and notes; Crossref's main record carries neither.
 * - `unknown` — no source says so and a lookup failed, returned a body it could
 *   not read, or was turned off (`unknownReason`).
 */
export type RetractionReplacementStatus = 'replaced' | 'not_recorded' | 'unknown';

/** Which recorded field established a replacement. */
export type RetractionReplacementEvidence =
  /** Crossref `relation['is-replaced-by']` naming another DOI. */
  | 'crossref_is_replaced_by'
  /** The work's own Crossref title starts "RETRACTED AND REPLACED" (seen on Oxford University Press records). */
  | 'title_marker'
  /** The retraction notice's Crossref title starts "Retraction and replacement of" (or "Notice of Retraction and Replacement", or "Retraction and Republication"). */
  | 'notice_title'
  /**
   * The Retraction Watch record served by Crossref Labs
   * (`api.labs.crossref.org`, block `cr-labs-updates`) gives the reason
   * "Retract and Replace". Crossref labels that block's keys unstable.
   */
  | 'retraction_watch_reason'
  /**
   * 0.11.0: PubMed's own record links the reported `replacementDOI` to this work: the new
   * record's `UpdateOf` / `RepublishedFrom`, or this record's `RepublishedIn` (NCBI E-utilities).
   * Only a candidate that a Crossref title search (a same-title later work in the same journal)
   * or a single uncued Retraction Watch note DOI proposed is checked this way.
   */
  | 'pubmed_reverse_link';

export type RetractionReplacementUnknownReason =
  /**
   * No lookup was made: `options.checkReplacement` was `false`, or (0.11.0) Crossref was not
   * among `sources`, so there was no Crossref record to start from (`detail` says which).
   */
  | 'not_requested'
  /** A lookup failed (`detail` names which and why). */
  | 'lookup_failed'
  /** A lookup answered with a body this library cannot read (`detail`). */
  | 'malformed_response'
  /**
   * 0.11.0: Crossref Labs answered without the Retraction Watch record that Crossref's own
   * `updated-by` names (Labs is out of date), so its silence is no "not replaced".
   */
  | 'source_incomplete';

export interface RetractionReplacementInfo {
  status: RetractionReplacementStatus;
  /**
   * The replacement version's DOI, when a source names one: `is-replaced-by`, a DOI the
   * Retraction Watch notes name after a replacement cue that Crossref confirms is a work, or
   * (0.11.0) a candidate PubMed links to this work (`pubmed_reverse_link`). Omitted whenever
   * that is not one DOI, including when a cued note DOI cannot be resolved; `status` stays
   * `replaced` and `detail` then says why.
   */
  replacementDOI?: string;
  /** Every signal that said "replaced" (empty unless `status` is `replaced`). */
  evidence: RetractionReplacementEvidence[];
  /** Set exactly when `status` is `unknown`. */
  unknownReason?: RetractionReplacementUnknownReason;
  /**
   * For `unknown`: which lookup failed and why. For `replaced` without a `replacementDOI`
   * (0.11.0): why none was established when a lookup failed or a cued note DOI did not resolve,
   * so a failure never reads as "no replacement DOI".
   */
  detail?: string;
}

/** The citing paper, for the before/after comparison. Both fields are optional. */
export interface CitingPaperInput {
  /**
   * The citing paper's publication date: `YYYY`, `YYYY-MM` or `YYYY-MM-DD`
   * (an ISO date-time is read by its date part). Takes precedence over `doi`.
   * An unreadable value throws a `RangeError` — a caller's typo is not
   * silently turned into "unknown".
   */
  publishedDate?: string;
  /** The citing paper's DOI. Its Crossref record supplies the date. */
  doi?: string;
}

/** The sources this module knows how to consult. */
export type RetractionSourceName = 'openretractions' | 'crossref';

/**
 * Which kind of withdrawal from the literature this is.
 *
 * All four set `isRetracted`, because all four mean "do not cite this as an
 * ordinary reference". They are NOT interchangeable in prose: a withdrawn
 * preprint is not a retracted paper, and telling an author otherwise is a false
 * claim about their bibliography.
 */
export type RetractionUpdateType =
  | 'retraction'
  | 'partial_retraction'
  | 'removal'
  | 'withdrawal';

/** Most severe first. Selection uses this order, never array position. */
const UPDATE_TYPES_BY_SEVERITY: readonly RetractionUpdateType[] = [
  'retraction',
  'removal',
  'partial_retraction',
  'withdrawal',
];

/** Human wording for each type, used when the record carries no label. */
const UPDATE_TYPE_WORDING: Record<RetractionUpdateType, string> = {
  retraction: 'Retracted',
  removal: 'Removed',
  partial_retraction: 'Partially retracted',
  withdrawal: 'Withdrawn',
};

/** A source that can answer: the ones a caller may ask for, and PubMed, asked only about a possible dispute (0.13.0). */
export type RetractionAnswerSource = RetractionSourceName | 'pubmed';

export interface RetractionSourceUnavailable {
  source: RetractionAnswerSource;
  reason: RetractionUnavailableReason;
  detail?: string;
}

/**
 * Sources consulted when the caller does not say otherwise.
 *
 * OpenRetractions is deliberately absent — see the note at the top of this file.
 * Pass `{ sources: ['openretractions', 'crossref'] }` to consult it anyway.
 */
export const DEFAULT_RETRACTION_SOURCES: readonly RetractionSourceName[] = ['crossref'];

export interface RetractionCheckOptions {
  /**
   * Crossref polite-pool identity. Without it the shared client falls back to
   * `DEFAULT_POLITE_EMAIL`, so a consumer's own `CROSSREF_EMAIL` never reaches
   * Crossref and the request is attributed to the library rather than to the
   * caller. Mirrors `validateDOI(doi, creds)`.
   */
  creds?: MetadataCredentials;
  /** Which sources to consult. Defaults to {@link DEFAULT_RETRACTION_SOURCES}. */
  sources?: readonly RetractionSourceName[];
  /**
   * The citing paper. When given, every flagged result carries `timing`
   * (`before_citing` / `after_citing` / `unknown`). The citing DOI is looked up
   * only when a reference is actually flagged, and once per batch in
   * {@link checkMultipleRetractions}.
   */
  citing?: CitingPaperInput;
  /**
   * Look up whether a flagged work was retracted AND REPLACED (default true).
   * Costs extra requests for FLAGGED references only: the retraction notice's
   * Crossref record, the Crossref Labs Retraction Watch record and, when its
   * notes name a DOI, that DOI. From 0.11.0, a work found replaced with no
   * replacement DOI named also costs one Crossref title search and, when it
   * proposes a candidate, at most two PubMed (NCBI E-utilities) requests.
   * `false` leaves `replacement.status` as `unknown` / `not_requested`.
   */
  checkReplacement?: boolean;
}

export interface RetractionInfo {
  /**
   * The work has been pulled from the literature and must not be cited as an
   * ordinary reference. Covers retraction, partial retraction, removal and
   * withdrawal — read {@link RetractionInfo.retractionType} before calling it
   * "retracted" in anything a person reads.
   */
  isRetracted: boolean;
  /** Which kind it was. Undefined when `isRetracted` is false. */
  retractionType?: RetractionUpdateType;
  /**
   * True only when every source consulted actually answered, and at least one
   * did. **Read this before trusting `isRetracted === false`**: false +
   * `checked: false` means "we never got an answer", which is not the same
   * claim as "this paper is not retracted".
   */
  checked: boolean;
  /**
   * Sources that answered — the only basis for a "not retracted" claim, and the
   * record of which source actually produced this result.
   */
  sourcesChecked: RetractionAnswerSource[];
  /** Every source that could not be reached, and why. Empty when all answered. */
  sourcesUnavailable: RetractionSourceUnavailable[];
  /**
   * `clean`, `flagged`, `could_not_check` or `disputed` — the one field a renderer should
   * switch on. See {@link RetractionVerdict}.
   */
  verdict: RetractionVerdict;
  retractionDate?: string;
  retractionReason?: string;
  retractionNoticeUrl?: string;
  originalPaperDOI?: string;
  source?: RetractionSourceName;
  /**
   * Before or after the citing paper. Present on every flagged result (as
   * `unknown` / `no_citing_date` when no citing paper was given); absent when
   * not flagged.
   */
  timing?: RetractionTimingInfo;
  /** Retracted and replaced by a new version? Present on every flagged result. */
  replacement?: RetractionReplacementInfo;
  /**
   * 0.12.0: notices that Crossref deposits as a retraction or withdrawal of this work but whose own
   * title says a CORRECTION of it was withdrawn ("WITHDRAWN: Corrigendum to ..."). They do not make
   * the work retracted; each is named here so a report can say so. Present on any verdict; absent
   * when there is none.
   */
  withdrawnCorrections?: WithdrawnCorrection[];
  /**
   * 0.12.0: the notices naming this work whose own record could not be read, with why. The deposit
   * is then taken as it stands (`isRetracted: true`), unchecked. Absent when all were read.
   */
  noticesNotRead?: string[];
  /**
   * 0.13.0: what PubMed says of the work. Asked (at most two requests) only when `withdrawnCorrections` are
   * the only retraction entries Crossref lists, so absent on every other result.
   */
  pubmedCheck?: PubmedRetractionCheck;
}

/** PubMed's own word on a work whose only Crossref entry is a withdrawn correction (0.13.0). */
export interface PubmedRetractionCheck {
  /**
   * `marked_retracted`: the verdict is `disputed`. `not_marked`: PubMed holds the work, unmarked.
   * `no_record`: PubMed does not hold it, which says nothing. `could_not_check`: PubMed did not
   * answer, so `checked` is false.
   */
  status: 'marked_retracted' | 'not_marked' | 'no_record' | 'could_not_check';
  pmid?: string;
  /** The notice PubMed names for the retraction; often the withdrawn correction itself. */
  noticeDOI?: string;
  noticePMID?: string;
  /** Why PubMed gave no answer. */
  detail?: string;
}

/** A withdrawn correction deposited as a retraction of the corrected work (0.12.0). */
export interface WithdrawnCorrection {
  /** The notice's DOI. */
  noticeDOI: string;
  /** The notice's own title, which says what was withdrawn. */
  title: string;
  /** The type it was deposited with. */
  depositedAs: RetractionUpdateType;
  /** Who lists it so: `publisher`, `retraction-watch`, or both, as Crossref serves them. */
  sources: string[];
}

/**
 * Classify a thrown request error into "the source answered 'no'" versus
 * "the source never answered".
 *
 * **A 404 means different things to the two sources**, which is why this takes
 * the source name. OpenRetractions is a retraction index, so a 404 is a real
 * answer: this DOI is not retracted. Crossref is a bibliographic register, so a
 * 404 only means the DOI is not a Crossref work — a DataCite or Zenodo DOI, or
 * a typo — and carries no information about retraction at all.
 */
function classifyRequestFailure(
  source: RetractionAnswerSource,
  error: any,
  doi?: string,
): RetractionSourceUnavailable | null {
  const status = error?.response?.status;
  if (status === 404 && source === 'pubmed') return { source, reason: 'http_error', detail: '404' };
  if (status === 404) {
    // answered: not in this index -- but only when the 404 is the API's own JSON
    // answer; a parked or misrouted host's HTML 404 is no answer (v0.3.0 review 12).
    if (source === 'openretractions') {
      const body = error?.response?.data;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return { source, reason: 'http_error', detail: '404 without a JSON body' };
      }
      // Only a body that answers about a work is the API's "not in this index": one with a
      // boolean `retracted` or naming a DOI. A gateway's own JSON 404 ({"message": "Route not
      // found"}, {"statusCode": 404, "message": "Not Found"}) is about the route: no answer
      // (v0.4.0 consult, Sol D1; generic bodies: consult 2026-12-09).
      // Review round 2: the answer is "not retracted" only. A 404 that says `retracted: true`
      // contradicts itself, one without `retracted: false` (a route 404 that echoes the DOI)
      // says nothing, and one naming another DOI is about another work: none is an answer.
      if (body.retracted !== false) {
        const said = [body.message, body.error].filter((x) => typeof x === 'string').join(' ');
        return { source, reason: 'http_error', detail: `404 that does not answer "not retracted": ${said.slice(0, 80)}` };
      }
      if (body.doi !== undefined && body.doi !== null && (typeof body.doi !== 'string' || !doi || !sameDoiLoose(body.doi, doi))) {
        return { source, reason: 'http_error', detail: `404 about another DOI (${String(body.doi).slice(0, 80)})` };
      }
      return null;
    }
    // Crossref's own miss is the text "Resource not found."; a gateway's route miss
    // ({"message-type": "route-not-found"}) or a bodiless 404 is no answer (d-7f4447).
    if (!isCrossrefOwnMiss(error?.response?.data)) return { source, reason: 'http_error', detail: '404 that is not Crossref answering' };
    return { source, reason: 'not_indexed', detail: '404' };
  }
  if (status === 429) return { source, reason: 'rate_limited', detail: '429' };
  if (typeof status === 'number' && status >= 500) {
    return { source, reason: 'server_error', detail: String(status) };
  }
  // Any other status (400, 401, 403, a 206 from expect200): the source answered and refused.
  // Before 0.7.0 it fell through to `network`.
  if (typeof status === 'number') return { source, reason: 'http_error', detail: String(status) };
  const fault = codeFault(error);
  if (fault) return { source, reason: 'internal_error', detail: fault };
  const code = error?.code;
  if (code === 'ECONNABORTED' || /timeout/i.test(String(error?.message ?? ''))) {
    return { source, reason: 'timeout' };
  }
  return { source, reason: 'network', detail: code ?? error?.message };
}

// OpenRetractions API (free, open source). Off by default — see the file header.
const OPEN_RETRACTIONS_API = 'https://api.openretractions.com/doi';

/**
 * Publisher markers on a title, as the delimited label they actually are.
 *
 * The rule that separates a marker from ordinary words: a marker is either
 * ALL-CAPS, bracketed, or immediately followed by a colon or dash. Plain
 * sentence-case "Retracted" followed by more words is a healthy paper *about*
 * retraction — a Crossref search returned 8 of 8 such papers, including
 * "Retracted Publications in Indian Science: Reasons and Institutions" — and an
 * earlier `title.includes('retract')` flagged every one of them. That is the
 * literature a meta-science bibliography is full of.
 *
 * Measured the other way too: `10.1109/icaccs60874.2024.10717184` ("Retracted:
 * Faux Reality Detector") is genuinely retracted with an EMPTY `updated-by`, as
 * are the bracketed "[RETRACTED] ..." protocols.io records, so dropping the
 * title-case and bracketed forms loses real retractions.
 */
/**
 * 0.11.0 (d-314226), measured on 3,000 Crossref titles sampled 2026-12-19:
 * - A separator is `:` `：` `–` `—`, or an ASCII `-` followed by a space ("Retracted - not
 *   presented", 10.1016/j.ijrobp.2026.04.040); a hyphen joined to the next word
 *   ("Retracted-article prevalence") is a compound word, not a marker.
 * - A bracketed or parenthesised marker may carry "article": "(Retracted)", "[Retracted Article]".
 * - The capitals form is a marker only when what follows is not more capitals prose: the end of
 *   the title, punctuation or a non-Latin script, "ARTICLE"/"CHAPTER"/"PAPER", or a word with a
 *   lower-case letter ("RETRACTED Warped Product ...", 10.46793/kgjmat2105.721m). An all-caps
 *   title ABOUT retraction ("RETRACTED PUBLICATIONS IN INDIAN SCIENCE: ...") is not one. No
 *   capitals stamp followed by a capitals word without a separator was found in the sample.
 */
const MARKER_SEP = String.raw`(?:[:：–—]|-(?=\s|$))`;
const CAPS_MARKER_END = String.raw`(?:\s+(?:ARTICLE|CHAPTER|PAPER))?(?=\s*$|\s*[^\sA-Za-z0-9]|\s+\S*[a-z])`;
const markerPatterns = (word: string, caps: string): RegExp[] => [
  new RegExp(String.raw`^\s*[\[(]\s*${word}(?:\s+article)?\s*[\])]`, 'i'),
  new RegExp(String.raw`^\s*${word}(?:\s+article)?\s*${MARKER_SEP}`, 'i'),
  new RegExp(String.raw`^\s*${caps}${CAPS_MARKER_END}`),
  // The whole title is the word, in any case ("Retracted", 10.52783/cienceng.v11i1.164;
  // "Withdrawn", Elsevier meeting abstracts such as 10.1016/j.ijrobp.2018.07.1143, none with an
  // update relation): the work's content was taken down (owner decision 2026-12-19).
  new RegExp(String.raw`^\s*${word}(?:\s+article)?\s*[.!]?\s*$`, 'i'),
];
const TITLE_MARKERS: ReadonlyArray<readonly [RegExp, RetractionUpdateType]> = [
  ...markerPatterns('retracted', 'RETRACTED').map((re) => [re, 'retraction'] as const),
  ...markerPatterns('removed', 'REMOVED').map((re) => [re, 'removal'] as const),
  ...markerPatterns('withdrawn', 'WITHDRAWN').map((re) => [re, 'withdrawal'] as const),
];

/**
 * Crossref update types that are not a withdrawal from the literature. An entry of one of these
 * types is never read as a retraction by its label (0.11.0, d-8fafc2: type `correction` labelled
 * "Correction to Retraction Policy" was flagged). Measured 2026-12-19 on 3,000 correction,
 * erratum and expression-of-concern notices: every label matched its type; none mentioned
 * retraction.
 */
const NON_RETRACTION_UPDATE_TYPES = new Set([
  'addendum', 'clarification', 'correction', 'corrigendum', 'erratum', 'expression_of_concern',
  'new_edition', 'new_version',
]);

/** The update type an `updated-by` entry represents, or null if it is not one. */
function entryUpdateType(entry: any): RetractionUpdateType | null {
  const type = typeof entry?.type === 'string' ? entry.type.toLowerCase() : '';
  const match = UPDATE_TYPES_BY_SEVERITY.find((t) => t === type);
  if (match) return match;
  if (NON_RETRACTION_UPDATE_TYPES.has(type.trim())) return null;
  // Some deposits carry an unrecognised type with a telling label. A label (or
  // type) containing "retrac" is a retraction unless its type already said
  // otherwise. "retrac", not "retract": a full scan of the 81,667 Crossref
  // retraction notices (2026-11-18) found a publisher deposit typed and
  // labelled "retracion" (10.4048/jbc.2018.21.1.102).
  const label = typeof entry?.label === 'string' ? entry.label.toLowerCase() : '';
  if (label.includes('retrac') || type.includes('retrac')) {
    return label.includes('partial') ? 'partial_retraction' : 'retraction';
  }
  return null;
}

/** Crossref dates the relation with `updated`; older/derived records use `date`. */
/**
 * A relation's date as `YYYY[-MM[-DD]]`, zero-padded like every other date the
 * library returns (before 0.4.0 it was `parts.join('-')`, "2019-10-8"). A date
 * that is not a real calendar date (month 13) is still returned, padded, so the
 * caller sees what was deposited and the timing says it could not be read;
 * date-parts with no year ([[null]]) give undefined.
 */
function relationDate(relation: any): string | undefined {
  // A real calendar date first (date-parts of `updated`, then of `date`), then the day of a
  // real `date-time` (same order), and only then the deposit as written, so an impossible
  // deposit ([[2020, 2, 30]]) no longer hides a readable date-time (review round 3). A notice
  // dated only by `date-time` is dated by its day (consult 2026-12-09; [[null]]: round 2).
  const fields = [relation?.updated, relation?.date];
  for (const f of fields) {
    const parts = f?.['date-parts']?.[0];
    const valid = Array.isArray(parts) ? datePartsToString({ 'date-parts': [parts] }) : null;
    if (valid && valid.length < 10) {
      // Parts giving only the year or month yield to the same field's date-time when its day
      // lies inside them (0.7.0, d-afd1d7; the rule noticeDay follows).
      const dt = f?.['date-time'];
      const day = typeof dt === 'string' && /T\d/u.test(dt) ? parsePartialDate(dt) : null;
      const dayText = day && day.d !== undefined ? formatPartialDate(day) : undefined;
      if (dayText && dayText.startsWith(`${valid}-`)) return dayText;
    }
    if (valid) return valid;
  }
  for (const f of fields) {
    const dt = f?.['date-time'];
    const day = typeof dt === 'string' ? parsePartialDate(dt) : null;
    if (day) return formatPartialDate(day);
  }
  const raw = relation?.updated?.['date-parts']?.[0] ?? relation?.date?.['date-parts']?.[0];
  return Array.isArray(raw) ? formatRawDateParts(raw) : undefined;
}

/**
 * A relation's `date-time` as an instant, only when it is a real calendar date-time:
 * Date.parse rolls '2020-02-30' over to March 1, so it alone is no check (review round 2).
 */
function relationInstant(relation: any): number {
  // Only a date-time with a time part, on the notice's own day (relationDate at day precision):
  // a fallback date-time from another field must not order a notice its date-parts already date
  // (round 4). A month- or year-dated notice has no instant: giving it one (round 5) made the
  // order cyclic, so the deposit order chose the notice (round 6).
  const own = relationDate(relation);
  for (const f of [relation?.updated, relation?.date]) {
    const ts = f?.['date-time'];
    if (typeof ts !== 'string') continue;
    const day = parsePartialDate(ts);
    if (day && day.d !== undefined && /T\d/u.test(ts) && formatPartialDate(day) === own) return Date.parse(ts);
  }
  return NaN;
}

/**
 * Order two notices by date, earliest first, at the precision both carry. A year-only notice
 * is not "January 1": it sorts after every notice dated inside its year, and a notice known to
 * the day comes before a coarser one ending the same day (before 0.5.0 the year-only one sorted
 * first as Jan 1, v0.4.0 consult). Exact date-times on one day are compared as instants, before
 * an untimed notice of that day; a notice with no readable date sorts last.
 *
 * One sort key, compared field by field, so the order is total and the deposit order never
 * chooses the notice. Pairwise rules (instants for some pairs, periods for others) formed
 * cycles: a < b by time, b < c by day, c < a by precision (review round 6).
 */
function compareRelationDates(a: any, b: any, workDoi?: unknown): number {
  const ka = relationOrderKey(a, workDoi);
  const kb = relationOrderKey(b, workDoi);
  for (let i = 0; i < 3; i += 1) {
    const x = ka[i] as number;
    const y = kb[i] as number;
    if (x !== y) return x < y ? -1 : 1;
  }
  return ka[3] < kb[3] ? -1 : ka[3] > kb[3] ? 1 : 0;
}

/**
 * Sortable form of a relation's date: the last day of the period its date names (so a coarser
 * date sorts after the finer dates inside it), then its precision (day first), then its exact
 * instant if it has one, then its notice DOI (a fixed tie-break), where an entry with no DOI or
 * naming the work itself comes after one with a notice DOI: winning the tie, it left the
 * report with no notice link (review round 7).
 */
function relationOrderKey(relation: any, workDoi?: unknown): [number, number, number, string] {
  const p = parsePartialDate(relationDate(relation));
  const raw = typeof relation?.DOI === 'string' ? relation.DOI.trim() : '';
  const linkable = raw !== '' && !(typeof workDoi === 'string' && sameDoiLoose(raw, workDoi));
  const doi = `${linkable ? 0 : 1}${raw.toLowerCase()}`;
  if (!p) return [Infinity, 3, Infinity, doi];
  const end = p.d !== undefined ? Date.UTC(p.y, (p.m ?? 1) - 1, p.d)
    : p.m !== undefined ? Date.UTC(p.y, p.m, 0) : Date.UTC(p.y, 12, 0);
  const rank = p.d !== undefined ? 0 : p.m !== undefined ? 1 : 2;
  const instant = relationInstant(relation);
  return [end, rank, Number.isFinite(instant) ? instant : Infinity, doi];
}

/**
 * Pick the notice that decides the verdict from a work's `updated-by` list.
 *
 * A retracted paper commonly carries several notices — Wakefield 1998 has a 2004
 * correction and the 2010 retraction; `10.33552/ojdoh.2018.01.000503` lists
 * twelve including both `partial_retraction` and `retraction`. Taking the first
 * array entry reported whichever the publisher happened to deposit first, which
 * understated the severity. Selection is by severity, then by earliest date.
 */
function findRetractionRelation(
  message: any
): { relation: any; type: RetractionUpdateType; dateUsable: boolean } | null {
  const updatedBy = message?.['updated-by'];
  if (!Array.isArray(updatedBy)) return null;

  const workDates = workDatesOf(message);
  const candidates = updatedBy
    .map((entry) => ({
      relation: entry,
      type: entryUpdateType(entry),
      dateUsable: isNoticeDateUsable(entry, workDates, isInPlaceEntry(entry, message?.DOI)),
    }))
    .filter(
      (c): c is { relation: any; type: RetractionUpdateType; dateUsable: boolean } => c.type !== null
    );
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const bySeverity =
      UPDATE_TYPES_BY_SEVERITY.indexOf(a.type) - UPDATE_TYPES_BY_SEVERITY.indexOf(b.type);
    if (bySeverity !== 0) return bySeverity;
    if (a.dateUsable !== b.dateUsable) return a.dateUsable ? -1 : 1;
    return compareRelationDates(a.relation, b.relation, message?.DOI);
  });
  return candidates[0];
}

/** The work's own dates (`published`, `published-online`, `published-print`, `issued`) at any precision. */
function workDatesOf(message: any): PartialDate[] {
  return (['published', 'published-online', 'published-print', 'issued'] as const)
    .map((f) => parsePartialDate(datePartsToString(message?.[f])))
    .filter((d): d is PartialDate => !!d);
}

/** An entry that names no notice of its own: no DOI, or the work's own DOI (an in-place deposit). */
function isInPlaceEntry(relation: any, workDoi: unknown): boolean {
  const raw = typeof relation?.DOI === 'string' ? relation.DOI.trim() : '';
  return !raw || !cleanDoiInput(raw) || (typeof workDoi === 'string' && sameDoiLoose(raw, workDoi));
}

/**
 * Can an `updated-by` entry's date be a notice date? Not when it is one of the work's own
 * publication dates (`published`, `published-online`, `published-print`, `issued`), which a
 * publisher that retracts in place deposits on its entry. An unusable date is dropped (absent,
 * never wrong); a usable sibling of the same type still dates the notice. The rules, by the
 * precision of the work's date:
 * - **Day:** the same day. Measured: 10.1007/s11277-021-09072-0 (published 2021-09-11, retracted
 *   2022-12-06 per the publisher's page) has a publisher `retraction` entry dated 2021-09-11. An
 *   EARLIER date is kept: `published` can be a print date later than the online one, and a real
 *   notice can precede it. A same-day withdrawal also loses its date.
 * - **Month only:** day 1 of that month (v0.11.0, d-1b1787: 10.1016/j.jobcr.2020.10.013, issued
 *   2020-10, entry 2020-10-01, notice 2021-09-20 per PubMed; 10.1016/j.chest.2024.06.1296, a
 *   removal stamped 2024-10-01 whose notice is 10.1016/j.chest.2025.11.008, issued 2025-10). When
 *   the month is the finest date the work has, an in-place entry (no notice DOI of its own) dated
 *   any day of that month is also the stamp: Elsevier stamps the issue's cover date (10.1016/j.scitotenv.2019.134867, issued 2020-01, entry 2020-01-15, Retraction
 *   Watch 2024-12-16; 10.1016/j.ijhydene.2022.07.152, issued 2023-06, entry 2023-06-30, Retraction
 *   Watch 2026-10-09). A same-month in-place withdrawal loses its date with them.
 * - **Year only:** January 1 of that year (10.1016/j.mspro.2014.07.133, issued 2014, publisher
 *   entry 2014-01-01, Retraction Watch 2018-03-01).
 * A date at a coarser precision than the work's (2022 against 2022-03-01) is kept: it may be later.
 */
function isNoticeDateUsable(relation: any, workDates: PartialDate[], inPlace: boolean): boolean {
  return !isWorkOwnDate(parsePartialDate(relationDate(relation)), workDates, inPlace);
}

/** Is a day-precise notice date one of the work's own dates, by the rules of `isNoticeDateUsable`? */
function isWorkOwnDate(own: PartialDate | null, workDates: PartialDate[], inPlace: boolean): boolean {
  if (!own || own.d === undefined) return false;
  // Any day of the month only when the month is all the work is dated to: a work with a day-precise
  // date (online) and a month-only print date is retracted inside its print month for real
  // (10.1007/s11277-021-09072-0: print 2022-12, Retraction Watch 2022-12-06, the publisher's page agrees).
  const monthIsFinest = inPlace && !workDates.some((w) => w.d !== undefined);
  return workDates.some((w) => {
    if (w.y !== own.y) return false;
    if (w.m === undefined) return own.m === 1 && own.d === 1;
    if (w.m !== own.m) return false;
    if (w.d === undefined) return own.d === 1 || monthIsFinest;
    return w.d === own.d;
  });
}

/**
 * Is this record a retraction NOTICE for another work? Its `update-to` names another DOI with a
 * retraction-like type, and none names the work itself (an in-place retraction, as Springer and
 * Elsevier deposit, names the work). Such a notice's title often repeats the marker of the paper
 * it retracts: 10.3892/ol.2018.7943 "[Retracted] Pediatric sarcomas (Review)" retracts
 * 10.3892/ol.2017.7467, and Hindawi notices are titled "Retracted: <original title>"
 * (10.1155/2014/942352). Before 0.11.0 the title fallback flagged the notice itself (d-314226).
 * A corrigendum stamped "RETRACTED:" has an `erratum` update-to, so it is not one.
 */
function isNoticeForAnotherWork(message: any): boolean {
  const updateTo = message?.['update-to'];
  if (!Array.isArray(updateTo)) return false;
  const own = typeof message?.DOI === 'string' ? message.DOI : '';
  const retractive = updateTo.filter((u) => isJsonObject(u) && entryUpdateType(u) !== null && typeof u.DOI === 'string' && cleanDoiInput(u.DOI));
  if (retractive.some((u) => own && sameDoiLoose(u.DOI, own))) return false;
  return retractive.length > 0;
}

/** The marker a title carries, if any; none on a retraction notice for another work. */
function findTitleMarker(message: any): RetractionUpdateType | null {
  if (isNoticeForAnotherWork(message)) return null;
  const titles: unknown[] = Array.isArray(message?.title) ? message.title : [];
  for (const title of titles) {
    if (typeof title !== 'string') continue;
    for (const [pattern, type] of TITLE_MARKERS) {
      if (pattern.test(title)) return type;
    }
    // A retracted-and-replaced title is a retraction marker too (same forms the replacement reader takes).
    // Not the full-stop form: "Retracted and replaced. A study of ..." can be a healthy title,
    // and TITLE_MARKERS take no full stop either. The replacement reader, which reads only
    // already-flagged works, keeps it.
    if (REPLACED_TITLE_MARKERS.some((re) => re !== REPLACED_FULL_STOP_MARKER && re.test(title))) {
      return 'retraction';
    }
  }
  return null;
}

// ---------------------------------------------------------------- three verdicts

/** The verdict, derived from the fields it summarises and nothing else. */
function verdictOf(isRetracted: boolean, checked: boolean, pubmed?: PubmedRetractionCheck): RetractionVerdict {
  if (isRetracted) return 'flagged';
  if (pubmed?.status === 'marked_retracted') return 'disputed';
  return checked ? 'clean' : 'could_not_check';
}

/**
 * Is this a Crossref single-work body we can read an answer from?
 *
 * `crossrefResponse.data?.message ?? {}` used to turn an empty 200, an HTML
 * error page, or a LIST response (what `/works/` answers for an empty DOI) into
 * an empty record — no `updated-by`, no title marker — and so into a checked
 * clean. A work record always carries its `DOI` as a string.
 */
function isWorkRecord(message: unknown): message is Record<string, any> {
  return (
    !!message &&
    typeof message === 'object' &&
    !Array.isArray(message) &&
    typeof (message as any).DOI === 'string'
  );
}

/** DOI-shaped: `10.<digits>/<suffix>` or the short form `10/<token>`. */
/**
 * A work record that is the record OF `doi`. A 200 carrying another work's record (Sol B1,
 * v0.4.0 consult) is no answer about this DOI. A shortDOI cannot be compared (Crossref answers
 * with the full DOI), so only the record shape is checked for one.
 */
function isWorkRecordFor(message: unknown, doi: string): message is Record<string, any> {
  if (!isWorkRecord(message)) return false;
  // A shortDOI cannot be compared with the full DOI on the record, so no record is known to be
  // its work (review round 2: before, any work record was accepted for one).
  if (isShortFormDoi(doi)) return false;
  // Whatever the input's shape, and only a string DOI (0.6.0: before, a non-DOI-shaped input took
  // any record, and a DOI held in a list was read through String()).
  return typeof message.DOI === 'string' && sameDoiLoose(message.DOI, doi);
}

/** The shared DOI shape (`DOI_SHAPE`) or a shortDOI: one reader for the whole library. */
function isDoiShaped(doi: string): boolean {
  return DOI_SHAPE.test(doi) || isShortFormDoi(doi);
}

// ---------------------------------------------------------------- timing

interface PartialDate {
  y: number;
  m?: number;
  d?: number;
}

function validPartialDate(y: number, m?: number, d?: number): PartialDate | null {
  // The shared calendar check (0.7.0, d-4dcd8d: this was a copy of it).
  if (!isCalendarDate(y, m, d)) return null;
  return m === undefined ? { y } : d === undefined ? { y, m } : { y, m, d };
}

/**
 * Read `YYYY`, `YYYY-MM`, `YYYY-MM-DD` (unpadded parts allowed, as
 * `date-parts.join('-')` produces `2019-10-8`), or an ISO date-time by its date
 * part. Anything else is null — never a best guess.
 */
function parsePartialDate(value: unknown): PartialDate | null {
  if (typeof value !== 'string') return null;
  // The time part of a date-time is read only to be valid (00-23 hours, 00-59 minutes and
  // seconds, a real offset) and is then dropped: before 0.5.0 any digits, colons and dots
  // ("T99:99") were accepted (Sonnet D1).
  // A time part only after a full date: '2024-03T12:30Z' is not a date (consult 2026-12-09).
  const m = /^\s*(\d{4})(?:-(\d{1,2})(?:-(\d{1,2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?)?)?\s*$/.exec(
    value
  );
  if (!m) return null;
  return validPartialDate(
    Number(m[1]),
    m[2] === undefined ? undefined : Number(m[2]),
    m[3] === undefined ? undefined : Number(m[3])
  );
}

/** Crossref `date-parts` → `YYYY[-MM[-DD]]`, or null when it is not a real date. */
function datePartsToString(field: any): string | null {
  // The shared reader (0.7.0, d-4dcd8d): a day with no month ([[2022, null, 42]]) is no date
  // (Sol D3), and digit-text parts read as numbers, as everywhere else.
  return formatDateParts(field?.['date-parts']?.[0]) ?? null;
}

/**
 * A source's date string in the one returned form when it can be read
 * ("2019-1-5" -> "2019-01-05"); kept as given when it cannot, so the caller
 * sees what the source said and `timing` says it could not be read.
 */
function sameFormatDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const d = parsePartialDate(value);
  return d ? formatPartialDate(d) : value;
}

/** The one writer of a validated date: the shared `formatDateParts`. */
function formatPartialDate(d: PartialDate): string {
  return formatDateParts([d.y, d.m, d.d].filter((n) => n !== undefined)) as string;
}

/**
 * Order two partial dates at the precision BOTH carry. `2019` vs `2019-10-08`
 * cannot be ordered, and neither can the same day: a retraction notice and a
 * citing paper out on the same date say nothing about which came first.
 */
function comparePartialDates(a: PartialDate, b: PartialDate): -1 | 1 | 'same_period' {
  if (a.y !== b.y) return a.y < b.y ? -1 : 1;
  if (a.m === undefined || b.m === undefined) return 'same_period';
  if (a.m !== b.m) return a.m < b.m ? -1 : 1;
  if (a.d === undefined || b.d === undefined) return 'same_period';
  if (a.d !== b.d) return a.d < b.d ? -1 : 1;
  return 'same_period';
}

/** The citing paper's date as resolved once, from the caller or from Crossref. */
export interface CitingPublicationDate {
  /** `YYYY[-MM[-DD]]`, or absent when none could be had. */
  date?: string;
  source?: CitingDateSource;
  field?: 'published' | 'issued';
  /** Why there is no date, when there is none. */
  unavailable?: { reason: RetractionUnavailableReason | 'no_date'; detail?: string };
}

/**
 * The citing paper's publication date from its Crossref record: `published`
 * (Crossref's earliest of print and online), else `issued`. Never inferred from
 * anything else — no date in either field is reported as no date.
 */
export async function resolveCitingPublicationDate(
  citingDOI: string,
  creds?: MetadataCredentials
): Promise<CitingPublicationDate> {
  // The same reader as the cited DOI: one input shape, one cleaner; a shortDOI is expanded
  // through doi.org first (0.6.0).
  const looked = await doiForLookup(cleanDoiInput(citingDOI), creds);
  if (looked.unexpanded) return { unavailable: looked.unexpanded };
  const clean = looked.doi;
  if (!isDoiShaped(clean)) {
    return { unavailable: { reason: 'invalid_doi', detail: clean.slice(0, 80) } };
  }
  try {
    const res = await crossrefGet(
      `https://api.crossref.org/works/${encodeURIComponent(clean)}`,
      { timeout: 5000 },
      creds
    );
    const message = res?.data?.message;
    if (res?.status !== 200 || !isWorkRecordFor(message, clean)) {
      return {
        unavailable: {
          reason: res?.status === 200 ? 'malformed_response' : 'http_error',
          detail: res?.status === 200 ? '200 without a work record of this DOI' : String(res?.status),
        },
      };
    }
    for (const field of ['published', 'issued'] as const) {
      const date = datePartsToString(message[field]);
      if (date) return { date, source: 'crossref', field };
      // `published`, else `issued` means ABSENT, not unreadable: a deposited `published` that is
      // no calendar date (month 13) says nothing about whether `issued` is right.
      if (message[field] !== undefined && message[field] !== null) {
        return { unavailable: { reason: 'no_date', detail: `${field} is not a readable date` } };
      }
    }
    return { unavailable: { reason: 'no_date' } };
  } catch (error: any) {
    const u = classifyRequestFailure('crossref', error);
    return { unavailable: { reason: u?.reason ?? 'network', detail: u?.detail } };
  }
}

/** Validate a caller-supplied citing date, throwing on a value this cannot read. */
function callerCitingDate(publishedDate: string): CitingPublicationDate {
  const parsed = parsePartialDate(publishedDate);
  if (!parsed) {
    throw new RangeError(
      `citing.publishedDate must be YYYY, YYYY-MM or YYYY-MM-DD; got ${JSON.stringify(publishedDate)}`
    );
  }
  // Written in the one returned form ("2012-05", never "2012-5" or a cut
  // date-time), read from the parsed parts, never through `Date`.
  return { date: formatPartialDate(parsed), source: 'caller' };
}

type CitingResolver = () => Promise<CitingPublicationDate | null>;

/**
 * A once-only resolver for the citing date. Validates a caller date eagerly (so
 * a typo throws before any lookup), and looks a citing DOI up only when first
 * asked — i.e. only once something is actually flagged.
 */
function makeCitingResolver(
  citing: CitingPaperInput | undefined,
  creds?: MetadataCredentials
): CitingResolver {
  if (!citing || (citing.publishedDate == null && citing.doi == null)) {
    return async () => null;
  }
  if (citing.publishedDate != null) {
    const fixed = callerCitingDate(citing.publishedDate);
    return async () => fixed;
  }
  let pending: Promise<CitingPublicationDate> | undefined;
  const doi = citing.doi as string;
  // A transient failure (rate limit, timeout, network, 5xx) is not kept: the next flagged
  // reference asks again (0.11.0, Sonnet r3 7: one 429 lost the date for the whole batch).
  // Calls already waiting on the failed lookup share its answer.
  const transient = new Set(['rate_limited', 'timeout', 'network', 'server_error']);
  return () =>
    (pending ??= resolveCitingPublicationDate(doi, creds).then((r) => {
      if (r.unavailable && transient.has(r.unavailable.reason)) pending = undefined;
      return r;
    }));
}

/**
 * Compare a retraction date with the citing paper's date. Exported so a
 * consumer holding a stored result can recompute timing without a lookup.
 */
export function compareRetractionTiming(
  retractionDate: string | undefined,
  citing: CitingPublicationDate | null
): RetractionTimingInfo {
  const base: RetractionTimingInfo = {
    timing: 'unknown',
    retractionDate,
    citingPublishedDate: citing?.date,
    citingDateSource: citing?.source,
    citingDateField: citing?.field,
  };
  if (!citing) return { ...base, unknownReason: 'no_citing_date' };
  if (!citing.date) {
    const u = citing.unavailable;
    return {
      ...base,
      unknownReason: 'citing_date_unavailable',
      detail: u ? [u.reason, u.detail].filter(Boolean).join(': ') : undefined,
    };
  }
  if (!retractionDate) return { ...base, unknownReason: 'no_retraction_date' };
  const r = parsePartialDate(retractionDate);
  if (!r) return { ...base, unknownReason: 'unparseable_retraction_date' };
  const c = parsePartialDate(citing.date);
  if (!c) return { ...base, unknownReason: 'citing_date_unavailable', detail: 'unparseable' };
  const order = comparePartialDates(r, c);
  if (order === 'same_period') return { ...base, unknownReason: 'same_period' };
  return { ...base, timing: order < 0 ? 'before_citing' : 'after_citing' };
}

/**
 * A date for a sentence a person reads: zero-padded ("2010-02-06"), never the
 * unpadded form ("2010-2-6") a caller-built `RetractionTimingInfo` or an
 * OpenRetractions date may carry. A value it cannot read is shown as given.
 */
function displayDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const d = parsePartialDate(value);
  return d ? formatPartialDate(d) : value;
}

const TYPE_PARTICIPLE: Record<RetractionUpdateType, string> = {
  retraction: 'retracted',
  partial_retraction: 'partially retracted',
  removal: 'removed',
  withdrawal: 'withdrawn',
};

/**
 * One plain sentence a renderer can show, which never blurs the difference between a paper
 * already retracted when the citing paper was published and one retracted later. It states
 * publication order only, never what the citing authors knew.
 */
export function describeRetractionTiming(
  timing: RetractionTimingInfo,
  retractionType: RetractionUpdateType = 'retraction'
): string {
  const was = TYPE_PARTICIPLE[retractionType] ?? 'retracted';
  const retracted = displayDate(timing.retractionDate);
  const cited = displayDate(timing.citingPublishedDate);
  const on = retracted ? ` on ${retracted}` : '';
  const citing = cited
    ? `the citing paper was published (${cited})`
    : 'the citing paper was published';
  switch (timing.timing) {
    case 'before_citing':
      return `This work was ${was}${on}, before ${citing}: it was already ${was} when the citing paper was published.`;
    case 'after_citing':
      return `This work was ${was}${on}, after ${citing}: when the citing paper was published it had not yet been ${was}.`;
    default: {
      const why: Record<RetractionTimingUnknownReason, string> = {
        no_citing_date: 'no publication date for the citing paper was given',
        citing_date_unavailable: "the citing paper's publication date could not be found",
        no_retraction_date: `no ${was === 'retracted' ? 'retraction' : 'notice'} date is recorded`,
        unparseable_retraction_date: 'the recorded date could not be read',
        same_period: 'the two dates fall in the same period at the precision recorded',
      };
      const reason = timing.unknownReason ? why[timing.unknownReason] : 'a date is missing';
      return `This work was ${was}${on}; whether that was before or after ${citing} is unknown: ${reason}.`;
    }
  }
}

// ---------------------------------------------------------------- replacement

const CROSSREF_LABS_API = 'https://api.labs.crossref.org/works';

/**
 * "RETRACTED AND REPLACED: …" on the work itself (measured on OUP records). Bracketed, or
 * followed by a separator, in any case. A title that only starts with the words ("Retracted
 * and replaced articles in medicine: a review") is a paper ABOUT retraction, not a marker.
 * "and" or "&"; "replaced" or "republished"; a [bracketed] or (parenthesised) marker;
 * separators : ： – — and a full stop (no ASCII hyphen, see below).
 */
const REPLACED_PHRASE = String.raw`retracted\s+(?:and|&)\s+(?:replaced|republished)`;
const REPLACED_FULL_STOP_MARKER = new RegExp(String.raw`^\s*${REPLACED_PHRASE}\s*\.`, 'i');
// 0.11.0 (owner decision 2026-12-19): no ASCII hyphen as a separator here (0 of 33 real
// markers use one; "Retracted and republished - how often?" is a title ABOUT retraction), and
// no capitals form without a separator: a scan of 25,386 Crossref works found 23 capitals
// markers, every one with a separator, and none that only the capitals form matched.
const REPLACED_TITLE_MARKERS: ReadonlyArray<RegExp> = [
  new RegExp(String.raw`^\s*[[(]\s*${REPLACED_PHRASE}\s*[\])]`, 'i'),
  new RegExp(String.raw`^\s*${REPLACED_PHRASE}\s*[:：–—]`, 'i'),
  REPLACED_FULL_STOP_MARKER,
];
/**
 * The retraction notice's own title: "Retraction and replacement of: …" (OUP notices), JAMA's
 * "Notice of Retraction and Replacement: …", and NEJM's "Retraction and Republication: …"
 * (10.1056/nejmc1806491, the PREDIMED notice). "and" or "&".
 */
// 0.11.0: "Re-publication" is read too (Sol 14), and the words must end the phrase: "of", a
// separator or the end, so "Retraction and replacement policy" is no notice title (d-e79f6a).
// The phrase in capitals needs the same ending (owner decision 2026-12-19: 4,414 Crossref
// retraction notices of five publishers held 36 such notice titles, none in capitals).
const REPLACEMENT_NOTICE_TITLE_FORMS: ReadonlyArray<RegExp> = [
  /^\s*(?:notice\s+of\s+)?retraction\s+(?:and|&)\s+(?:replacement|re-?publication)(?=\s*(?:of\b|[:：\-–—.]|$))/i,
];
const REPLACEMENT_NOTICE_TITLE = { test: (t: string) => REPLACEMENT_NOTICE_TITLE_FORMS.some((re) => re.test(t)) };

/** One DOI key for the whole library (`doiIdentityKey`): before 0.5.0 this was its own copy. */
const doiKey = (x: string) => doiIdentityKey(x);
const sameDoiLoose = (a: string, b: string) => doiKey(a) === doiKey(b);

function titlesOf(message: any): string[] {
  return Array.isArray(message?.title)
    ? message.title.filter((t: unknown): t is string => typeof t === 'string')
    : [];
}

/**
 * Does a Retraction Watch reason say "Retract and Replace"? Matched on the
 * suffix: Crossref Labs serves every reason with its first character cut off
 * ("etract and Replace", "rror in Analyses", measured 2026-11-18), and the
 * Retraction Watch CSV prefixes them with "+".
 */
function isRetractAndReplaceReason(reason: unknown): boolean {
  // The whole controlled value, not its suffix: "Do not Retract and Replace" is not it (0.11.0, d-e79f6a).
  return typeof reason === 'string' && /^\+?\s*r?etract\s+and\s+replace$/i.test(reason.trim());
}

/**
 * The DOIs in a Retraction Watch note, one group per DOI written in the note: the full match
 * first, then the form without a trailing publisher article id. `cued` says the DOI follows a
 * replacement cue ("see instead", "replaced by", "republished as", ...), skipping a URL prefix.
 */
// 0.11.0: a cue may name the work it points to ("replaced by the article X", "replaced by the
// corrected article at X", d-42399a) and say where it is ("the replacement is available at X", Sol 15).
const REPLACEMENT_CUE =
  /(?:see\s+instead|instead\s+see|replaced(?:\s+(?:by|with))?|replacement(?:\s+(?:article|version|paper))?|republished(?:\s+(?:as|in|at))?|republication|new\s+version|corrected\s+version)(?:\s+(?:the|a|an|this))?(?:\s+(?:new|corrected|revised|updated|replacement))?(?:\s+(?:article|paper|version|manuscript|study|publication))?\s*(?:(?:is\s+)?(?:available\s+)?(?:at|here|in)|is)?\s*[:\-–—]?\s*$/i;
/**
 * "not replaced by X", "no replacement: X", "not fully replaced by X": a cue that says the
 * opposite. Only within the cue's own clause: "Not replaced in PubMed, but replaced by X" is a
 * cue (0.11.0, Sonnet r3 6; Sol 15 for the adverb).
 */
const NEGATED_CUE =
  /\b(?:not|never|no)\s+(?:[a-z]+\s+){0,2}?(?:replaced|republished|replacement)\b[^.;,]*$/i;

/**
 * The forms a DOI copied from a link into a note is looked up as, in order; each next form is
 * tried only when Crossref answers that the previous one is not a Crossref work (404), so a
 * registered DOI that really ends in "/full", "#..." or "v2" is found as written first.
 * First the library's DOI cleaner (it drops a `?key=value` query such as "?redirectedFrom=fulltext"
 * and trailing slashes), then, one after another: a `#...` fragment ("#ref-CR1"), a page ending
 * ("/full", "/abstract", "/pdf", PAGE_ENDING), a bioRxiv / medRxiv version ("v1", "v2", 10.1101
 * only) and a publisher article id (".../doi/10.1093/jeb/voae082/7733482"). Measured 2026-12-19
 * on 114 Retraction Watch note DOIs: 6 kept such a tail and every one resolved once it was cut
 * (record 60623: 10.1210/clinem/dgae847/7953127?redirectedFrom=fulltext).
 */
function noteDoiForms(written: string): string[] {
  const first = cleanDoiInput(written) || written;
  const forms = [first];
  const cuts: Array<(d: string) => string> = [
    (d) => splitDoiFragment(d).base,
    (d) => d.replace(PAGE_ENDING, ''),
    (d) => (/^10\.1101\//.test(d) ? d.replace(/(\d)v\d{1,2}$/, '$1') : d),
    (d) => d.replace(/\/\d+$/, ''),
  ];
  let d = first;
  for (const cut of cuts) {
    const next = cut(d).replace(/\/+$/, '');
    if (next !== d && DOI_SHAPE.test(next)) {
      forms.push(next);
      d = next;
    }
  }
  return forms;
}

function doiCandidatesFromNotes(notes: unknown): Array<{ forms: string[]; cued: boolean }> {
  if (typeof notes !== 'string') return [];
  const out: Array<{ forms: string[]; cued: boolean }> = [];
  // What introduces a DOI itself: a URL prefix, "doi:", "doi.org/", an opening bracket or quote.
  const introducer = /(?:(?:https?:\/\/|www\.)\S*|(?:dx\.)?doi\.org\/|\bdoi\s*:?\s*|[<("'\[])+$/i;
  let prevEnd = -1;
  let prevCued = false;
  // Registrant as in the shared DOI_SHAPE (3 to 9 digits, dotted subprefixes); Crossref still
  // confirms each candidate. A SICI DOI holds < > and ; ("...79:1<188::aid-cncr29>3.0.co;2-#"), so
  // it is read whole first, up to its check character (0.12.0, d-a97dd9: it was cut at '<').
  for (const m of notes.matchAll(/\b10\.\d{3,9}(?:\.\d+)*\/(?:[^\s"<>,;]*<[^\s"<>]+>[^\s"<>,;]*?co;2-[0-9a-z#]|[^\s"<>,;]+)/gi)) {
    const start = m.index ?? 0;
    // Trailing sentence punctuation is not part of the DOI ("Replaced by 10.1/x: corrected
    // analysis"; 0.11.0, Sonnet r3 6: before, only . ) ] were cut and the lookup 404ed).
    const full = m[0].replace(/[.)\]:!?'’]+$/u, '');
    const forms = noteDoiForms(full);
    const before = notes.slice(0, start).replace(introducer, '');
    // "Replaced by A and B": B, joined to a cued A by "and", ",", "&" or "or", is cued too,
    // so the note names two replacements and gives none.
    const joined =
      prevEnd >= 0 &&
      // A closing quote or bracket after A may come before the "and" (0.11.0, Sol 15).
      /^[\s,"'”’)\]]*(?:and|&|or)?[\s,]*$/iu.test(notes.slice(prevEnd, start).replace(introducer, ''));
    const cued: boolean = (joined && prevCued) || (REPLACEMENT_CUE.test(before) && !NEGATED_CUE.test(before));
    out.push({ forms, cued });
    prevEnd = start + m[0].length;
    prevCued = cued;
  }
  return out;
}

type LookupFailure = {
  ok: false;
  reason: 'lookup_failed' | 'malformed_response' | 'source_incomplete';
  detail: string;
  /** Crossref answered 404: the DOI is not a Crossref work (an answer, not a failure to look). */
  notIndexed?: boolean;
};
type Lookup<T> = { ok: true; value: T } | LookupFailure;

async function getWork(written: string, creds?: MetadataCredentials): Promise<Lookup<any>> {
  // A shortDOI (`10/abcd`) is no Crossref DOI: doi.org expands it first (0.12.0, d-990b6e).
  let doi = written;
  if (isShortFormDoi(written)) {
    const e = await doiForLookup(written, creds);
    if (e.unexpanded) return { ok: false, reason: 'lookup_failed', detail: `shortDOI ${written} not expanded: ${e.unexpanded.reason}` };
    doi = e.doi;
  }
  try {
    const res = await crossrefGet(
      `https://api.crossref.org/works/${encodeURIComponent(doi)}`,
      { timeout: 5000 },
      creds
    );
    const message = res?.data?.message;
    if (res?.status !== 200 || !isWorkRecordFor(message, doi)) {
      return { ok: false, reason: 'malformed_response', detail: `crossref ${doi}` };
    }
    return { ok: true, value: message };
  } catch (error: any) {
    const u = classifyRequestFailure('crossref', error);
    return {
      ok: false,
      reason: 'lookup_failed',
      detail: `crossref ${doi}: ${u?.reason ?? 'network'}`,
      ...(u?.reason === 'not_indexed' ? { notIndexed: true } : {}),
    };
  }
}

/** The Crossref records of a work's notices, each read once per check. */
type NoticeRecords = Map<string, Promise<Lookup<any>>>;
function readNotice(doi: string, notices: NoticeRecords, creds?: MetadataCredentials): Promise<Lookup<any>> {
  const key = doiKey(doi);
  let record = notices.get(key);
  if (!record) notices.set(key, (record = getWork(doi, creds)));
  return record;
}

/**
 * The work's record without the retraction entries that only say a correction of it was withdrawn
 * (0.12.0, d-d92542). Elsevier deposits "WITHDRAWN: Corrigendum to <article>" with a `withdrawal`
 * or `retraction` update naming the article, so the article read as retracted (10.1016/j.toxrep.2021.04.002).
 * Measured 2026-12-22: of 40 plain articles so named by the publisher alone, PubMed marks 19 as not
 * retracted, holds no single record of 20, and marks 1 through that same notice. A Retraction Watch
 * entry naming the same notice repeats the deposit (PubMed marks none of the 3 such works it holds,
 * and one such notice reads "This Corrigendum has been withdrawn at the request of the authors",
 * 10.1016/j.jtbi.2012.02.001). An entry naming another notice, or the work itself, still counts, as
 * does a marker on the work's own title. A work that is itself a notice is left as deposited.
 */
async function withoutWithdrawnCorrections(
  message: any,
  notices: NoticeRecords,
  creds?: MetadataCredentials
): Promise<{ message: any; withdrawn: WithdrawnCorrection[]; notRead: string[] }> {
  const entries: any[] = message['updated-by'] ?? [];
  const none = { message, withdrawn: [], notRead: [] };
  if (recordIsNotice(message)) return none;
  const withdrawn = new Map<string, WithdrawnCorrection>();
  const notRead = new Set<string>();
  const kept: any[] = [];
  for (const entry of entries) {
    const type = entryUpdateType(entry);
    const doi = type !== null && !isInPlaceEntry(entry, message.DOI) ? cleanDoiInput(entry.DOI) : '';
    if (type === null || !doi || !(DOI_SHAPE.test(doi) || isShortFormDoi(doi))) {
      kept.push(entry);
      continue;
    }
    const notice = await readNotice(doi, notices, creds);
    if (!notice.ok) notRead.add(notice.detail);
    const title = notice.ok ? titlesOf(notice.value).find((t) => isWithdrawnCorrectionTitle(t)) : undefined;
    if (title === undefined) {
      kept.push(entry);
      continue;
    }
    const known = withdrawn.get(doiKey(doi));
    const source = typeof entry.source === 'string' ? entry.source.toLowerCase() : '';
    if (known) {
      if (source && !known.sources.includes(source)) known.sources.push(source);
      if (UPDATE_TYPES_BY_SEVERITY.indexOf(type) < UPDATE_TYPES_BY_SEVERITY.indexOf(known.depositedAs)) known.depositedAs = type;
    } else withdrawn.set(doiKey(doi), { noticeDOI: doi, title, depositedAs: type, sources: source ? [source] : [] });
  }
  return { message: withdrawn.size > 0 ? { ...message, 'updated-by': kept } : message, withdrawn: [...withdrawn.values()], notRead: [...notRead] };
}

/**
 * The Retraction Watch records Crossref Labs holds for a DOI. An absent or
 * empty `cr-labs-updates` (Labs serves `{}`) is an answer: no record. Any
 * other shape is `malformed_response`, never "no record". A list is read record by record
 * (0.11.0, d-39f164: one unreadable record no longer hides a readable one); `unreadable` counts
 * the records that could not be read.
 */
async function getLabsUpdates(
  doi: string,
  creds?: MetadataCredentials
): Promise<Lookup<{ records: any[]; unreadable: number }>> {
  const mailto = encodeURIComponent(creds?.crossrefEmail || DEFAULT_POLITE_EMAIL);
  try {
    const res = await crossrefGet(
      `${CROSSREF_LABS_API}/${encodeURIComponent(doi)}?mailto=${mailto}`,
      { timeout: 10000 },
      creds
    );
    const message = res?.data?.message;
    if (res?.status !== 200 || !isWorkRecordFor(message, doi)) {
      return { ok: false, reason: 'malformed_response', detail: 'crossref-labs' };
    }
    const block = message['cr-labs-updates'];
    if (block === undefined || block === null) return { ok: true, value: { records: [], unreadable: 0 } };
    if (Array.isArray(block)) {
      const readable = block.filter(
        (u) =>
          u && typeof u === 'object' && !Array.isArray(u) && Array.isArray(u.reasons) &&
          u.reasons.every((r: unknown) => typeof r === 'string')
      );
      if (readable.length > 0 || block.length === 0) {
        return { ok: true, value: { records: readable, unreadable: block.length - readable.length } };
      }
      return { ok: false, reason: 'malformed_response', detail: 'crossref-labs: unreadable record' };
    }
    if (typeof block === 'object' && Object.keys(block).length === 0) return { ok: true, value: { records: [], unreadable: 0 } };
    return { ok: false, reason: 'malformed_response', detail: 'crossref-labs: unreadable block' };
  } catch (error: any) {
    const u = classifyRequestFailure('crossref', error);
    return { ok: false, reason: 'lookup_failed', detail: `crossref-labs: ${u?.reason ?? 'network'}` };
  }
}

/**
 * A Labs record asserted by Retraction Watch: `asserted-by` is its ROR id (005b4k264), or the
 * `about.source` text names it. Labs also serves publisher (Crossmark) records, which say
 * nothing about Retraction Watch's reasons (10.3892/ol.2018.7943, read 2026-12-19).
 */
function isRetractionWatchRecord(u: any): boolean {
  const by = typeof u?.['asserted-by'] === 'string' ? u['asserted-by'] : '';
  const about = typeof u?.about?.source === 'string' ? u.about.source : '';
  return /005b4k264/i.test(by) || /retraction\s+watch/i.test(about);
}

// ------------------------------------------------- replacement discovery and PubMed confirmation

const PUBMED_EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
/** How many works the one Crossref title search reads (8 of 12 replacements found at 5 without the journal filter, 2026-12-19). */
const TITLE_SEARCH_ROWS = 5;
/**
 * PubMed comment/correction types that link a new record to the one it replaces, and back.
 * "RetractedandRepublishedFrom/In" is PubMed's own retract-and-replace link (read 2026-12-19 on
 * 10.7326/ANNALS-26-02144 and 10.1016/S2468-2667(26)00149-0); "UpdateOf" is the seed's
 * (10.1093/carcin/bgaf066 names 10.1093/carcin/bgs140).
 */
const PUBMED_NEW_VERSION_OF = new Set(['UpdateOf', 'RepublishedFrom', 'RetractedandRepublishedFrom']);
const PUBMED_REPUBLISHED_IN = new Set(['RepublishedIn', 'RetractedandRepublishedIn']);
/** At most this many DOI forms go into the one PubMed search. */
const MAX_PUBMED_DOI_TERMS = 12;

/** A title without a leading retraction marker ("RETRACTED AND REPLACED: x" -> "x"). */
function titleWithoutMarker(title: string): string {
  const rest = title
    .replace(
      new RegExp(String.raw`^\s*[[(]?\s*(?:retracted|withdrawn|removed)(?:\s+(?:and|&)\s+(?:replaced|republished))?(?:\s+article)?\s*[\])]?\s*[:：\-–—.]?\s*`, 'i'),
      ''
    )
    .trim();
  return rest || title.trim();
}

function issnsOf(message: any): Set<string> {
  const raw: unknown[] = Array.isArray(message?.ISSN) ? message.ISSN : [];
  return new Set(raw.map((x) => normalizeIssn(typeof x === 'string' ? x : null)).filter((x): x is string => !!x));
}

function issuedOf(message: any): PartialDate | null {
  for (const field of ['issued', 'published', 'published-print', 'published-online']) {
    const d = parsePartialDate(datePartsToString(message?.[field]) ?? undefined);
    if (d) return d;
  }
  return null;
}

/**
 * A work from the title search that could be the replacement: not the work itself or one of its
 * notices, not a notice or a marked (retracted) work, the same title as the original without its
 * marker, the same journal (an ISSN in common, else the same journal title), and dated after it.
 */
function isSameTitleLaterWork(cand: any, original: any, exclude: string[]): boolean {
  if (!isWorkRecord(cand) || typeof cand.DOI !== 'string' || !DOI_SHAPE.test(cleanDoiInput(cand.DOI))) return false;
  if (exclude.some((x) => sameDoiLoose(cand.DOI, x))) return false;
  if (Array.isArray(cand['update-to']) && cand['update-to'].length > 0) return false;
  const candTitles = titlesOf(cand);
  if (candTitles.some((t) => REPLACEMENT_NOTICE_TITLE.test(t) || TITLE_MARKERS.some(([re]) => re.test(t)) || REPLACED_TITLE_MARKERS.some((re) => re.test(t)))) {
    return false;
  }
  const wanted = new Set(titlesOf(original).map((t) => foldForMatch(titleWithoutMarker(t))).filter(Boolean));
  if (!candTitles.some((t) => wanted.has(foldForMatch(t)))) return false;
  const a = issnsOf(cand);
  const b = issnsOf(original);
  const sameJournal =
    a.size > 0 && b.size > 0
      ? [...a].some((x) => b.has(x))
      : (() => {
          const ca = foldForMatch(Array.isArray(cand['container-title']) ? cand['container-title'][0] : '');
          const cb = foldForMatch(Array.isArray(original['container-title']) ? original['container-title'][0] : '');
          return !!ca && ca === cb;
        })();
  if (!sameJournal) return false;
  const dc = issuedOf(cand);
  const dor = issuedOf(original);
  return !!dc && !!dor && comparePartialDates(dc, dor) === 1;
}

/** Undo the XML character references (PubMed writes a SICI DOI's "<" as "&lt;"). */
function xmlText(s: string): string {
  return decodeEntities(s);
}

interface PubmedRecord {
  pmid: string;
  doi: string;
  /** PubMed's own publication type "Retracted Publication" (MeSH D016441; a notice has another). */
  retracted: boolean;
  links: Array<{ type: string; pmid?: string; dois: string[] }>;
}

/** The records of a PubMed efetch XML answer: PMID, the article's own DOI, its comment/correction links. */
function readPubmedArticles(xml: string): PubmedRecord[] {
  const out: PubmedRecord[] = [];
  for (const [article] of xml.matchAll(/<PubmedArticle>[\s\S]*?<\/PubmedArticle>/g)) {
    const pmid = /<MedlineCitation[^>]*>\s*<PMID[^>]*>(\d+)<\/PMID>/.exec(article)?.[1] ?? '';
    // The article's own ids are the first ArticleIdList under PubmedData (a reference list has its own).
    const ids = /<PubmedData>[\s\S]*?<ArticleIdList>([\s\S]*?)<\/ArticleIdList>/.exec(article)?.[1] ?? '';
    const doi = cleanDoiInput(xmlText(/<ArticleId IdType="doi">([^<]*)<\/ArticleId>/.exec(ids)?.[1] ?? ''));
    const links: PubmedRecord['links'] = [];
    for (const [, type, body] of article.matchAll(/<CommentsCorrections RefType="(\w+)"[^>]*>([\s\S]*?)<\/CommentsCorrections>/g)) {
      const source = xmlText(/<RefSource>([\s\S]*?)<\/RefSource>/.exec(body)?.[1] ?? '');
      const dois = [...source.matchAll(/10\.\d{3,9}(?:\.\d+)*\/\S+/g)].map((m) => cleanDoiInput(m[0])).filter(Boolean);
      links.push({ type, pmid: /<PMID[^>]*>(\d+)<\/PMID>/.exec(body)?.[1], dois });
    }
    if (pmid) out.push({ pmid, doi, retracted: /<PublicationType UI="D016441"/.test(article), links });
  }
  return out;
}

function pubmedFailure(step: string, error: any): string {
  const status = error?.response?.status;
  if (typeof status === 'number') return `pubmed ${step}: HTTP ${status}`;
  const fault = codeFault(error);
  if (fault) return `pubmed ${step}: internal_error ${fault}`;
  if (error?.code === 'ECONNABORTED' || /timeout/i.test(String(error?.message ?? ''))) return `pubmed ${step}: timeout`;
  return `pubmed ${step}: network ${error?.code ?? ''}`.trim();
}

/** The PubMed records of these DOIs: one esearch and, when it finds any, one efetch. */
async function fetchPubmedRecords(
  dois: string[],
  creds?: MetadataCredentials
): Promise<{ records: PubmedRecord[]; found: number } | { problem: string; error?: any }> {
  const mail = encodeURIComponent(creds?.crossrefEmail || DEFAULT_POLITE_EMAIL);
  const common = `tool=referencecheck&email=${mail}`;
  let pmids: string[];
  try {
    const term = dois.map((d) => `"${d.replace(/"/g, '')}"[doi]`).join(' OR ');
    const res = await axios.get(
      `${PUBMED_EUTILS}/esearch.fcgi?db=pubmed&retmode=json&retmax=20&term=${encodeURIComponent(term)}&${common}`,
      { timeout: 10000 }
    );
    const ids = res?.data?.esearchresult?.idlist;
    if (res?.status !== 200 || !Array.isArray(ids) || !ids.every((x: unknown) => typeof x === 'string' && /^\d+$/.test(x))) {
      return { problem: 'pubmed esearch: malformed_response' };
    }
    pmids = ids;
  } catch (error: any) {
    return { problem: pubmedFailure('esearch', error), error };
  }
  // An answer: PubMed holds none of them (not a failure).
  if (pmids.length === 0) return { records: [], found: 0 };
  try {
    const res = await axios.get(
      `${PUBMED_EUTILS}/efetch.fcgi?db=pubmed&retmode=xml&id=${pmids.join(',')}&${common}`,
      { timeout: 10000, responseType: 'text' }
    );
    const xml = res?.data;
    if (res?.status !== 200 || typeof xml !== 'string' || !/<PubmedArticleSet[\s>]/.test(xml)) {
      return { problem: 'pubmed efetch: malformed_response' };
    }
    return { records: readPubmedArticles(xml), found: pmids.length };
  } catch (error: any) {
    return { problem: pubmedFailure('efetch', error), error };
  }
}

const PUBMED_RETRACTED_IN = new Set(['RetractionIn', 'PartialRetractionIn', 'RetractedandRepublishedIn']);

/**
 * Does PubMed mark the work itself retracted? (0.13.0, owner decision 2026-12-22.) Asked when Crossref's
 * only retraction entries withdraw a CORRECTION of the work. Real case: 10.1016/j.jhazmat.2023.133313,
 * which PubMed (PMID 38147745) marks through that same withdrawn corrigendum.
 */
async function askPubmed(
  doi: string,
  creds?: MetadataCredentials
): Promise<{ check: PubmedRetractionCheck; unavailable?: RetractionSourceUnavailable }> {
  const answer = await fetchPubmedRecords([doi], creds);
  if ('problem' in answer) {
    const reason = answer.error ? classifyRequestFailure('pubmed', answer.error)?.reason ?? 'network' : 'malformed_response';
    return { check: { status: 'could_not_check', detail: answer.problem }, unavailable: { source: 'pubmed', reason, detail: answer.problem } };
  }
  // It found the work but returned no record that can be read: no answer.
  if (answer.found > 0 && answer.records.length === 0) {
    const detail = 'pubmed efetch: malformed_response';
    return { check: { status: 'could_not_check', detail }, unavailable: { source: 'pubmed', reason: 'malformed_response', detail } };
  }
  const own = answer.records.filter((r) => r.doi && sameDoiLoose(r.doi, doi));
  if (own.length === 0) return { check: { status: 'no_record' } };
  for (const r of own) {
    const link = r.links.find((l) => PUBMED_RETRACTED_IN.has(l.type));
    if (!r.retracted && !link) continue;
    return {
      check: {
        status: 'marked_retracted',
        pmid: r.pmid,
        ...(link?.dois[0] ? { noticeDOI: link.dois[0] } : {}),
        ...(link?.pmid ? { noticePMID: link.pmid } : {}),
      },
    };
  }
  return { check: { status: 'not_marked', pmid: own[0].pmid } };
}

/**
 * Propose candidates and confirm one through PubMed. At most one Crossref search and two PubMed
 * requests (esearch for every DOI at once, then efetch for every record found). `problems` names
 * every lookup that failed or answered unreadably, and why no candidate was taken.
 */
async function discoverReplacement(
  original: any,
  ownDOI: string,
  noteCandidateForms: string[],
  exclude: string[],
  withdrawnNotices: string[],
  options: RetractionCheckOptions
): Promise<{ doi?: string; problems: string[] }> {
  const problems: string[] = [];
  // Each candidate: the DOI forms it may be registered under (a note DOI may carry a link tail).
  const candidates: string[][] = [];
  /** DOIs the title search returned: the same title, in the same journal, later. */
  const sameTitle: string[] = [];
  if (noteCandidateForms.length > 0) candidates.push(noteCandidateForms);

  const title = titlesOf(original).map(titleWithoutMarker).find((t) => t.length > 0);
  if (title) {
    try {
      // Within the original's journal when it has an ISSN (measured 2026-12-19: without it the
      // replacement of 10.1016/S2468-2667(26)00045-9, a generic title, was not in the first 5).
      const issns = [...issnsOf(original)];
      const filter = issns.length > 0 ? `&filter=${encodeURIComponent(issns.map((i) => `issn:${i}`).join(','))}` : '';
      const res = await crossrefGet(
        `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(title.slice(0, 300))}${filter}` +
          `&rows=${TITLE_SEARCH_ROWS}&select=DOI,title,container-title,ISSN,issued,type,update-to`,
        { timeout: 10000 },
        options.creds
      );
      const items = res?.data?.message?.items;
      if (res?.status !== 200 || !Array.isArray(items)) {
        problems.push('crossref title search: malformed_response');
      } else {
        for (const it of items) {
          if (!isSameTitleLaterWork(it, original, exclude)) continue;
          const d = cleanDoiInput(it.DOI);
          sameTitle.push(d);
          if (!candidates.some((forms) => forms.some((f) => sameDoiLoose(f, d)))) candidates.push([d]);
        }
      }
    } catch (error: any) {
      const u = classifyRequestFailure('crossref', error);
      problems.push(`crossref title search: ${u?.reason ?? 'network'}`);
    }
  }
  // One PubMed search for the original and every candidate form; with no candidate, for the
  // original alone, whose own record may name its republished version (real RW 73875:
  // 10.7326/annals-25-03959 carries RetractedandRepublishedIn 10.7326/ANNALS-26-02144 while
  // Labs is stale and the replacement's title differs; consult 2026-12-20).
  const terms = [ownDOI, ...candidates.flat()].filter(Boolean).slice(0, MAX_PUBMED_DOI_TERMS);
  const answer = await fetchPubmedRecords(terms, options.creds);
  if ('problem' in answer) return { problems: [...problems, answer.problem] };
  // An answer: PubMed holds none of them, so nothing is confirmed (not a failure).
  if (answer.records.length === 0) return { problems };
  const { records } = answer;

  const originalRecord = records.find((r) => r.doi && sameDoiLoose(r.doi, ownDOI));
  // PubMed sometimes links the republished article to the retraction NOTICE, not to the article
  // (0.12.0, d-c9290d; owner decision 2026-12-22). Accepted when Crossref deposits that notice as a
  // retraction of this very work. A work that is itself a notice (a correction the same notice
  // retracts) has no republished version. A notice may retract several works (10.1038/s41430-020-00803-3
  // retracts an article and its correction), so the notice alone never ties a candidate to this one: the
  // candidate must also have this work's title. A withdrawn correction is no notice of this work
  // (cross-model consult, 2026-12-22).
  const ownNotices: string[] = recordIsNotice(original) || !Array.isArray(original?.['updated-by'])
    ? []
    : original['updated-by']
        .filter((u: any) => ['retraction', 'partial_retraction'].includes(entryUpdateType(u) ?? '') && !isInPlaceEntry(u, ownDOI))
        .map((u: any) => cleanDoiInput(u.DOI))
        .filter((d: string) => !withdrawnNotices.some((w) => sameDoiLoose(d, w)));
  // A link may give the notice's PMID alone; the original's own RetractionIn link pairs it with a DOI.
  const noticePmids = new Set(
    (originalRecord?.links ?? [])
      .filter((l) => /^(?:Partial)?RetractionIn$/.test(l.type) && l.dois.some((d) => ownNotices.some((n) => sameDoiLoose(d, n))))
      .map((l) => l.pmid)
      .filter((p): p is string => !!p)
  );
  const namesOriginal = (l: PubmedRecord['links'][number]) =>
    (!!originalRecord && l.pmid === originalRecord.pmid) || l.dois.some((d) => sameDoiLoose(d, ownDOI));
  const namesNotice = (l: PubmedRecord['links'][number]) =>
    l.dois.some((d) => ownNotices.some((n) => sameDoiLoose(d, n))) || (!!l.pmid && noticePmids.has(l.pmid));
  const confirmed = new Map<string, string>();
  for (const forms of candidates) {
    const rec = records.find((r) => r.doi && forms.some((f) => sameDoiLoose(f, r.doi)));
    if (!rec || sameDoiLoose(rec.doi, ownDOI)) continue;
    const forward = rec.links.some((l) => PUBMED_NEW_VERSION_OF.has(l.type)
      && (namesOriginal(l) || (namesNotice(l) && sameTitle.some((d) => sameDoiLoose(d, rec.doi)))));
    const backward =
      !!originalRecord &&
      originalRecord.links.some(
        (l) => PUBMED_REPUBLISHED_IN.has(l.type) && (l.pmid === rec.pmid || l.dois.some((d) => sameDoiLoose(d, rec.doi)))
      );
    // Reported as the candidate was written (Crossref's form, or the note's form PubMed holds).
    if (forward || backward) confirmed.set(doiKey(rec.doi), forms.find((f) => sameDoiLoose(f, rec.doi)) ?? rec.doi);
  }
  if (confirmed.size === 1) return { doi: [...confirmed.values()][0], problems: [] };
  if (confirmed.size > 1) return { problems: [...problems, 'pubmed links the original to more than one candidate'] };
  // No candidate confirmed: the original's own RepublishedIn link names the replacement (the same
  // link that confirms a candidate), never the work or one of its notices.
  if (originalRecord) {
    const named = new Map<string, string>();
    let pmidOnly = 0;
    for (const l of originalRecord.links) {
      if (!PUBMED_REPUBLISHED_IN.has(l.type)) continue;
      const dois = l.dois.filter((d) => !sameDoiLoose(d, ownDOI) && !exclude.some((x) => sameDoiLoose(d, x)));
      if (dois.length === 0 && l.dois.length === 0) pmidOnly++;
      for (const d of dois) named.set(doiKey(d), d);
    }
    if (named.size === 1) return { doi: [...named.values()][0], problems: [] };
    if (named.size > 1) return { problems: [...problems, 'pubmed links the original to more than one candidate'] };
    if (pmidOnly > 0) problems.push('pubmed republished link names no DOI');
  }
  // An answer: no PubMed link, so no candidate is confirmed (a lookup that failed is in `problems`).
  return { problems };
}

/**
 * Retracted-and-replaced, from what the sources actually assert.
 *
 * Signals, cheapest first: `relation['is-replaced-by']` and the work's own
 * title (already fetched), the notice's title, the Crossref Labs Retraction
 * Watch reason. Deliberately NOT read: `updated-by` type `new_version` —
 * F1000Research 10.12688/f1000research.8114 v1 lists v2 and v3 as new
 * versions, and both were retracted too.
 */
async function findReplacement(
  message: any,
  noticeDOI: string | undefined,
  options: RetractionCheckOptions,
  notices: NoticeRecords,
  withdrawnNotices: string[]
): Promise<RetractionReplacementInfo> {
  if (options.checkReplacement === false) {
    return { status: 'unknown', evidence: [], unknownReason: 'not_requested' };
  }
  // Cleaned: a record may write its DOI as a link, and the Labs request is keyed by it (0.6.0 review).
  const ownDOI = typeof message?.DOI === 'string' ? cleanDoiInput(message.DOI) : '';
  const evidence: RetractionReplacementEvidence[] = [];
  let replacementDOI: string | undefined;
  let replacementAmbiguous = false;
  const failures: LookupFailure[] = [];
  /** Why no replacement DOI was established, for `detail` (a failure is never silent). */
  const unresolvedNotes: string[] = [];
  /** A single uncued note DOI (its lookup forms): a candidate for PubMed to confirm. */
  let noteCandidateForms: string[] = [];

  const rel = message?.relation?.['is-replaced-by'];
  if (Array.isArray(rel)) {
    const ids = new Map<string, string>();
    for (const r of rel) {
      // An entry that is not a record with a string id (null, "x", {}, a doi entry with no id) is
      // unreadable, not absent (0.12.0, d-e6bbd6: it read as not_recorded).
      if (!isJsonObject(r) || typeof r.id !== 'string' || !r.id.trim()) {
        failures.push({ ok: false, reason: 'malformed_response', detail: 'is-replaced-by: unreadable entry' });
        continue;
      }
      const id = typeof r?.id === 'string' ? cleanDoiInput(r.id) : '';
      // A doi.org link that leads elsewhere reads as no DOI (0.6.0 review round 5: it was the
      // replacement): unreadable, not absent.
      if (String(r?.['id-type']).toLowerCase() === 'doi' && !id && typeof r?.id === 'string' && r.id.trim()) {
        failures.push({ ok: false, reason: 'malformed_response', detail: 'is-replaced-by: id is not a DOI' });
      }
      if (String(r?.['id-type']).toLowerCase() === 'doi' && id && !sameDoiLoose(id, ownDOI)) {
        // A placeholder ("unavailable") is not a DOI: never bound as replacementDOI.
        // The shared DOI_SHAPE: dotted subprefixes (10.1234.5/x) are DOIs too (review round 9).
        if (!DOI_SHAPE.test(id)) {
          failures.push({ ok: false, reason: 'malformed_response', detail: 'is-replaced-by: id is not a DOI' });
        } else if (!ids.has(doiKey(id))) ids.set(doiKey(id), id);
      }
    }
    if (ids.size > 0) evidence.push('crossref_is_replaced_by');
    // Several distinct replacements (v2 and v3): which one is "the" replacement is not said.
    if (ids.size === 1) replacementDOI = [...ids.values()][0];
    // ...and a notes DOI then cannot settle what the record itself leaves open.
    if (ids.size > 1) replacementAmbiguous = true;
  }
  if (titlesOf(message).some((t) => REPLACED_TITLE_MARKERS.some((re) => re.test(t)))) evidence.push('title_marker');

  // Every distinct notice DOI of a retraction-like `updated-by` entry is read, not only the one
  // the report links (0.11.0, d-e79f6a / Sol 11: a "Retraction and replacement" notice that lost
  // the date order was missed). A notice whose `update-to` names only other works is about
  // another paper, so its title says nothing about this one (d-e79f6a / Sol 10).
  const updatedBy: any[] = Array.isArray(message?.['updated-by']) ? message['updated-by'] : [];
  const noticeDOIs = new Map<string, string>();
  for (const d of [noticeDOI, ...updatedBy.filter((u) => entryUpdateType(u) !== null).map((u) => u?.DOI)]) {
    const clean = typeof d === 'string' ? cleanDoiInput(d) : '';
    // A shortDOI notice is read too; getWork expands it (0.12.0, d-990b6e: it was skipped).
    if (clean && (DOI_SHAPE.test(clean) || isShortFormDoi(clean)) && !sameDoiLoose(clean, ownDOI) && !noticeDOIs.has(doiKey(clean))) {
      noticeDOIs.set(doiKey(clean), clean);
    }
  }
  for (const d of noticeDOIs.values()) {
    const notice = await readNotice(d, notices, options.creds);
    if (!notice.ok) {
      failures.push(notice);
      continue;
    }
    if (!titlesOf(notice.value).some((t) => REPLACEMENT_NOTICE_TITLE.test(t))) continue;
    const targets = Array.isArray(notice.value['update-to'])
      ? notice.value['update-to'].filter((u: any) => typeof u?.DOI === 'string' && cleanDoiInput(u.DOI))
      : [];
    const aboutThisWork = targets.length === 0 || targets.some((u: any) => sameDoiLoose(u.DOI, ownDOI));
    if (aboutThisWork && !evidence.includes('notice_title')) evidence.push('notice_title');
  }

  const labs = await getLabsUpdates(ownDOI, options.creds);
  if (labs.ok) {
    const rr = labs.value.records.filter((u) => u.reasons.some(isRetractAndReplaceReason));
    if (rr.length === 0 && labs.value.unreadable > 0) {
      failures.push({ ok: false, reason: 'malformed_response', detail: 'crossref-labs: unreadable record' });
    } else if (rr.length === 0) {
      // Crossref Labs is out of date (Crossref's Labs page, 2026; measured 2026-12-19: Crossref's
      // own updated-by names Retraction Watch record 71247 for 10.1093/carcin/bgs140 and 75722 for
      // 10.1093/ecam/neq027, while Labs serves `{}` for both). When Crossref names a Retraction
      // Watch retraction record that Labs does not hold, Labs' silence is no answer (d-695b1a).
      const rwRecord = updatedBy.find((u) => entryUpdateType(u) !== null && String(u?.source).toLowerCase() === 'retraction-watch');
      const labsHasRw = labs.value.records.some(isRetractionWatchRecord);
      if (rwRecord && !labsHasRw) {
        failures.push({
          ok: false,
          reason: 'source_incomplete',
          detail: `crossref-labs holds no Retraction Watch record; Crossref names one${typeof rwRecord['record-id'] === 'string' ? ` (record-id ${rwRecord['record-id']})` : ''}`,
        });
      }
    }
    if (rr.length > 0) {
      evidence.push('retraction_watch_reason');
      if (!replacementDOI && !replacementAmbiguous) {
        // Not a replacement: the work itself, its notices (every `updated-by` DOI except a new
        // version or edition, which a note may name as the replacement: 0.11.0, d-5e5724), and
        // the notice Retraction Watch names (`target-doi`).
        const exclude = [
          ownDOI,
          noticeDOI ?? '',
          ...updatedBy
            .filter((u: any) => !['new_version', 'new_edition'].includes(String(u?.type).toLowerCase()))
            .map((u: any) => (typeof u?.DOI === 'string' ? u.DOI : '')),
          ...rr.map((u) =>
            typeof u['target-doi'] === 'string'
              ? cleanDoiInput(u['target-doi']) // the shared reader (0.6.0: was a regex of its own)
              : ''
          ),
        ].filter(Boolean);
        // A DOI in free-text notes is the replacement only when it follows a replacement cue
        // ("see instead", "replaced by", ...), Crossref confirms it is a work (a publisher URL
        // can carry trailing path segments), and it is the ONE such work. A DOI named without a
        // cue (an editorial, a related paper, another notice) is never taken. A cued DOI whose
        // lookup failed (not an answered 404) may be the replacement, so it blocks the choice.
        // 0.11.0 (Sol 16): the shorter form (a publisher article id cut off) is tried only when
        // the full DOI is answered "not a Crossref work"; a full DOI that failed is never swapped
        // for a guess. A cued DOI whose record is itself a retraction notice for some work is not
        // a replacement (d-e79f6a). Owner decision 2026-12-19: a cued DOI that is still
        // unresolved after every form (Crossref 404: not registered, registered at another
        // agency, or a typo of the replacement; or a failed lookup) blocks the choice, so no
        // replacement DOI is reported; the status stays `replaced`. No registration-agency call.
        const confirmed = new Map<string, string>();
        let unresolvedCued = 0;
        // In a fixed order (by DOI): the order of Labs entries carries no meaning, and it set the
        // order of the failed lookups in `detail` (d-825ee9).
        const groups = rr.flatMap((u) => doiCandidatesFromNotes(u.notes))
          .sort((x, y) => (x.forms[x.forms.length - 1] ?? '').localeCompare(y.forms[y.forms.length - 1] ?? ''));
        for (const group of groups) {
          if (!group.cued) continue;
          const forms = group.forms.filter((c) => !exclude.some((x) => sameDoiLoose(c, x)));
          let resolved = forms.length === 0;
          for (const c of forms) {
            const w = await getWork(c, options.creds);
            if (w.ok && typeof w.value?.DOI === 'string') {
              resolved = true;
              if (!exclude.some((x) => sameDoiLoose(w.value.DOI, x)) && !isNoticeForAnotherWork(w.value)) {
                confirmed.set(doiKey(w.value.DOI), cleanDoiInput(w.value.DOI));
              }
              break;
            }
            if (!w.ok && !w.notIndexed) {
              unresolvedNotes.push(w.detail);
              break; // failed: neither this form nor a shorter one is known
            }
            if (!w.ok && c === forms[forms.length - 1]) unresolvedNotes.push(`${w.detail} (cued note DOI)`);
          }
          if (!resolved) unresolvedCued += 1;
        }
        if (confirmed.size === 1 && unresolvedCued === 0) replacementDOI = [...confirmed.values()][0];
        if (confirmed.size > 1 || unresolvedCued > 0) replacementAmbiguous = true;
        // Discovery only: a note in a Retract-and-Replace record naming ONE DOI with no cue
        // ("see: <DOI>") proposes it; PubMed must confirm it (below).
        if (!replacementDOI && !replacementAmbiguous && confirmed.size === 0) {
          const uncued = groups
            .filter((g) => !g.cued)
            .map((g) => g.forms.filter((c) => !exclude.some((x) => sameDoiLoose(c, x))))
            .filter((f) => f.length > 0);
          const distinct = new Set(uncued.map((f) => doiKey(f[f.length - 1])));
          if (distinct.size === 1) noteCandidateForms = uncued[0];
        }
      }
    }
  } else failures.push(labs);

  // The confirmer ladder's last rung (owner decision 2026-12-19): for a retracted-and-replaced
  // work that no structured field or cued note named, propose candidates (a same-title later
  // work in the same journal from one Crossref search, and a single uncued note DOI) and take
  // one only when PubMed's own record links it to the original (UpdateOf / RepublishedFrom on
  // the candidate, or RepublishedIn on the original). Unconfirmed, or a lookup failed: no
  // replacement DOI, and `detail` says why.
  if (evidence.length > 0 && !replacementDOI && !replacementAmbiguous) {
    // As for the notes: the work and its notices, but a `new_version` / `new_edition` entry may be it.
    const exclude = [
      ownDOI,
      ...noticeDOIs.values(),
      ...updatedBy
        .filter((u: any) => !['new_version', 'new_edition'].includes(String(u?.type).toLowerCase()))
        .map((u: any) => (typeof u?.DOI === 'string' ? u.DOI : '')),
    ].filter(Boolean);
    const found = await discoverReplacement(message, ownDOI, noteCandidateForms, exclude, withdrawnNotices, options);
    if (found.doi) {
      replacementDOI = found.doi;
      evidence.push('pubmed_reverse_link');
    }
    if (found.problems.length > 0) unresolvedNotes.push(...found.problems);
  }
  // A source that failed or is stale is part of why no replacement DOI was established (RW 73875:
  // Labs `{}` was dropped once the notice title showed the status; consult 2026-12-20).
  if (!replacementDOI) unresolvedNotes.push(...failures.map((f) => f.detail ?? f.reason));

  if (evidence.length > 0) {
    return {
      status: 'replaced',
      evidence,
      ...(replacementDOI ? { replacementDOI } : {}),
      ...(!replacementDOI && unresolvedNotes.length > 0 ? { detail: `replacement DOI not established: ${unresolvedNotes.join('; ')}` } : {}),
    };
  }
  if (failures.length > 0) {
    return {
      status: 'unknown',
      evidence,
      unknownReason: failures.some((f) => f.reason === 'lookup_failed')
        ? 'lookup_failed'
        : failures.some((f) => f.reason === 'malformed_response')
          ? 'malformed_response'
          : 'source_incomplete',
      detail: failures.map((f) => f.detail).join('; '),
    };
  }
  return { status: 'not_recorded', evidence };
}

/**
 * Check whether a paper has been retracted, withdrawn or removed.
 *
 * Every result carries `verdict` (`clean` | `flagged` | `could_not_check` | `disputed`).
 * Every flagged result also carries `timing` (before/after the citing paper,
 * when `options.citing` is given) and `replacement`.
 *
 * @param doi     The DOI to check, with or without a doi.org prefix.
 * @param options Polite-pool credentials, the source list and the citing paper.
 *                Optional, so the published single-argument signature keeps working.
 * @throws RangeError when `options.citing.publishedDate` is not a readable date.
 */
export async function checkRetraction(
  doi: string,
  options: RetractionCheckOptions = {}
): Promise<RetractionInfo> {
  return checkWithResolver(doi, options, makeCitingResolver(options.citing, options.creds));
}

async function checkWithResolver(
  doi: string,
  options: RetractionCheckOptions,
  resolveCiting: CitingResolver
): Promise<RetractionInfo> {
  const notices: NoticeRecords = new Map();
  const { info, crossrefMessage } = await lookupRetraction(doi, options, notices);
  if (!info.isRetracted && info.withdrawnCorrections && info.originalPaperDOI) {
    const { check, unavailable } = await askPubmed(info.originalPaperDOI, options.creds);
    info.pubmedCheck = check;
    if (unavailable) {
      info.checked = false;
      info.sourcesUnavailable = [...info.sourcesUnavailable, unavailable];
    } else if (check.status !== 'no_record') info.sourcesChecked = [...info.sourcesChecked, 'pubmed'];
  }
  const verdict = verdictOf(info.isRetracted, info.checked, info.pubmedCheck);
  if (verdict !== 'flagged') return { ...info, verdict };
  return {
    ...info,
    verdict,
    timing: compareRetractionTiming(info.retractionDate, await resolveCiting()),
    replacement: crossrefMessage
      ? await findReplacement(crossrefMessage, noticeDoiOf(info.retractionNoticeUrl), options, notices, (info.withdrawnCorrections ?? []).map((w) => w.noticeDOI))
      : options.checkReplacement === false
        ? { status: 'unknown', evidence: [], unknownReason: 'not_requested' }
        : !(options.sources ?? DEFAULT_RETRACTION_SOURCES).includes('crossref')
          ? {
              // No lookup was made, so none failed (0.11.0, d-e539ba: was lookup_failed).
              status: 'unknown',
              evidence: [],
              unknownReason: 'not_requested',
              detail: 'crossref is not among the sources, so no Crossref record was read',
            }
          : {
              status: 'unknown',
              evidence: [],
              unknownReason: 'lookup_failed',
              detail: 'the Crossref record could not be read (the answer came from OpenRetractions)',
            },
  };
}

function noticeDoiOf(url: string | undefined): string | undefined {
  const m = url ? /^https:\/\/doi\.org\/(.+)$/.exec(url) : null;
  return m ? m[1] : undefined;
}

type RawRetractionInfo = Omit<RetractionInfo, 'verdict' | 'timing' | 'replacement'>;

async function lookupRetraction(
  doi: string,
  options: RetractionCheckOptions,
  notices: NoticeRecords
): Promise<{ info: RawRetractionInfo; crossrefMessage?: any }> {
  const { creds, sources = DEFAULT_RETRACTION_SOURCES } = options;

  // Clean DOI
  // A shortDOI is expanded through doi.org first (0.6.0); one that cannot be stays as written
  // and every source reports why.
  const looked = await doiForLookup(cleanDoiInput(doi), options.creds);
  /** The DOI as given, for reporting: not known to be the DOI meant while `looked.unexpanded`. */
  const written = looked.unexpanded ? looked.written : looked.doi;
  const shortUnavailable = { reason: 'not_indexed' as const, detail: 'shortDOI not expanded' };
  const sourcesChecked: RetractionAnswerSource[] = [];
  const sourcesUnavailable: RetractionSourceUnavailable[] = [];

  // Nothing DOI-shaped to ask about. Every requested source is recorded as
  // unavailable, so the result is `could_not_check`, never a clean.
  if (!isDoiShaped(written)) {
    for (const source of sources) {
      sourcesUnavailable.push({ source, reason: 'invalid_doi', detail: written.slice(0, 80) });
    }
    return {
      info: {
        isRetracted: false,
        checked: false,
        sourcesChecked,
        sourcesUnavailable,
        originalPaperDOI: written,
      },
    };
  }
  /**
   * A result is `checked` only when something actually answered AND nothing
   * failed. The `sourcesChecked.length > 0` half matters: `sources: []`
   * otherwise returned a confident clean having consulted nothing at all.
   */
  const isChecked = () => sourcesUnavailable.length === 0 && sourcesChecked.length > 0;
  /** OpenRetractions' positive answer, when it gave one (see below). */
  let orPositive: RawRetractionInfo | undefined;
  /** What the notices naming this work turned out to be (0.12.0, d-d92542). */
  let withdrawnNotes: Pick<RetractionInfo, 'withdrawnCorrections' | 'noticesNotRead'> = {};

  /** Asks OpenRetractions about `target`: records its answer, and a positive one in `orPositive`. */
  const askOpenRetractions = async (target: string): Promise<void> => {
      try {
        const response = await axios.get(
          `${OPEN_RETRACTIONS_API}/${encodeURIComponent(target)}`,
          {
            headers: {
              Accept: 'application/json',
              // Names the library and the caller, never a browser (0.12.0, d-1724d0).
              'User-Agent': `referencecheck (mailto:${creds?.crossrefEmail || DEFAULT_POLITE_EMAIL})`,
            },
            timeout: 5000,
          }
        );

        // Only a JSON answer is an answer: a parked domain serves HTML with a 200
        // (measured 2026-11-22), which would otherwise read as "checked, not retracted".
        const body = response.data;
        // A record naming another DOI is another work's answer (review round 2).
        const aboutAnother = !!body && typeof body === 'object' && body.doi != null
          && (typeof body.doi !== 'string' || !sameDoiLoose(body.doi, target));
        if (response.status === 200 && body && typeof body === 'object' && typeof body.retracted === 'boolean' && !aboutAnother) {
          const data = response.data;
          sourcesChecked.push('openretractions');

          if (data.retracted === true) {
            // A dedicated retraction index saying "yes" decides the verdict. Before 0.11.0 the
            // cascade stopped here and reported `checked: true` with Crossref, though asked, never
            // consulted (Sol r3 19); Crossref is now still asked (below), for coverage and for the
            // record the replacement lookup starts from. Its fields do not replace these.
            // A notice link naming the work itself is none (d-42399a), and only strings are bound.
            const url = typeof data.retraction_notice_url === 'string' ? data.retraction_notice_url.trim() : '';
            const urlDoi = url ? cleanDoiInput(url) : '';
            const selfLink = !!urlDoi && DOI_SHAPE.test(urlDoi) && sameDoiLoose(urlDoi, target);
            orPositive = {
              isRetracted: true,
              retractionType: 'retraction',
              checked: true,
              sourcesChecked,
              sourcesUnavailable,
              retractionDate: sameFormatDate(data.retraction_date),
              retractionReason: typeof data.reason === 'string' ? data.reason : undefined,
              retractionNoticeUrl: url && !selfLink ? url : undefined,
              originalPaperDOI: target,
              source: 'openretractions',
            };
          }
        } else {
          sourcesUnavailable.push({
            source: 'openretractions',
            reason: response.status !== 200 ? 'http_error' : 'malformed_response',
            detail: response.status !== 200 ? String(response.status)
              : aboutAnother ? `200 about another DOI (${String(body.doi).slice(0, 80)})` : '200 without a JSON retraction answer',
          });
        }
      } catch (error: any) {
        // A 404 here is an ANSWER (this DOI is not in the OpenRetractions index);
        // a 429, timeout, 5xx or socket error is not, and must not be allowed to
        // read as one further down.
        const unavailable = classifyRequestFailure('openretractions', error, target);
        if (unavailable) sourcesUnavailable.push(unavailable);
        else sourcesChecked.push('openretractions');

        // Silently fall back to Crossref (don't log routine network errors).
        if (
          error.code !== 'ECONNABORTED' &&
          error.code !== 'EAI_AGAIN' &&
          error.response?.status !== 404
        ) {
          log.warn('OpenRetractions check failed:', error.message);
        }
      }
  };

  // The DOI to look up is not known (a shortDOI doi.org did not expand, or a DOI doi.org gave no
  // answer about): no source is asked, each says why (0.6.0). Decided here, once, so a source
  // added below cannot ask about the DOI as written (0.12.0, d-9fb101).
  if (looked.unexpanded) {
    // One exception (0.12.0, d-74617e): OpenRetractions is asked about the spelling as written when
    // doi.org only gave no answer (not for a shortDOI, which no record names). Its "retracted" for
    // a record naming that very DOI is a finding about it; its "not retracted" is no answer about
    // the DOI meant, so it is dropped (0.6.0 review round 3) and the result stays could-not-check.
    const unexpanded = looked.unexpanded;
    if (sources.includes('openretractions') && unexpanded.reason !== 'not_indexed' && !isShortFormDoi(written)) {
      await askOpenRetractions(written);
      if (orPositive) {
        if (sources.includes('crossref')) sourcesUnavailable.push({ source: 'crossref', ...unexpanded });
        return { info: { ...orPositive, checked: isChecked(), sourcesChecked, sourcesUnavailable } };
      }
      sourcesChecked.length = 0;
      sourcesUnavailable.length = 0;
    }
    for (const source of ['openretractions', 'crossref'] as const) {
      if (sources.includes(source)) sourcesUnavailable.push({ source, ...unexpanded });
    }
    return { info: { isRetracted: false, checked: false, sourcesChecked, sourcesUnavailable, originalPaperDOI: written, source: undefined } };
  }
  const cleanDOI = looked.doi;

  // OpenRetractions — only when the caller asked for it (see the file header). A shortDOI's
  // answer cannot be bound to a work (the record would name the full DOI, or none): no answer
  // until it is expanded, as for every other source (review round 3). A DOI doi.org gave no answer
  // about is handled above.
  if (sources.includes('openretractions') && isShortFormDoi(cleanDOI)) {
    sourcesUnavailable.push({ source: 'openretractions', ...shortUnavailable });
  } else if (sources.includes('openretractions')) {
    await askOpenRetractions(cleanDOI);
    // doi.org says this DOI is not registered, nor without its ending: "not in this index" is
    // then no clean answer about it (0.12.0, d-74617e). A "retracted" for it still stands.
    const at = sourcesChecked.indexOf('openretractions');
    if (looked.registered === false && !orPositive && at >= 0) {
      sourcesChecked.splice(at, 1);
      sourcesUnavailable.push({ source: 'openretractions', reason: 'not_indexed', detail: 'doi.org: not registered, as written or without its page ending' });
    }
  }

  // OpenRetractions said "retracted": its answer stands. Crossref, when asked for, is still
  // consulted, so `checked` says whether it answered and the replacement lookup has a record.
  if (orPositive) {
    let crossrefMessage: any;
    if (sources.includes('crossref')) {
      try {
        const res = await crossrefGet(`https://api.crossref.org/works/${encodeURIComponent(cleanDOI)}`, { timeout: 5000 }, creds);
        const message = res?.data?.message;
        if (res?.status === 200 && isWorkRecordFor(message, cleanDOI)) {
          sourcesChecked.push('crossref');
          crossrefMessage = message;
        } else {
          sourcesUnavailable.push({
            source: 'crossref',
            reason: res?.status === 200 ? 'malformed_response' : 'http_error',
            detail: res?.status === 200 ? '200 without a work record of this DOI' : String(res?.status),
          });
        }
      } catch (error: any) {
        const unavailable = classifyRequestFailure('crossref', error);
        if (unavailable) sourcesUnavailable.push(unavailable);
        else sourcesChecked.push('crossref');
      }
    }
    // OpenRetractions' date is held to the same rule as a Crossref entry's: one of the work's own
    // dates is no notice date (v0.11.0, d-1b1787; constructed, the service no longer answers).
    // It names no notice DOI of its own unless its notice link does.
    const orDate = orPositive.retractionDate;
    const dropOrDate = !!orDate && !!crossrefMessage
      && isWorkOwnDate(parsePartialDate(orDate), workDatesOf(crossrefMessage), !orPositive.retractionNoticeUrl);
    return {
      crossrefMessage,
      info: { ...orPositive, retractionDate: dropOrDate ? undefined : orDate, checked: isChecked(), sourcesChecked, sourcesUnavailable },
    };
  }

  // Crossref — the primary source. Its `updated-by` relations relay Retraction
  // Watch data as well as publisher deposits. A shortDOI doi.org could not expand is not
  // asked about (0.6.0, above): Crossref's record could be another work's.
  if (sources.includes('crossref')) {
    try {
      const crossrefResponse = await crossrefGet(
        `https://api.crossref.org/works/${encodeURIComponent(cleanDOI)}`,
        { timeout: 5000 },
        creds
      );

      const message = crossrefResponse.data?.message;
      if (crossrefResponse.status === 200 && !isWorkRecord(message)) {
        // A 200 whose body is no work record (a captive portal's HTML, an empty
        // body, a list, a record without a DOI) is not Crossref's answer: before,
        // `?? {}` read it as a work with no retraction, so it counted as checked-clean.
        sourcesUnavailable.push({ source: 'crossref', reason: 'malformed_response', detail: '200 without a work record' });
      } else if (crossrefResponse.status === 200 && isShortFormDoi(cleanDOI)) {
        // A shortDOI cannot be matched against the record: it could be another work's
        // (consult 2026-12-09). No answer until the shortDOI is expanded.
        sourcesUnavailable.push({ source: 'crossref', ...shortUnavailable });
      } else if (crossrefResponse.status === 200 && !isWorkRecordFor(message, cleanDOI)) {
        // Another work's record says nothing about this one (Sol B1).
        sourcesUnavailable.push({ source: 'crossref', reason: 'malformed_response', detail: `200 with the record of another DOI (${String(message.DOI).slice(0, 80)})` });
      } else if (crossrefResponse.status === 200 && message['updated-by'] !== undefined && !Array.isArray(message['updated-by'])) {
        // A present `updated-by` that is not a list cannot be read; before 0.5.0 it read as
        // "no notices" and the work as clean (Sol B4). The title marker is still read: it does
        // not depend on that field (review round 3).
        sourcesUnavailable.push({ source: 'crossref', reason: 'malformed_response', detail: '200 with an updated-by that is not a list' });
        const titleMarker = findTitleMarker(message);
        if (titleMarker) {
          return {
            crossrefMessage: message,
            info: {
              isRetracted: true,
              retractionType: titleMarker,
              checked: isChecked(),
              sourcesChecked,
              sourcesUnavailable,
              retractionDate: undefined,
              retractionReason: `${UPDATE_TYPE_WORDING[titleMarker]} (publisher marker on the title; updated-by could not be read)`,
              originalPaperDOI: cleanDOI,
              source: 'crossref',
            },
          };
        }
      } else if (crossrefResponse.status === 200) {
        sourcesChecked.push('crossref');

        // The real relation key. NOT `update` (which Crossref does not serve)
        // and NOT `update-to` (which names what THIS work retracts).
        const read = await withoutWithdrawnCorrections(message, notices, creds);
        withdrawnNotes = {
          ...(read.withdrawn.length > 0 ? { withdrawnCorrections: read.withdrawn } : {}),
          ...(read.notRead.length > 0 ? { noticesNotRead: read.notRead } : {}),
        };
        const found = findRetractionRelation(read.message);

        if (found) {
          const { relation, type, dateUsable } = found;
          // An entry that names the work's OWN DOI (an in-place publisher retraction, every
          // Retraction Watch entry) gives no notice: linking the paper as its notice is wrong.
          const isNoticeDoi = (d: unknown): d is string =>
            // A DOI that reads as none is no notice DOI, so a readable sibling is used (round 7).
            typeof d === 'string' && !!cleanDoiInput(d) &&
            !sameDoiLoose(d, cleanDOI) && !(typeof message.DOI === 'string' && sameDoiLoose(d, message.DOI));
          // When the chosen entry names the work itself (a Retraction Watch record dated
          // earliest), another entry of the same type may still carry the publisher's notice
          // DOI; it is used only when exactly one distinct such DOI exists.
          const sameTypeNotices = new Map<string, string>();
          for (const u of read.message['updated-by'] as any[]) {
            if (entryUpdateType(u) === type && isNoticeDoi(u?.DOI)) sameTypeNotices.set(doiKey(u.DOI), u.DOI);
          }
          const noticeDoi = isNoticeDoi(relation.DOI)
            ? relation.DOI
            : sameTypeNotices.size === 1
              ? [...sameTypeNotices.values()][0]
              : undefined;
          return {
            crossrefMessage: message,
            info: {
            isRetracted: true,
            retractionType: type,
            checked: isChecked(),
            sourcesChecked,
            sourcesUnavailable,
            retractionDate: dateUsable ? relationDate(relation) : undefined,
            retractionReason: relation.label || UPDATE_TYPE_WORDING[type],
            // The cleaned DOI: a padded deposit is not a different link (review round 8).
            // None when the notice DOI reads as none (0.6.0 review round 6: the bare resolver).
            retractionNoticeUrl: noticeDoi && cleanDoiInput(noticeDoi) ? doiResolverLink(cleanDoiInput(noticeDoi)) : undefined,
            originalPaperDOI: cleanDOI,
            source: 'crossref',
            ...withdrawnNotes,
            },
          };
        }

        // Fallback: the publisher stamped the marker on the title but deposited
        // no update relation. Measured on real records, this is the ONLY signal
        // for some genuine retractions, so it is not redundant.
        const titleMarker = findTitleMarker(message);
        if (titleMarker) {
          return {
            crossrefMessage: message,
            info: {
            isRetracted: true,
            retractionType: titleMarker,
            checked: isChecked(),
            sourcesChecked,
            sourcesUnavailable,
            // Deliberately absent. There is no notice to date, and this path
            // previously returned the PAPER's publication date in a field
            // called `retractionDate` — a wrong number, straight into a report.
            retractionDate: undefined,
            retractionReason: `${UPDATE_TYPE_WORDING[titleMarker]} (publisher marker on the title; no update relation deposited)`,
            originalPaperDOI: cleanDOI,
            source: 'crossref',
            ...withdrawnNotes,
            },
          };
        }
        // No readable notice and no marker, but an `updated-by` entry that is not a record
        // (`[null]`): that entry could be the retraction, so Crossref did not answer (before
        // 0.5.0 the work read as clean; consult 2026-12-09). A readable retraction beside such
        // an entry is still reported above.
        // An entry is read when it is a record with a type or a label (a misspelled type is
        // recognised by its label); `[{}]`, `[{type: 5}]` or a DOI alone says nothing (review
        // round 3: they read as "no notices").
        const entries = message['updated-by'] as unknown[] | undefined;
        const saysSomething = (u: any) => isJsonObject(u)
          && ((typeof u.type === 'string' && u.type.trim() !== '') || (typeof u.label === 'string' && u.label.trim() !== ''));
        if (Array.isArray(entries) && !entries.every(saysSomething)) {
          sourcesChecked.splice(sourcesChecked.indexOf('crossref'), 1);
          sourcesUnavailable.push({ source: 'crossref', reason: 'malformed_response', detail: '200 with an updated-by entry that is not a record' });
        }
      } else {
        // Unreachable while `crossrefGet` uses axios's default validateStatus,
        // which throws on non-2xx. Recorded anyway: silently counting an
        // unexpected status as neither checked nor unavailable is exactly how a
        // false clean gets back in.
        sourcesUnavailable.push({
          source: 'crossref',
          reason: 'http_error',
          detail: String(crossrefResponse.status),
        });
      }
    } catch (error: any) {
      // A 429 or a timeout used to `return { isRetracted: false }` right here,
      // so "Crossref refused to talk to us" and "Crossref says this paper is
      // fine" produced byte-identical results.
      const unavailable = classifyRequestFailure('crossref', error);
      if (unavailable) sourcesUnavailable.push(unavailable);
      else sourcesChecked.push('crossref');

      // Only log unexpected errors (5xx server errors)
      if (error.response?.status && error.response.status >= 500) {
        log.warn('Crossref retraction check failed:', error.message);
      }
    }
  }

  // No source reported a retraction. Whether that is a clean answer or a
  // silence depends entirely on whether everything we asked actually answered —
  // whichever source fell over, and whether we asked anything at all.
  return {
    info: {
      isRetracted: false,
      checked: isChecked(),
      sourcesChecked,
      sourcesUnavailable,
      originalPaperDOI: cleanDOI,
      source: sourcesChecked.includes('crossref') ? 'crossref' : undefined,
      ...withdrawnNotes,
    },
  };
}

/**
 * The same check, with the coverage question answered explicitly.
 *
 * Prefer this in anything that renders a verdict to a reader. `complete` is
 * false whenever any source failed to answer, and `sourcesUnavailable` says
 * which and why — so a rate-limit storm surfaces as "unchecked" instead of as
 * a clean bibliography. Mirrors `checkReferenceForEOCDetailed`.
 */
export async function checkRetractionDetailed(
  doi: string,
  options: RetractionCheckOptions = {}
): Promise<{
  retraction: RetractionInfo;
  complete: boolean;
  sourcesUnavailable: RetractionSourceUnavailable[];
}> {
  const retraction = await checkRetraction(doi, options);
  return {
    retraction,
    // `complete` means "every source answered, and at least one did". It used
    // to read `isRetracted || checked`, which called a result complete on a
    // positive finding even when another index went unread, and contradicted
    // this function's own docstring. It now tracks `checked` exactly.
    complete: retraction.checked,
    sourcesUnavailable: retraction.sourcesUnavailable,
  };
}

/**
 * Batch check multiple DOIs for retractions.
 *
 * All DOIs share one citing paper (`options.citing`): its Crossref record is
 * fetched at most once for the whole batch, and only if something is flagged; a transient
 * failure of that lookup is asked again by the next flagged reference (0.11.0).
 */
export async function checkMultipleRetractions(
  dois: string[],
  options: RetractionCheckOptions = {}
): Promise<Map<string, RetractionInfo>> {
  const results = new Map<string, RetractionInfo>();
  const resolveCiting = makeCitingResolver(options.citing, options.creds);

  // Process in batches to avoid rate limiting
  const batchSize = 5;
  for (let i = 0; i < dois.length; i += batchSize) {
    const batch = dois.slice(i, i + batchSize);

    const batchResults = await Promise.all(
      batch.map(async (doi) => {
        const info = await checkWithResolver(doi, options, resolveCiting);
        return { doi, info };
      })
    );

    batchResults.forEach(({ doi, info }) => {
      results.set(doi, info);
    });

    // Rate limiting: wait 1 second between batches
    if (i + batchSize < dois.length) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  return results;
}
