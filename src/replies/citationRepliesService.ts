/**
 * Citation Replies Detection Service
 * Detects if papers have author replies or errata/corrections
 */

import type { ReferenceInput } from '../types.js';
import type { MetadataCredentials } from '../http/credentials.js';
import { referenceDoi, referenceDoiRejected } from '../doi/doiShape.js';
import { doiForLookup, NO_DOI_READ } from '../doi/shortDoi.js';
import { crossrefGet } from '../http/crossref.js';
import { cleanDoiInput, compareNoticeDays, doiIdentityKey, formatDateParts, noticeDay } from '../util/normalize.js';
import { sameDoi } from '../abstract/index.js';
import { classifyRequestError, isJsonObject, readRecords, relationDoi, type Unavailable, type UnavailableReason } from '../util/unavailable.js';
import { log } from '../util/log.js';

export interface CitationRepliesIssue {
  type: 'citation-replies';
  severity: 'info' | 'warning';
  code: string;
  description: string;
  location: string;
  suggestion?: string;
  metadata?: {
    doi?: string;
    replyType?: 'errata' | 'reply' | 'comment' | 'response';
    replyCount?: number;
    replyDOI?: string;
    replyDate?: string;
    source?: string;
  };
}

/** Why Crossref could not answer. Every value means "we do not know", never "no replies". */
export type RepliesUnavailableReason = UnavailableReason;

/**
 * Replies, comments and errata for one reference, with COVERAGE. `complete: false` means
 * Crossref was not read (`unavailable` says why), so an empty `issues` is not an all-clear.
 */
export interface RepliesReferenceResult {
  issues: CitationRepliesIssue[];
  complete: boolean;
  unavailable?: { reason: RepliesUnavailableReason; detail?: string };
}

function classifyRepliesError(error: unknown): Unavailable {
  // A Crossref 404 is about Crossref (the DOI is not registered there), not about the paper.
  return classifyRequestError(error, 'not_indexed') as Unavailable;
}

const malformedReplies = (detail: string): RepliesReferenceResult =>
  ({ issues: [], complete: false, unavailable: { reason: 'malformed_response', detail } });

