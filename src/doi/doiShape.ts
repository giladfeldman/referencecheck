/**
 * DOI-shape validation helpers, first copied from the Scimeto worker during the
 * Wave 3 extraction. The worker no longer keeps a copy (2026-11-18: it imports
 * these from referencecheck), so this is the one definition.
 *
 * Both read the DOI through `cleanDoiInput`, like every other DOI reader in the
 * library: before 2026-11-18 `https://doi.org/10.1037/x` was "malformed" here
 * while `validateDOI` accepted it — one input, two readings.
 */
import type { ReferenceInput } from '../types.js';
import { cleanDoiInput, DOI_SHAPE, parseDoi, resolverLinkWritesDoiGivingNone } from '../util/normalize.js';
import { doiRegistrant } from './registrants.js';
import { resolverLinkLeadsElsewhere } from '../util/unavailable.js';

/**
 * True when `doi` is not DOI-shaped at all: empty, or neither the full shape
 * (`10.<registrant>/<suffix>`, `DOI_SHAPE`) nor a shortDOI (`10/<token>`).
 *
 * It is a SHAPE test only. A truncated DOI that still has the shape, such as
 * '10.1037/0' or '10.1146/annurev', is NOT flagged: whether such a DOI names a
 * work is for `validateDOI` (Crossref, then the doi.org resolver) to answer.
 */
export function isMalformedDoi(doi: string): boolean {
  if (typeof doi !== 'string') return true;
  // The shared parse: the full shape ('10.<registrant>/<suffix>') or a shortDOI ('10/<token>').
  const { shape } = parseDoi(doi);
  return shape !== 'full' && shape !== 'short';
}

/**
 * Returns true for the short-DOI form (`10/<token>`) — a redirect alias
 * issued by shortdoi.org, NOT a canonical DOI. Replication lookup should
 * skip these because (a) the doi plugin owns short-DOI resolution, and
 * (b) OpenAlex citation-graph queries for unresolved short-DOIs return
 * noisy or contaminated candidate sets (audit 2026-04-25 finding #12:
 * 7 distinct short-DOIs all returned the identical 7-study set).
 */
export function isShortFormDoi(doi: string): boolean {
  if (typeof doi !== 'string') return false;
  return parseDoi(doi).shape === 'short';
}

/**
 * One work's DOI without its version ending, for registrants that mint one DOI per version
 * (the `version` rows of `DOI_REGISTRANTS`, src/doi/registrants.ts): bioRxiv/medRxiv/openRxiv
 * `...123v2`, Preprints.org `.v3`, Research Square `/v2`, ChemRxiv `/v2` `.v2` `-v2`, Cambridge
 * Open Engage `-v2`, Authorea `/v2`, TechRxiv `.v2` `/v3`, PsyArXiv and the other OSF servers
 * `osf.io/qyt2v_v2`, figshare `.v1`, PeerJ Preprints `...1097v2`. Under any other registrant a version-like ending is part
 * of the DOI: `10.5555/a.v1` and `10.5555/a.v2` are two works. Case-insensitive; the rest of
 * the DOI is returned as given.
 */
export function doiWithoutVersion(doi: string): string {
  const version = doiRegistrant(doi)?.version;
  return version ? doi.replace(version, '') : doi;
}


/**
 * The DOIs a reference carries, in the order every check reads them (0.6.0, d-cc5613): the
 * `doi` field, then the DOI in a doi.org link in `url`, then `suggested_doi`. Each cleaned
 * (`cleanDoiInput`); a field that is empty, or a `url` that is not a doi.org link, is left out.
 * One list for every check: before 0.6.0 the preprint check read a doi.org `url` and the
 * replies, expression-of-concern, open-access and journal checks did not, so a reference whose
 * only DOI was in its link read as "no DOI" (checked, clean) in four checks of five.
 */
export function referenceDoiCandidates(
  reference: Pick<ReferenceInput, 'doi' | 'suggested_doi' | 'url'>,
): Array<{ field: 'doi' | 'url' | 'suggested_doi'; doi: string }> {
  // A doi.org link that leads elsewhere ("https://doi.org/10.1/%2e%2e/help") gives no DOI, in
  // whichever field it is written (0.6.0 review; round 2: in `doi` it was read as 10.1/../help).
  // A link inside a `doi:` label is a link too (0.6.0 review round 4: the label hid it).
  const isLink = (v: unknown): v is string => typeof v === 'string' && parseDoi(v).link;
  const read = (v: unknown) => (isLink(v) && resolverLinkLeadsElsewhere(v) ? undefined : v);
  const url = isLink(reference?.url) ? reference.url : undefined;
  return ([['doi', reference?.doi], ['url', url], ['suggested_doi', reference?.suggested_doi]] as const)
    .map(([field, v]) => ({ field, doi: cleanDoiInput(read(v) as string | null | undefined) }))
    // A doi.org link in `url` to a page that is no DOI ("https://doi.org/help", also inside a
    // `doi:` label) gives none (0.6.0 review round 5: its page name was looked up as a DOI).
    .filter((c) => c.doi && (c.field !== 'url' || /^10[./]/u.test(c.doi)));
}

