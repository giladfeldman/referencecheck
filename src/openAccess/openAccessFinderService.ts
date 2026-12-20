/**
 * Open Access Finder Service
 * Detects if papers are available in open access repositories
 */

import type { ReferenceInput } from '../types.js';
import { doiSkippedNote, referenceDoi, referenceDoiRejected, type SkippedDoiField } from '../doi/doiShape.js';
import { doiForLookup, NO_DOI_READ } from '../doi/shortDoi.js';
import axios from 'axios';
import { sameDoi } from '../abstract/index.js';
import { DEFAULT_POLITE_EMAIL, type MetadataCredentials } from '../http/credentials.js';
import { classifyRequestError, expect200, isJsonObject, type Unavailable } from '../util/unavailable.js';
import { log } from '../util/log.js';

export interface OpenAccessIssue {
  type: 'open-access';
  severity: 'info';
  code: string;
  description: string;
  location: string;
  suggestion?: string;
  metadata?: {
    doi?: string;
    /** Unpaywall's `oa_status`; absent when Unpaywall gave none. A closed paper gives no issue at all. */
    openAccessStatus?: 'gold' | 'hybrid' | 'bronze' | 'green';
    url?: string;
    version?: string;
    license?: string;
    source?: string;
  };
}

/**
 * Open-access check for one reference, with COVERAGE. `complete: false` means Unpaywall gave no
 * answer (`unavailable` says why), so an empty `issues` is "could not check", not "closed".
 */
export interface OpenAccessReferenceResult {
  /** The DOI fields written before the one checked and not read as its DOI (0.12.0, d-d13463; `skippedDoiFields`). */
  doiSkipped?: SkippedDoiField[];
  issues: OpenAccessIssue[];
  complete: boolean;
  unavailable?: Unavailable;
}

/**
 * The contact email Unpaywall requires: `creds.unpaywallEmail`, else `creds.contactEmail`, else
 * DEFAULT_POLITE_EMAIL. Before 0.5.0 a fixed address was sent whatever the caller supplied.
 */
export function getUnpaywallEmail(creds?: MetadataCredentials): string {
  return creds?.unpaywallEmail || creds?.contactEmail || DEFAULT_POLITE_EMAIL;
}

type OaAnswer = { issue: OpenAccessIssue | null } | { unavailable: Unavailable };