async function checkForReplies(doi: string, creds?: MetadataCredentials): Promise<RepliesReferenceResult> {
  const issues: CitationRepliesIssue[] = [];

  try {
    const response = await crossrefGet(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
      timeout: 5000,
    }, creds);

    const data = response.data?.message;
    if (!isJsonObject(data)) return malformedReplies('Crossref 200 without a work record');
    // A record of another work, or a present field of the wrong shape, is no answer: before
    // 0.5.0 each read as "no replies" (v0.4.0 consult, Sol B1/B4). A record is checked whatever the input's shape (0.6.0: before, a
    // non-DOI-shaped input took any record).
    if (!sameDoi(data.DOI, doi)) {
      return malformedReplies(`Crossref record is for another DOI (${String(data.DOI).slice(0, 80)})`);
    }
    // Each list is read entry by entry: an entry that is not a record with its key field
    // (`[null]`, `{}`) is unreadable, never one reply or one correction, and never erases a
    // finding read from the other entries (consult 2026-12-09, rounds 1 and 2).
    // A `relation` that is not an object makes the relation lists unreadable, not the
    // corrections in `updated-by` (review round 3: it returned before they were read).
    const unreadable: string[] = [];
    const relationBad = data.relation != null && !isJsonObject(data.relation);
    if (relationBad) unreadable.push('relation');
    const relation: Record<string, unknown> = relationBad ? {} : (data.relation ?? {});
    const read = (value: unknown, field: string, name: string) => {
      const r = readRecords(value, field);
      if (r.unreadable) unreadable.push(name);
      return r.records;
    };
    const updatedBy = read(data['updated-by'], 'type', 'updated-by');
    const lists: Record<string, Record<string, any>[]> = {};
    for (const key of ['has-reply', 'has-comment', 'is-reply-to']) lists[key] = read(relation[key], 'id', `relation ${key}`);

    // Replies and comments are Crossref relations (`has-reply`, `has-comment`,
    // `is-reply-to`). Corrections are NOT a relation: Crossref serves them in
    // `updated-by`, like retractions. Before 0.3.0 this read `is-corrected-by` and
    // `is-response-to`, which Crossref rejects as relation types (measured
    // 2026-11-18), so HAS_ERRATA and IS_RESPONSE could never fire.

    // Not `addendum` or `clarification`: they add material and correct nothing.
    const CORRECTION_TYPES = new Set(['correction', 'erratum', 'corrigendum']);
    const correctedBy = updatedBy.filter(
      (u: any) => typeof u?.type === 'string' && CORRECTION_TYPES.has(u.type.toLowerCase()),
    );
    // One notice per DOI however it is written (case, resolver URL), and never the work
    // itself: a record listing only its own DOI as its correction has no errata (review
    // 2026-11-19). A notice with no DOI still counts, once each.
    const ownKey = cleanDoiInput(doi) ? doiIdentityKey(doi) : '';
    // One entry per DOI, its earliest-dated copy (consult 2026-12-10, v0.7.0 round 2: the first
    // copy won, so an undated one hid the date of a dated one).
    // A correction entry dated with the work's own date is that date stamped on the relation, not
    // the notice's (d-1b1787): 10.3390/cells11111822 carries 2022-06-02, its publication day, for
    // the correction 10.3390/cells13080714 published 2024-04-19. Such a date is dropped (absent,
    // never wrong); the notice still counts and is named.
    const ownDates = workDays(data);
    const day = (u: any) => {
      const d = noticeDay(u?.updated);
      return d && isWorkStamp(d, ownDates) ? undefined : d;
    };
    const seen = new Map<string, number>();
    const notices: any[] = [];
    for (const u of correctedBy) {
      const key = cleanDoiInput(u?.DOI) ? doiIdentityKey(u.DOI) : '';
      if (key && key === ownKey) continue;
      const at = key ? seen.get(key) : undefined;
      if (at !== undefined) {
        if (compareNoticeDays(day(u), day(notices[at])) < 0) notices[at] = u;
        continue;
      }
      if (key) seen.set(key, notices.length);
      notices.push(u);
    }
    // Check for errata
    if (notices.length > 0) {
      // The DOI and the date of one notice, the earliest (0.7.0: before, the first listed DOI
      // was paired with the earliest date, which could be another notice's; consult 2026-12-10,
      // v0.7.0 round 1). A stable sort: undated notices keep their order, after the dated ones.
      const first = notices
        .map((u: any) => ({ doi: cleanDoiInput(u?.DOI) || undefined, day: day(u) }))
        .sort((a: { day?: string }, b: { day?: string }) => compareNoticeDays(a.day, b.day))[0];
      const earliest = first?.day;
      issues.push({
        type: 'citation-replies',
        severity: 'warning',
        code: 'HAS_ERRATA',
        description: `This paper has ${notices.length} errata or correction(s)`,
        location: doi,
        suggestion: 'Review the errata to understand what was corrected',
        metadata: {
          doi,
          replyType: 'errata',
          replyCount: notices.length,
          replyDOI: first?.doi as string | undefined,
          replyDate: earliest,
          source: 'CrossRef',
        },
      });
    }

    // Check for author replies
    if (lists['has-reply'].length > 0) {
      const replies = lists['has-reply'];
      issues.push({
        type: 'citation-replies',
        severity: 'info',
        code: 'HAS_AUTHOR_REPLY',
        description: `${replies.length} author reply/replies available`,
        location: doi,
        suggestion: 'Check the author replies for additional context',
        metadata: {
          doi,
          replyType: 'reply',
          replyCount: replies.length,
          replyDOI: relationDoi(replies),
          source: 'CrossRef',
        },
      });
    }

    // Check for comments (can be peer comments)
    if (lists['has-comment'].length > 0) {
      const comments = lists['has-comment'];
      issues.push({
        type: 'citation-replies',
        severity: 'info',
        code: 'HAS_COMMENTS',
        description: `${comments.length} comment(s) on this paper`,
        location: doi,
        suggestion: 'Review comments from other researchers',
        metadata: {
          doi,
          replyType: 'comment',
          replyCount: comments.length,
          replyDOI: relationDoi(comments),
          source: 'CrossRef',
        },
      });
    }

    // Check for responses to comments
    if (lists['is-reply-to'].length > 0) {
      const responseTo = lists['is-reply-to'];
      issues.push({
        type: 'citation-replies',
        severity: 'info',
        code: 'IS_RESPONSE',
        description: 'This is a response/reply to another paper',
        location: doi,
        suggestion: 'Read the original paper to understand the context of this response',
        metadata: {
          doi,
          replyType: 'response',
          replyDOI: relationDoi(responseTo),
          source: 'CrossRef',
        },
      });
    }

    if (unreadable.length > 0) {
      const detail = `Crossref ${unreadable.join(', ')}: an entry is not a readable record`;
      return issues.length > 0 ? { issues, complete: false, unavailable: { reason: 'malformed_response', detail } } : malformedReplies(detail);
    }
    return { issues, complete: true };
  } catch (error) {
    const unavailable = classifyRepliesError(error);
    if (unavailable.reason !== 'not_indexed') log.warn(`Error checking replies for ${doi}:`, unavailable.reason, unavailable.detail ?? '');
    return { issues: [], complete: false, unavailable };
  }
}