/** A DOI field written before the one the checks read, and not read as its DOI (0.12.0, d-d13463). */
export interface SkippedDoiField {
  field: 'doi' | 'url';
  /** What the field holds, as written (up to 200 characters). */
  written: string;
}

/**
 * The fields a reference wrote a DOI in before the one its checks read (`referenceDoi`), when
 * they were not read as that DOI: a `doi` that is no DOI ("n/a", a doi.org link to a help page),
 * or a shortDOI passed over for a full DOI in `suggested_doi` or the link. Empty when the DOI
 * checked is the first one written, or none is. A `url` counts only when it is a doi.org link;
 * a publisher page holds no DOI. Every per-reference check reports this as `doiSkipped`, so its
 * answer about a DOI the author did not write there is not silent (consult 2026-12-10 v0.6.0
 * round 6, Sonnet 1).
 */
export function skippedDoiFields(
  reference: Pick<ReferenceInput, 'doi' | 'suggested_doi' | 'url'>,
  usedField: 'doi' | 'url' | 'suggested_doi' | undefined = referenceDoiCandidates(reference).find((c) => c.doi === referenceDoi(reference))?.field,
): SkippedDoiField[] {
  const before = usedField === 'url' ? ['doi'] as const : usedField === 'suggested_doi' ? ['doi', 'url'] as const : [];
  const out: SkippedDoiField[] = [];
  for (const field of before) {
    const v = reference?.[field];
    if (typeof v !== 'string' || !v.trim()) continue;
    if (field === 'url' && !parseDoi(v).link) continue;
    out.push({ field, written: v.trim().slice(0, 200) });
  }
  return out;
}

/** `{ doiSkipped }` when a check read a later DOI field than one written, else `{}`. */
export function doiSkippedNote(reference: Pick<ReferenceInput, 'doi' | 'suggested_doi' | 'url'>, usedField?: 'doi' | 'url' | 'suggested_doi'): { doiSkipped?: SkippedDoiField[] } {
  const skipped = skippedDoiFields(reference, usedField);
  return skipped.length ? { doiSkipped: skipped } : {};
}

/**
 * True when the reference has no DOI to check but one was written: a `doi`, `url` or
 * `suggested_doi` that is a doi.org link giving no DOI (`parseDoi(v).elsewhere`). Such a
 * reference was not checked; it is not "no DOI, nothing to check" (0.6.0 review round 6: the
 * open-access, replies, expression-of-concern, preprint and journal checks read it as clean).
 */
export function referenceDoiRejected(reference: Pick<ReferenceInput, 'doi' | 'suggested_doi' | 'url'>): boolean {
  if (referenceDoi(reference)) return false;
  // In `url` only a link written as a DOI that leads elsewhere: a doi.org web page there ("/help",
  // "/./", the DOI Handbook) is a plain address, no DOI written (0.6.0 review rounds 7 and 8).
  const url = reference?.url;
  return [reference?.doi, reference?.suggested_doi].some((v) => typeof v === 'string' && parseDoi(v).elsewhere)
    || (typeof url === 'string' && resolverLinkWritesDoiGivingNone(url));
}

/**
 * The DOI a reference is checked under, cleaned: the first of `referenceDoiCandidates` (`doi`,
 * a doi.org `url`, `suggested_doi`) with the full DOI shape (`DOI_SHAPE`); else the first short
 * DOI (`10/abc`); else the first one written, so the lookup still runs and reports what it
 * found; '' when none is written. When two are full DOIs the earlier wins, even if they differ:
 * what the author wrote outranks a suggestion.
 *
 * Before 0.3.0 every per-reference service read `reference.doi || reference.suggested_doi`:
 * a junk `doi` ("n/a") hid a valid `suggested_doi`, the junk was looked up, and its 404 read
 * as "nothing found" (final review 2026-11-20). Before 0.6.0 the `url` was not read here.
 */
export function referenceDoi(reference: Pick<ReferenceInput, 'doi' | 'suggested_doi' | 'url'>): string {
  const written = referenceDoiCandidates(reference).map((c) => c.doi);
  return written.find((d) => DOI_SHAPE.test(d)) ?? written.find((d) => !isMalformedDoi(d)) ?? written[0] ?? '';
}
