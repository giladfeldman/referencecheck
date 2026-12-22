/**
 * Preprint Publication Detection Service
 * Detects if references are preprints that have been published elsewhere
 */

import type { ReferenceInput } from '../types.js';
import { doiRegistrant, OSF_PREPRINT_SLUGS } from '../doi/registrants.js';
import { crossrefGet } from '../http/crossref.js';
import { cleanDoiInput, DOI_SHAPE, formatDateParts, parseDoi, SHORT_DOI } from '../util/normalize.js';
import { sameDoi } from '../abstract/index.js';
import { classifyRequestError, isCrossrefOwnMiss, isJsonObject, isWebAddress, readRecords, relationDoi, type Unavailable } from '../util/unavailable.js';
import { log } from '../util/log.js';
import { doiNotes, doiResolverLink, NO_DOI_READ, referenceForLookup, type ReferenceDoiRead } from '../doi/shortDoi.js';
import { shortDoiRelation } from '../doi/relationShortDoi.js';
import { doiSkippedNote, referenceDoiCandidates, referenceDoiRejected, type SkippedDoiField } from '../doi/doiShape.js';

/**
 * A word of citation text with every doi.org link in it that gives no DOI cut out, each judged by
 * the shared DOI reader. A link may start anywhere a word may (0.6.0 review rounds 11-12: a pattern
 * of its own missed an encoded host and cut a `user@` prefix, and whole words missed a link glued
 * to text before it, as in "Available:https://..."). A scheme starts a link whatever comes before
 * it. A rejected link runs to the end of the word, as the URL parser reads it (a comma, semicolon
 * or bracket is part of a link: round 14 found a comma in the query read as the link's end), except
 * that it ends at the bracket closing one opened before it in the same word, as in
 * "(https://doi.org/help)https://arxiv.org/..." (round 13: the arXiv link was cut with it).
 * Pinned in docs/relation-links.md.
 */
const LINK_HEAD = 256;
function dropRejectedLinks(word: string): string {
  // One pass. Only brackets in the text kept count: one opened before a cut link still ends a
  // later one (round 15: "((https://doi.org/help)https://doi.org/help)https://arxiv.org/..."), and
  // one inside a cut link is gone with it (round 16: a "[" in a cut link's query ended the next).
  const open: string[] = [];
  let out = '';
  let i = 0;
  while (i < word.length) {
    const scheme = /^https?:/iu.test(word.slice(i, i + 6));
    const mayStart = i === 0 || scheme || !/[A-Za-z0-9.%-]/u.test(word[i - 1]);
    // Whether a resolver link starts here is read from a bounded prefix by the same reader (its
    // labels and host fit in far fewer characters), so a long word is not re-read whole at every
    // delimiter (d-9bc42b: 32,000 characters of "/a" took 661 ms, growing four-fold per doubling).
    if (mayStart && parseDoi(word.slice(i, i + LINK_HEAD)).link && parseDoi(word.slice(i)).elsewhere) {
      out += ' ';
      const end = closingBracket(word, i, open[open.length - 1]);
      if (end < 0) return out;
      i = end;
      continue;
    }
    const c = word[i];
    if (c in CLOSES) open.push(c);
    else if (open.length && c === CLOSES[open[open.length - 1]]) open.pop();
    out += c;
    i++;
  }
  return out;
}