/**
 * Check reference for citation replies
 */
/** The work's own dates (`published`, `published-online`, `published-print`, `issued`) as `YYYY[-MM[-DD]]`. */
function workDays(message: Record<string, any>): string[] {
  return (['published', 'published-online', 'published-print', 'issued'] as const)
    .map((f) => formatDateParts(message?.[f]?.['date-parts']?.[0]))
    .filter((d): d is string => !!d);
}

/**
 * Is a notice day one of the work's own dates? The same day as a day-precise date, day 1 of a
 * month-only date, or January 1 of a year-only date: the rule the retraction check applies to
 * entries that name a notice of their own (d-1b1787). A day inside a month-only date is kept:
 * 10.1128/aac.05633-11 (issued 2012-02) has its correction posted online on 2012-02-14.
 */
function isWorkStamp(day: string, ownDates: string[]): boolean {
  if (day.length !== 10) return false;
  return ownDates.some((w) => (w.length === 10 ? w === day : w.length === 7 ? `${w}-01` === day : `${w}-01-01` === day));
}

export async function checkReferenceForReplies(reference: ReferenceInput, creds?: MetadataCredentials): Promise<CitationRepliesIssue[]> {
  return (await checkReferenceForRepliesDetailed(reference, creds)).issues;
}

/**
 * Replies check reporting COVERAGE as well as findings. Prefer this anywhere the result is
 * shown to a user: `checkReferenceForReplies` returns `[]` both when Crossref lists no
 * replies and when Crossref could not be asked (final review 2026-11-20); only this
 * signature can tell them apart. No DOI is not a failure to check: `complete` stays true.
 */
export async function checkReferenceForRepliesDetailed(reference: ReferenceInput, creds?: MetadataCredentials): Promise<RepliesReferenceResult> {
  // A DOI written as a doi.org link that gives none was not checked (0.6.0 review round 6).
  if (referenceDoiRejected(reference)) return { issues: [], complete: false, unavailable: NO_DOI_READ };
  if (!referenceDoi(reference)) return { issues: [], complete: true };
  // A shortDOI is expanded through doi.org (0.6.0); one that cannot be gets no answer.
  const { doi, unexpanded } = await doiForLookup(referenceDoi(reference), creds);
  if (unexpanded) return { issues: [], complete: false, unavailable: unexpanded };
  return checkForReplies(doi, creds);
}

/**
 * Get summary data
 */
export function getSummaryData(issues: CitationRepliesIssue[]): {
  totalIssues: number;
  errata: number;
  authorReplies: number;
  comments: number;
  responses: number;
} {
  return {
    totalIssues: issues.length,
    errata: issues.filter(i => i.code === 'HAS_ERRATA').length,
    authorReplies: issues.filter(i => i.code === 'HAS_AUTHOR_REPLY').length,
    comments: issues.filter(i => i.code === 'HAS_COMMENTS').length,
    responses: issues.filter(i => i.code === 'IS_RESPONSE').length,
  };
}