/** Ask Unpaywall about one DOI. */
async function checkOpenAccessStatus(doi: string, creds?: MetadataCredentials): Promise<OaAnswer> {
  try {
    const response = await axios.get(`https://api.unpaywall.org/v2/${encodeURIComponent(doi)}`, {
      params: { email: getUnpaywallEmail(creds) },
      timeout: 5000,
    });
    expect200(response);

    const data = response.data;
    // Only Unpaywall's own record of this DOI is an answer: a 200 without one, or a record
    // whose `is_oa` is not a boolean, used to read as "not open access".
    if (!isJsonObject(data) || typeof data.is_oa !== 'boolean') {
      return { unavailable: { reason: 'malformed_response', detail: 'Unpaywall 200 without a record' } };
    }
    // The record must name this DOI: a record with no DOI, or a DOI that is not a string, is
    // not shown to be about this work (before 0.5.0 it was read; consult 2026-12-09).
    if (typeof data.doi !== 'string' || !sameDoi(data.doi, doi)) {
      return { unavailable: { reason: 'malformed_response', detail: `Unpaywall record is not for this DOI (${String(data.doi).slice(0, 80)})` } };
    }

    // Check if paper is available
    if (!data.is_oa) {
      return { issue: null }; // Paper is not open access
    }

    // The OA type is Unpaywall's own `oa_status` (gold, hybrid, bronze, green). Before v0.3.0
    // review 12 it was guessed from journal_is_oa, else "green", so every bronze and hybrid paper
    // was reported as green. No oa_status: the type is not reported, never guessed.
    const OA_TYPES = ['gold', 'hybrid', 'bronze', 'green'] as const;
    const oaType = OA_TYPES.find((t) => t === data.oa_status);

    // Get best OA location
    let bestUrl = null;
    let bestVersion = null;
    if (data.best_oa_location) {
      bestUrl = data.best_oa_location.url;
      bestVersion = data.best_oa_location.version;
    }

    return { issue: {
      type: 'open-access',
      severity: 'info',
      code: 'OA_AVAILABLE',
      description: oaType ? `This paper is available as ${oaType.toUpperCase()} open access` : 'This paper is available as open access (type not reported)',
      location: doi,
      suggestion: bestUrl ? `Access the paper at: ${bestUrl}` : 'Check institutional repository for access',
      metadata: {
        doi,
        openAccessStatus: oaType,
        url: bestUrl || undefined,
        version: bestVersion || undefined,
        license: data.best_oa_location?.license || undefined,
        source: 'Unpaywall',
      },
    } };
  } catch (error) {
    // A 404 is Unpaywall not knowing the DOI (not "closed"): could not check. Only Unpaywall's
    // own 404 says that: its framework's default page, the same for every unknown DOI (measured
    // 2026-12-10). A proxy's page or a gateway's JSON 404 is no answer about the DOI (d-ee7580).
    const body = (error as any)?.response?.data;
    // The page as a whole, served as HTML: its title, heading and visible text must be exactly
    // the framework's page, so a proxy page quoting the same sentence, a plain-text message, a
    // response with no media type, or markers inside a comment, script, style or template (never
    // shown; d-19219f) are not it
    // (consult 2026-12-10, v0.7.0 rounds 1-5). A gateway serving this exact page as HTML cannot
    // be told apart; both outcomes carry `complete: false`.
    const type = String((error as any)?.response?.headers?.['content-type'] ?? '');
    const markup = typeof body === 'string'
      ? body.replace(/<!--[\s\S]*?(?:-->|$)/g, ' ').replace(/<(script|style|template)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ').toLowerCase().split(/\s+/).join(' ')
      : '';
    const visible = markup.replace(/<[^<>]*>/g, ' ').split(/\s+/).join(' ').trim();
    const ownMiss = /^\s*text\/html\s*(?:;|$)/i.test(type) && markup.includes('<title>404 not found</title>')
      && markup.includes('<h1>not found</h1>')
      && visible === '404 not found not found the requested url was not found on the server. if you entered the url manually please check your spelling and try again.';
    const unavailable = (ownMiss || (error as any)?.response?.status !== 404
      ? classifyRequestError(error, 'not_indexed')
      : { reason: 'http_error', detail: '404 that is not Unpaywall answering' }) as Unavailable;
    if (unavailable.reason !== 'not_indexed') log.warn(`Error checking open access for ${doi}:`, unavailable.reason, unavailable.detail ?? '');
    return { unavailable };
  }
}

/**
 * Check reference for open access availability
 */
export async function checkReferenceForOpenAccess(reference: ReferenceInput, creds?: MetadataCredentials): Promise<OpenAccessIssue[]> {
  return (await checkReferenceForOpenAccessDetailed(reference, creds)).issues;
}

/**
 * Open-access check reporting COVERAGE as well as findings. Prefer this anywhere the result is
 * shown to a user: `checkReferenceForOpenAccess` returns `[]` both for "not open access" and for
 * "Unpaywall could not be asked". No DOI is not a failure to check: `complete` stays true.
 */
export async function checkReferenceForOpenAccessDetailed(
  reference: ReferenceInput,
  creds?: MetadataCredentials,
): Promise<OpenAccessReferenceResult> {
  return { ...(await openAccessForReference(reference, creds)), ...doiSkippedNote(reference) };
}

async function openAccessForReference(
  reference: ReferenceInput,
  creds?: MetadataCredentials,
): Promise<OpenAccessReferenceResult> {
  // A DOI written as a doi.org link that gives none was not checked (0.6.0 review round 6).
  if (referenceDoiRejected(reference)) return { issues: [], complete: false, unavailable: NO_DOI_READ };
  if (!referenceDoi(reference)) return { issues: [], complete: true };
  // A shortDOI is expanded through doi.org (0.6.0); one that cannot be gets no answer.
  const { doi, unexpanded } = await doiForLookup(referenceDoi(reference), creds);
  if (unexpanded) return { issues: [], complete: false, unavailable: unexpanded };
  const answer = await checkOpenAccessStatus(doi, creds);
  if ('unavailable' in answer) return { issues: [], complete: false, unavailable: answer.unavailable };
  return { issues: answer.issue ? [answer.issue] : [], complete: true };
}

/**
 * Get summary counts
 */
export function getSummaryData(issues: OpenAccessIssue[]): {
  openAccessCount: number;
  goldOA: number;
  hybridOA: number;
  greenOA: number;
  bronzeOA: number;
  /** Open, but Unpaywall gave no type: the type counts sum to openAccessCount. */
  unknownOA: number;
} {
  const statuses = issues
    .map(i => i.metadata?.openAccessStatus)
    .filter(Boolean);

  return {
    openAccessCount: issues.length,
    goldOA: statuses.filter(s => s === 'gold').length,
    hybridOA: statuses.filter(s => s === 'hybrid').length,
    greenOA: statuses.filter(s => s === 'green').length,
    bronzeOA: statuses.filter(s => s === 'bronze').length,
    unknownOA: issues.length - statuses.length,
  };
}