/** Citation text with every doi.org link that gives no DOI cut out (see dropRejectedLinks). */
function withoutRejectedLinks(text: string): string {
  return joinSplitResolverLinks(text).replace(/[^\s<>"]+/gu, (word) => dropRejectedLinks(word));
}

/**
 * A scheme and host broken by a tab or line break ("https://d<TAB>oi.org/…"), as far as the path.
 * The field reader drops such characters there, as the URL parser does (normalize.ts), so the text
 * judges the same link whole (d-f299d6, consult 0.6.0 round 13: the text cut it into two words and
 * read a server name in its path as preprint evidence). Joined only when the result is a doi.org
 * link: a tab after another site's host still separates two things.
 */
const SPLIT_LINK = /h[\t\n\r]*t[\t\n\r]*t[\t\n\r]*p[\t\n\r]*(?:s[\t\n\r]*)?:[\/\\\t\n\r]*[^\/\\?#\s<>"]*(?:[\t\n\r]+[^\/\\?#\s<>"]*)+/giu;
function joinSplitResolverLinks(text: string): string {
  return text.replace(SPLIT_LINK, (m) => {
    const joined = m.replace(/[\t\n\r]/gu, '');
    return joined !== m && parseDoi(joined).link ? joined : m;
  });
}

const CLOSES: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

/** Where `opener`, left open in the kept text before `start`, closes, counting nesting; -1 if none. */
function closingBracket(word: string, start: number, opener: string | undefined): number {
  if (!opener) return -1;
  let depth = 1;
  for (let j = start; j < word.length; j++) {
    if (word[j] === opener) depth++;
    else if (word[j] === CLOSES[opener] && --depth === 0) return j;
  }
  return -1;
}

/** The first usable web address, a page before a site's home page (round 14). */
function pickWebAddress(ids: readonly string[]): string | undefined {
  const usable = ids.filter(isWebAddress);
  return usable.find((u) => new URL(u).pathname !== '/') ?? usable[0];
}

export interface PreprintIssue {
  type: 'preprint-status';
  severity: 'warning' | 'info';
  code: string;
  description: string;
  location: string;
  suggestion?: string;
  metadata?: {
    doi?: string;
    preprintServer?: string;
    preprintDate?: string;
    publishedDOI?: string;
    source?: string;
  };
}

/**
 * Heuristic preprint detector — recognises well-known preprint servers from
 * DOI prefix or URL patterns BEFORE we hit CrossRef. CrossRef sometimes does
 * not tag preprints as `type='posted-content'` (e.g. SSRN works via the
 * 10.2139/ssrn. prefix are still 'journal-article' typed in their metadata),
 * so audit found false-negatives where SSRN/PsyArXiv preprints went unflagged.
 *
 * γ' fix: cover the common cases by pattern. Returns the preprint server
 * name if recognised, or null otherwise. DOI prefixes live in the one registrant list
 * (src/doi/registrants.ts); a URL pattern names the same server as that list (bioRxiv and
 * medRxiv share one DOI prefix, so the list names them together; a parity test checks every
 * name both ways). A URL pattern is read only when the reference has no full DOI.
 */
/**
 * A preprint server's address as the host of a link or a bare address: not inside a longer name or
 * link, with any subdomains, and not followed by more of a name ("example.org/?ref=arxiv.org"
 * and "osf.io/preprints/osf-x" are no preprint links; v0.11.0, d-6668a6, d-e03228).
 */
function host(address: string): RegExp {
  // A bare address: not after a letter, digit or a character that continues a link ("=", "/", "?",
  // "&", ".", …); any other character may end the text before it, including ")" and ":"
  // ("…help)https://arxiv.org", "Available:https://arxiv.org"; a v0.11.0 draft accepted only space
  // and opening brackets). A link written with its scheme may follow a word or a full stop too, as
  // deposited references glue them ("Retrieved fromhttps://papers.ssrn.com/…" in 10.1111/mila.12226,
  // "…effect.http://ssrn.com/…" in 10.1111/pops.12093; consult 2026-12-20), but not a character that
  // puts it inside another link ("?u=https://arxiv.org"). And not followed by more of a host name
  // ("arxiv.org.example.org").
  return new RegExp(
    String.raw`(?:(?<![\/=?&%#@~+])https?:\/\/|(?<![\p{L}\p{N}_.\-\/=?&%#@~+]))(?:[\w-]+\.)*` + address + String.raw`(?![\w-]|\.[\p{L}\p{N}])`,
    'iu',
  );
}

/** OSF servers whose preprints carry the OSF Preprints DOI prefix 10.31219 (registrants.ts). */
const OSF_PREPRINTS_DOI_SERVERS: ReadonlySet<string> = new Set(['Law Archive', 'Accounting Research & Thought', 'CoP', 'NewAddictionsX']);

export const KNOWN_PREPRINT_URL_PATTERNS: ReadonlyArray<{ pattern: RegExp; server: string }> = [
  { pattern: host(String.raw`psyarxiv\.com`), server: 'PsyArXiv' },
  { pattern: host(String.raw`arxiv\.org`), server: 'arXiv' },
  { pattern: host(String.raw`biorxiv\.org`), server: 'bioRxiv' },
  { pattern: host(String.raw`medrxiv\.org`), server: 'medRxiv' },
  { pattern: host(String.raw`socarxiv\.org`), server: 'SocArXiv' },
  { pattern: host(String.raw`engrxiv\.org`), server: 'engrXiv' },
  { pattern: host(String.raw`chemrxiv\.org`), server: 'ChemRxiv' },
  { pattern: host(String.raw`eartharxiv\.org`), server: 'EarthArXiv' },
  { pattern: host(String.raw`preprints\.org`), server: 'Preprints.org' },
  // OSF servers' own addresses, each measured 2026-11-20 to redirect to osf.io/preprints/<slug>
  // (socarxiv.org and psyarxiv.com above). Other OSF servers are read from the osf.io address.
  { pattern: host(String.raw`edarxiv\.org`), server: 'EdArXiv' },
  { pattern: host(String.raw`paleorxiv\.org`), server: 'PaleorXiv' },
  { pattern: host(String.raw`biohackrxiv\.org`), server: 'BioHackrXiv' },
  // Measured 2026-12-19: ecsarxiv.org redirects to osf.io/preprints/ecsarxiv, frenxiv.org serves
  // Frenxiv itself, marxiv.org and arabixiv.org redirect to the server's Zenodo community. Not
  // listed, though OSF still names them: agrixiv.org and mediarxiv.org now serve unrelated sites,
  // lawarxiv.org does not answer, mindrxiv.org is 404. indiarxiv.org shows a robot check, but
  // Crossref's own IndiaRxiv records point there (10.35543/indiarxiv14 -> indiarxiv.org/index.php/
  // ops/preprint/view/14; read 2026-12-20, consult round 3).
  { pattern: host(String.raw`indiarxiv\.org`), server: 'IndiaRxiv' },
  // Off-OSF homes named by Crossref's own resource URLs (consult 2026-12-20 round 4): IndiaRxiv's
  // earlier OJS repository (10.35543/indiarxiv.50) and AgriXiv's CABI pages (10.31220/agriRxiv.2020.00019).
  { pattern: host(String.raw`ops\.iihr\.res\.in\/index\.php\/indiarxiv`), server: 'IndiaRxiv' },
  { pattern: host(String.raw`cabidigitallibrary\.org\/doi\/(?:abs\/|full\/|pdf\/|epdf\/)?10\.31220\/agrirxiv\.\d{4}\.\d+`), server: 'AgriXiv' },
  // agriRxiv's earlier CABI search page (reference 65 of 10.3390/ani13020234; the domain has since
  // changed hands, so only this path), its mirror, and SportRxiv's own server (round 5).
  { pattern: host(String.raw`agrirxiv\.org\/search-details`), server: 'AgriXiv' },
  { pattern: host(String.raw`agrixiv\.agrijournal\.com\.cn`), server: 'AgriXiv' },
  { pattern: host(String.raw`sportrxiv\.org`), server: 'SportRxiv' },
  { pattern: host(String.raw`ecsarxiv\.org`), server: 'ECSarXiv' },
  { pattern: host(String.raw`frenxiv\.org`), server: 'Frenxiv' },
  { pattern: host(String.raw`marxiv\.org`), server: 'MarXiv' },
  { pattern: host(String.raw`arabixiv\.org`), server: 'Arabixiv' },
  // osf.io/preprints/<slug>, one per OSF server in the registrant list.
  ...OSF_PREPRINT_SLUGS.map(({ slug, server }) => ({ pattern: host(String.raw`osf\.io\/preprints\/` + slug), server })),
  { pattern: host(String.raw`ecoevorxiv\.org`), server: 'EcoEvoRxiv' },
  { pattern: host(String.raw`ssrn\.com`), server: 'SSRN' },
  { pattern: host(String.raw`researchsquare\.com`), server: 'Research Square' },
  { pattern: host(String.raw`techrxiv\.org`), server: 'TechRxiv' },
  { pattern: host(String.raw`authorea\.com`), server: 'Authorea' },
  { pattern: host(String.raw`cambridge\.org\/engage`), server: 'Cambridge Open Engage' },
  // From the posted-content census (d-6daa91), each cited by a real reference: SAGE Advance, and
  // PeerJ Preprints (only /preprints/: peerj.com also serves PeerJ's journals).
  { pattern: host(String.raw`advance\.sagepub\.com`), server: 'Advance' },
  { pattern: host(String.raw`peerj\.com\/preprints`), server: 'PeerJ Preprints' },
];

export function detectKnownPreprintFromDoi(doi: string | null | undefined): string | null {
  // cleanDoiInput drops what the citation put after the DOI ("...002386).", " [preprint]"),
  // so this test and the Crossref fallback read the same DOI.
  const clean = cleanDoiInput(doi);
  if (!clean) return null;
  // The one registrant list (src/doi/registrants.ts), shared with deduplication's
  // version rule; a registrant without a server name (figshare) is not a preprint.
  return doiRegistrant(clean)?.server ?? null;
}

export function detectKnownPreprintFromText(text: string | null | undefined): string | null {
  if (!text) return null;
  // A doi.org link that gives no DOI is no evidence, in this public helper too (0.6.0 review
  // round 15: it read a server from such a link's query that the detailed check had cut).
  const read = withoutRejectedLinks(text);
  for (const { pattern, server } of KNOWN_PREPRINT_URL_PATTERNS) {
    if (pattern.test(read)) return server;
  }
  return null;
}

/**
 * Preprint check for one reference, with COVERAGE. `complete: false` means no source could
 * decide (Crossref unreachable or without a record, and no preprint link or prefix to read):
 * an empty `issues` is then "could not check", never "not a preprint". `unavailable` says why.
 */
export interface PreprintReferenceResult {
  /** The DOI fields written before the one checked and not read as its DOI (0.12.0, d-d13463; `skippedDoiFields`). */
  doiSkipped?: SkippedDoiField[];
  /** The DOI checked and how it was read from the reference (0.12.0, d-7a322a). */
  doiRead?: ReferenceDoiRead;
  issues: PreprintIssue[];
  complete: boolean;
  unavailable?: Unavailable;
}

// `incomplete`: a finding was read, but a sibling relation entry could not be (review round 2).
type StatusAnswer = { issue: PreprintIssue | null; answered: true; incomplete?: Unavailable } | { issue: null; answered: false; unavailable: Unavailable };
const notAnswered = (reason: Unavailable['reason'], detail?: string): StatusAnswer =>
  ({ issue: null, answered: false, unavailable: { reason, detail } });

/** The first relation entry declaring a DOI other than `self` (a self-reference names nothing). */
// reason: Crossref relation records are untyped JSON; relationDoi type-checks each entry.
function otherRelationDoi(records: readonly any[], self: string): string | undefined {
  for (const r of records) {
    const d = relationDoi([r]);
    if (d && !sameDoi(d, self)) return d;
  }
  return undefined;
}

/**
 * Does `target`'s Crossref record name `source` in has-preprint? true / false, or why it could
 * not be read (a target Crossref does not hold is `false`: nothing names the source back).
 */
async function namesBack(target: string, source: string): Promise<boolean | Unavailable> {
  try {
    const response = await crossrefGet(`https://api.crossref.org/works/${encodeURIComponent(target)}`, { timeout: 5000 });
    const data = response.data?.message;
    if (!isJsonObject(data) || !sameDoi(data.DOI, target)) {
      return { reason: 'malformed_response', detail: `Crossref gave no record of the published version ${target}` };
    }
    if (data.relation !== undefined && !isJsonObject(data.relation)) {
      return { reason: 'malformed_response', detail: `Crossref relation of the published version ${target} is not an object` };
    }
    const back = readRecords((data.relation ?? {})['has-preprint'], 'id');
    if (back.records.some((r: any) => sameDoi(relationDoi([r]), source))) return true;
    // An entry naming the source by its shortDOI names it too (0.12.0, d-ccd7b2).
    if (sameDoi(await shortDoiRelation(back.records, target), source)) return true;
    return back.unreadable ? { reason: 'malformed_response', detail: `Crossref has-preprint of ${target} has an unreadable entry` } : false;
  } catch (error) {
    const u = classifyRequestError(error, 'not_indexed', isCrossrefOwnMiss) as Unavailable;
    if (u.reason === 'not_indexed') return false;
    return { reason: u.reason, detail: `published version ${target} could not be read${u.detail ? `: ${u.detail}` : ''}` };
  }
}

/**
 * The published version a known-server preprint's own Crossref record names (is-preprint-of,
 * another DOI). `undefined` with no `unavailable`: Crossref holds no record or names none.
 */
async function publishedVersionOf(doi: string): Promise<{ published?: string; unavailable?: Unavailable }> {
  try {
    const response = await crossrefGet(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, { timeout: 5000 });
    const data = response.data?.message;
    if (!isJsonObject(data) || !sameDoi(data.DOI, doi)) {
      return { unavailable: { reason: 'malformed_response', detail: 'Crossref gave no record of this preprint, so its published version was not read' } };
    }
    if (data.relation !== undefined && !isJsonObject(data.relation)) {
      return { unavailable: { reason: 'malformed_response', detail: 'Crossref relation of this preprint is not an object, so its published version was not read' } };
    }
    const records = readRecords((data.relation ?? {})['is-preprint-of'], 'id').records;
    return { published: otherRelationDoi(records, doi) ?? await shortDoiRelation(records, doi) };
  } catch (error) {
    const u = classifyRequestError(error, 'not_indexed', isCrossrefOwnMiss) as Unavailable;
    if (u.reason === 'not_indexed') return {};
    return { unavailable: { reason: u.reason, detail: `its published version was not read${u.detail ? `: ${u.detail}` : ''}` } };
  }
}

/**
 * Ask Crossref whether a DOI is a preprint. `answered` is false when Crossref could not say:
 * the DOI is not indexed there (404: DataCite, OSF, Zenodo DOIs), the request failed, or the
 * answer was not a record of this DOI. A record that is not a preprint is `answered: true, issue: null`.
 */
async function checkPreprintStatus(doi: string): Promise<StatusAnswer> {
  try {
    // Use CrossRef API to check if this is a preprint
    const response = await crossrefGet(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
      timeout: 5000,
    });

    // A 200 without a work record is not an answer (v0.3.0 review 6).
    const data = response.data?.message;
    if (!isJsonObject(data)) return notAnswered('malformed_response', 'Crossref 200 without a work record');
    if (!sameDoi(data.DOI, doi)) return notAnswered('malformed_response', `Crossref record is for another DOI (${String(data.DOI).slice(0, 80)})`);
    // A `relation` that is not an object makes every relation list unreadable, but not the
    // record's own type (review round 3: it returned before the type was read).
    const relationBad = data.relation !== undefined && !isJsonObject(data.relation);
    // Relation lists are read entry by entry: an entry must be a record with an id. An
    // unreadable entry never means "no preprint", and never erases what the readable entries
    // or the record's own type say (consult 2026-12-09, review round 2).
    const relation = relationBad ? {} : (data.relation ?? {});
    const isPreprintOf = readRecords(relation['is-preprint-of'], 'id');
    const hasPreprint = readRecords(relation['has-preprint'], 'id');
    // A declared DOI that is no DOI (a lone surrogate, junk) is unreadable too (0.6.0 review round 4).
    // In either direction (round 5: a `has-preprint` entry was not checked); a shortDOI is no
    // malformed id (round 5: one was called malformed; it is not expanded here, d-logged).
    // Any entry holding a doi.org link that gives no DOI is unreadable too, whatever its id-type
    // (round 6: a `uri` entry's link was taken as a web address after the DOI reader rejected it).
    // reason: Crossref relation records are untyped JSON; `id` and `id-type` are type-checked below.
    const badDoiId = [...isPreprintOf.records, ...hasPreprint.records].some((r: any) =>
      (String(r?.['id-type']).toLowerCase() === 'doi' && relationDoi([r]) === undefined
        && !SHORT_DOI.test(cleanDoiInput(typeof r?.id === 'string' ? r.id : '')))
      || (typeof r?.id === 'string' && parseDoi(r.id).elsewhere));
    const anyUnreadable = relationBad || isPreprintOf.unreadable || hasPreprint.unreadable || badDoiId;

    // Check if this is a preprint
    // Crossref "posted content" also holds supplementary tables, blog posts, news and conference
    // abstracts (subtype other/blog: 16 of a random 60 records, 2026-12-19; e.g. the AACR
    // supplement 10.1158/0008-5472.22364627): only subtype "preprint", or posted content with no
    // subtype, is a preprint (v0.11.0, d-7142ec).
    if (data.subtype === 'preprint' || (data.type === 'posted-content' && !data.subtype)) {
      // The first entry declared a DOI, cleaned (review rounds 8-9).
      const publishedVersion = relationDoi(isPreprintOf.records) ?? await shortDoiRelation(isPreprintOf.records, doi);
      return { answered: true,
        ...(anyUnreadable ? { incomplete: { reason: 'malformed_response' as const, detail: 'Crossref relation has an unreadable entry' } } : {}),
        issue: {
        type: 'preprint-status',
        severity: 'warning',
        code: 'IS_PREPRINT',
        description: 'This reference appears to be a preprint, not a peer-reviewed publication. If it was eventually published, it\'s best to cite the associated publication.',
        location: doi,
        suggestion: publishedVersion
          ? `A published version may be available: ${doiResolverLink(publishedVersion)}`
          : 'Check if a peer-reviewed version has been published since this preprint',
        metadata: {
          doi,
          // Crossref serves `institution` as an array ([{ name: 'bioRxiv' }]); reading it
          // as an object gave 'Unknown' for every preprint before 0.3.0. Many preprint records
          // name no institution (28 of 44 sampled 2026-12-19, e.g. Beilstein Archives
          // 10.3762/bxiv.2025.33.v1): the field is left out then, never 'Unknown'. A DOI on a known
          // server's prefix never reaches this record read (the registrant names it first).
          preprintServer:
            (Array.isArray(data.institution) ? data.institution[0]?.name : data.institution?.name) || undefined,
          preprintDate: formatDateParts(data.posted?.['date-parts']?.[0]),
          publishedDOI: publishedVersion || undefined,
          source: 'CrossRef',
        },
      } };
    }

    // A record typed as a journal article that names ANOTHER DOI as its published version is a
    // preprint when that version names it back (d-0d6bea, live Crossref 2026-12-20: of 200
    // journal articles with is-preprint-of, 192 name themselves, 7 name another DOI, and all 7
    // targets name the source in has-preprint: Copernicus discussion papers, SSRN papers). The
    // target is read only in that case; a target that cannot be read leaves this undecided.
    const published = otherRelationDoi(isPreprintOf.records, doi) ?? await shortDoiRelation(isPreprintOf.records, doi);
    let undecided: Unavailable | undefined;
    if (published) {
      const back = await namesBack(published, doi);
      if (back === true) {
        return { answered: true,
          ...(anyUnreadable ? { incomplete: { reason: 'malformed_response' as const, detail: 'Crossref relation has an unreadable entry' } } : {}),
          issue: {
          type: 'preprint-status',
          severity: 'warning',
          code: 'IS_PREPRINT',
          description: 'This reference appears to be a preprint, not a peer-reviewed publication. If it was eventually published, it\'s best to cite the associated publication.',
          location: doi,
          suggestion: `A published version may be available: ${doiResolverLink(published)}`,
          metadata: {
            doi,
            preprintServer: (Array.isArray(data.institution) ? data.institution[0]?.name : data.institution?.name) || undefined,
            publishedDOI: published,
            source: 'CrossRef',
          },
        } };
      }
      if (back !== false) undecided = back;
    }

    // Check if this paper has a preprint version
    // An empty list is not a preprint (v0.3.0 review 3; the replies check had the same bug).
    if (hasPreprint.records.length > 0) {
      // A DOI if one is given, else a web address (a Zenodo record, round 10) with a path: a
      // bare resolver is no address (round 11), a shortDOI link is (round 12).
      const preprintDOI = relationDoi(hasPreprint.records) ?? await shortDoiRelation(hasPreprint.records, doi)
        ?? pickWebAddress(hasPreprint.records.map((r: any) => (typeof r?.id === 'string' ? r.id.trim() : '')));
      const partial: Unavailable | undefined = undecided
        ?? (anyUnreadable ? { reason: 'malformed_response', detail: 'Crossref relation has an unreadable entry' } : undefined);
      return { answered: true,
        ...(partial ? { incomplete: partial } : {}),
        issue: {
        type: 'preprint-status',
        severity: 'info',
        code: 'HAS_PREPRINT_VERSION',
        description: 'A preprint version of this paper exists',
        location: doi,
        suggestion: `Check the preprint at ${preprintDOI || 'ArXiv or bioRxiv'}`,
        metadata: {
          doi,
          publishedDOI: doi,
          source: 'CrossRef',
        },
      } };
    }

    if (undecided) return { issue: null, answered: false, unavailable: undecided };
    // Every unreadable entry found above, not two of them (0.6.0 review round 6).
    if (anyUnreadable) return notAnswered('malformed_response', 'Crossref relation has an unreadable entry');
    return { answered: true, issue: null };
  } catch (error) {
    const u = classifyRequestError(error, 'not_indexed', isCrossrefOwnMiss) as Unavailable;
    if (u.reason !== 'not_indexed') log.warn(`Error checking preprint status for ${doi}:`, u.reason, u.detail ?? '');
    return notAnswered(u.reason, u.detail);
  }
}

/**
 * Check reference for preprint status (`preprintDois` names the DOIs it reads).
 *
 *   1. A full DOI of the author's: a known preprint server's prefix (SSRN, PsyArXiv, bioRxiv,
 *      arXiv, OSF servers, …; several are not typed `posted-content` in Crossref), else
 *      Crossref decides; when Crossref cannot answer, the reference's own link (`url`) does.
 *   2. Otherwise: the link, then a preprint link written into the `doi` field, then the
 *      citation text, then the suggested DOI (prefix, then Crossref).
 */
export async function checkReferenceForPreprint(reference: ReferenceInput): Promise<PreprintIssue[]> {
  return (await checkReferenceForPreprintDetailed(reference)).issues;
}

/**
 * Preprint check reporting COVERAGE as well as findings (same order of evidence as
 * `checkReferenceForPreprint`). Prefer this anywhere the result is shown to a user:
 * `checkReferenceForPreprint` returns `[]` both for "not a preprint" and for "Crossref could not
 * be asked" (v0.3.0 review 3). A reference with no DOI, no link and no preprint text is
 * `complete: true` (nothing to look up); one whose only DOI is an unexpanded shortDOI
 * (`10/abc`) is `complete: false`.
 */
export async function checkReferenceForPreprintDetailed(written: ReferenceInput): Promise<PreprintReferenceResult> {
  const looked = await referenceForLookup(written);
  const result = await preprintForReference(looked);
  const { authorDoi, suggestedDoi } = preprintDois(looked.reference);
  const doi = authorDoi || suggestedDoi;
  const field = referenceDoiCandidates(looked.reference).find((c) => c.doi === doi && (c.field === 'suggested_doi') === !authorDoi)?.field;
  // Decided on a link or the citation text, not on the suggested DOI: no DOI was checked.
  const fromText = !authorDoi && result.issues.length > 0 && !result.issues[0].metadata?.doi;
  if (!doi || !field || fromText || looked.unexpandedReasons[field]) return { ...result, ...doiSkippedNote(written, field) };
  return { ...result, ...doiNotes(written, field, doi) };
}

async function preprintForReference(looked: Awaited<ReturnType<typeof referenceForLookup<ReferenceInput>>>): Promise<PreprintReferenceResult> {
  // Every shortDOI the reference holds (doi, suggested_doi, a doi.org url) is expanded through
  // doi.org first (0.6.0); before, a shortDOI was never looked up.
  const { reference, unexpanded, unexpandedReasons } = looked;
  // reason: raw_text and url are optional fields some callers add beyond the declared input type.
  const rawText = (reference as any).raw_text as string | undefined;
  const url = (reference as any).url as string | undefined;
  const { authorDoi, suggestedDoi } = preprintDois(reference);

  const done = (issues: PreprintIssue[]): PreprintReferenceResult => ({ issues, complete: true });
  // A Crossref answer: its finding, marked incomplete when a sibling entry was unreadable.
  const fromStatus = (s: Extract<StatusAnswer, { answered: true }>): PreprintReferenceResult =>
    s.incomplete ? { issues: s.issue ? [s.issue] : [], complete: false, unavailable: s.incomplete } : done(s.issue ? [s.issue] : []);
  const heuristic = (server: string, doi: string, evidence: string): PreprintIssue[] => [{
    type: 'preprint-status',
    severity: 'warning',
    code: 'IS_PREPRINT',
    description: `This reference appears to be a ${server} preprint, not a peer-reviewed publication. If it was eventually published, it's best to cite the associated publication.`,
    location: evidence,
    suggestion: `Check if a peer-reviewed version has been published since this ${server} preprint`,
    metadata: {
      doi: doi || undefined,
      preprintServer: server,
      source: 'heuristic',
    },
  }];
  // A known-server preprint, with the published version its Crossref record names; a record
  // that could not be read leaves the finding standing, marked incomplete.
  const withPublished = async (found: PreprintIssue[], doi: string): Promise<PreprintReferenceResult> => {
    const { published, unavailable } = await publishedVersionOf(doi);
    if (published && found[0]) {
      found[0].suggestion = `A published version may be available: ${doiResolverLink(published)}`;
      found[0].metadata = { ...found[0].metadata, publishedDOI: published };
    }
    return unavailable ? { issues: found, complete: false, unavailable } : done(found);
  };
  // A server read from a link or the citation text reports no DOI: the decision was not made
  // on one (v0.3.0 review 7: a Zenodo DOI was reported beside an arXiv link's verdict).
  const fromText = (readText: boolean): PreprintIssue[] | null => {
    // Not from a doi.org link that gives no DOI: "arxiv.org" in its discarded path is no
    // server (0.6.0 review round 6).
    const urlServer = typeof url === 'string' && parseDoi(url).elsewhere ? null : detectKnownPreprintFromText(url);
    if (urlServer) return heuristic(urlServer, '', url as string);
    if (!readText) return null;
    // A preprint link written into the `doi` field (no full DOI there) is read like `url`.
    const doiField = typeof reference.doi === 'string' ? reference.doi : '';
    const doiFieldServer = parseDoi(doiField).elsewhere ? null : detectKnownPreprintFromText(doiField);
    if (doiFieldServer) return heuristic(doiFieldServer, '', doiField);
    // Not from a doi.org link in the text that gives no DOI (0.6.0 review round 7: the link
    // repeated from `url` was read for "arxiv.org" in its discarded path).
    const text = typeof rawText === 'string' ? withoutRejectedLinks(rawText) : rawText;
    const textServer = detectKnownPreprintFromText(text);
    return textServer ? heuristic(textServer, '', (rawText as string).slice(0, 80)) : null;
  };

  if (authorDoi) {
    // A full DOI of the author's: its prefix, else Crossref, whose answer stands (a journal
    // article whose citation mentions ssrn.com is not a preprint, v0.3.0 review 4). When
    // Crossref cannot answer, the reference's own link decides; the citation text does not.
    // When doi.org could not say which DOI the author's is (a page ending it gave no answer
    // about), the prefix still names the server, but the DOI was not checked, and Crossref is
    // not asked about the spelling as written (0.6.0 review round 2).
    const authorField = referenceDoiCandidates(reference).find((c) => c.field !== 'suggested_doi' && DOI_SHAPE.test(c.doi))?.field;
    // That field's own reason (0.6.0 review round 3: the first field's reason was given).
    const authorUnresolved = authorField !== undefined ? unexpandedReasons[authorField] : undefined;
    const server = detectKnownPreprintFromDoi(authorDoi);
    if (authorUnresolved) {
      const found = server ? heuristic(server, authorDoi, authorDoi) : fromText(false) ?? [];
      return { issues: found, complete: false, unavailable: authorUnresolved };
    }
    if (server) {
      // 10.31219 is shared by OSF Preprints and the OSF servers that carry its DOI: a link naming
      // one of those servers names the preprint more precisely (real 10.31219/osf.io/4r3nf_v1 with
      // osf.io/preprints/lawarchive/4r3nf is Law Archive; consult 2026-12-20 round 6).
      const linkServer = server === 'OSF Preprints' ? fromText(true)?.[0]?.metadata?.preprintServer : undefined;
      const named = linkServer && OSF_PREPRINTS_DOI_SERVERS.has(linkServer) ? linkServer : server;
      // The preprint's own record names its published version (SSRN 10.2139/ssrn.4259790 ->
      // 10.7554/eLife.90943; d-0d6bea: before, the record was never read).
      return withPublished(heuristic(named, authorDoi, authorDoi), authorDoi);
    }
    const status = await checkPreprintStatus(authorDoi);
    if (status.answered) return fromStatus(status);
    const link = fromText(false);
    return link ? done(link) : { issues: [], complete: false, unavailable: status.unavailable };
  }

  // No full DOI of the author's: the link, then the citation text, then the suggested DOI
  // (the tool's guess, read last: v0.3.0 review 6).
  const text = fromText(true);
  if (text) return done(text);
  if (!suggestedDoi) {
    // A shortDOI written anywhere (doi, a doi.org link, suggested_doi) cannot be read by
    // Crossref (it answers 404 for 10%2Fabc): nothing was checked, so this is not "not a
    // preprint" (before 0.5.0 only the doi field was read; consult 2026-12-09).
    // In `url` only a doi.org link: a bare "10/abc" there is no DOI written (0.6.0 review round 8).
    // reason: url and suggested_doi are optional fields some callers add beyond the declared input type.
    const url = (reference as any).url;
    const shortWritten = [reference.doi, typeof url === 'string' && parseDoi(url).link ? url : undefined, (reference as any).suggested_doi]
      .some((v) => SHORT_DOI.test(cleanDoiInput(typeof v === 'string' ? v : undefined)));
    if (shortWritten) return { issues: [], complete: false, unavailable: unexpanded ?? { reason: 'not_indexed', detail: 'shortDOI not expanded' } };
    // A DOI written as a doi.org link that gives none was not checked (0.6.0 review round 6).
    return referenceDoiRejected(reference) ? { issues: [], complete: false, unavailable: NO_DOI_READ } : done([]);
  }
  const server = detectKnownPreprintFromDoi(suggestedDoi);
  // A suggested DOI doi.org could not resolve is not checked either (0.6.0 review round 3: Crossref
  // was asked about the spelling as written, and its answer read as clean).
  if (unexpandedReasons.suggested_doi) {
    return { issues: server ? heuristic(server, suggestedDoi, suggestedDoi) : [], complete: false, unavailable: unexpandedReasons.suggested_doi };
  }
  if (server) return withPublished(heuristic(server, suggestedDoi, suggestedDoi), suggestedDoi);
  const status = await checkPreprintStatus(suggestedDoi);
  return status.answered ? fromStatus(status) : { issues: [], complete: false, unavailable: status.unavailable };
}

/**
 * The DOIs the preprint check reads, each in full DOI shape or ''. `authorDoi`: the `doi`
 * field, or, when that is not a full DOI (empty, "n/a", an unexpanded short DOI), the DOI
 * inside a resolver link in `url` (https://doi.org/10.…). `suggestedDoi`: `suggested_doi`,
 * read only when the author gave no full DOI. One rule for every step of the check, so the
 * DOI it decides on and the DOI it reports are the same (v0.3.0 reviews 5 and 6).
 */
export function preprintDois(reference: ReferenceInput): { authorDoi: string; suggestedDoi: string } {
  // The shared list (referenceDoiCandidates): the same fields, in the same order, as every check.
  const candidates = referenceDoiCandidates(reference).filter((c) => DOI_SHAPE.test(c.doi));
  return {
    authorDoi: candidates.find((c) => c.field !== 'suggested_doi')?.doi ?? '',
    suggestedDoi: candidates.find((c) => c.field === 'suggested_doi')?.doi ?? '',
  };
}

/**
 * Get summary data
 */
export function getSummaryData(issues: PreprintIssue[]): {
  preprintCount: number;
  activePreprints: number;
  hasPreprints: number;
} {
  return {
    preprintCount: issues.length,
    activePreprints: issues.filter(i => i.code === 'IS_PREPRINT').length,
    hasPreprints: issues.filter(i => i.code === 'HAS_PREPRINT_VERSION').length,
  };
}
