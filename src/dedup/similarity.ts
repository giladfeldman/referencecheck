import { distance } from 'fastest-levenshtein';
import type { ReferenceInput } from '../types.js';
import type { DeduplicationConfig } from './types.js';
import { DOI_SHAPE, PAGE_ENDING, SHORT_DOI, doiIdentityKey, splitDoiFragment, foldForMatch, parseName, parseDoi, splitAuthorList, matchLength } from '../util/normalize.js';
import type { ParsedName } from '../util/normalize.js';
import { closestYearGap, valueYears } from '../util/years.js';
import { doiWithoutVersion } from '../doi/doiShape.js';
import {
  crossScript, isParticle, looseInitial, looseSurnameMatch, sameSurname, scriptsComparable, surnameKey,
} from '../util/surnames.js';
import { differentParts, recordNamedPart } from '../util/parts.js';
import { isNoticeTitle, OTHER_NOTICE_NAMES } from '../util/notices.js';

/**
 * Normalize author name for comparison
 * "Smith, J." -> "smith j"
 * "Müller, K." -> "muller k"   (accents folded, 2026-11-18)
 * "Иванов, И." -> "иванов и"   (non-Latin letters kept, 2026-11-18)
 *
 * The earlier rule deleted every character outside a-z, so "Müller" became "m ller" and a
 * Cyrillic or Chinese name became the empty string — read as "no author" (score 0.0).
 */
export function normalizeAuthorName(name: string): string {
  return foldForMatch(name);
}

interface AuthorEntry { folded: string; name: ParsedName }

/** One reading of a name: a surname and the given names as initial letters or full words. */
interface Reading { surname: string; items: string[] }

function itemsOf(name: ParsedName): string[] {
  return name.given ? name.given.split(' ').filter(Boolean) : [...name.initials];
}

/**
 * The readings of a name. A name whose order is known has one. A name whose order is
 * unknown ("wang wei", "John Smith", a folded multi-word surname) has every split into
 * surname and given names, either way round, plus the whole name as a surname.
 */
function readings(name: ParsedName): Reading[] {
  if (name.order === 'known') return [{ surname: name.surname, items: itemsOf(name) }];
  return unknownReadings(name);
}

/**
 * The second reading of a name written surname first with no comma, two words and then
 * initials ("Garcia Marquez G", "Bazhin Alexandr V", "smith john a"): the two words may be a
 * surname of two words, or a surname and a given name. parseName keeps the two-word
 * surname (the Vancouver form) without a period, and the surname-and-given reading with one
 * ("Garcia Marquez G.", "Smith John A."); this is the other reading, scored as a name of
 * unknown order (round 11; with a period, 0.10.0).
 */
function secondReading(name: ParsedName): Reading | null {
  if (name.order !== 'known' || !name.initials || name.raw.includes(',')) return null;
  // "D Smith" is read D. Smith; its other reading is the particle surname "d smith" (a folded
  // "d angelo" is D'Angelo; 0.10.0, d-7af332).
  if (name.initials === 'd' && name.given === undefined && /^d\s+\S+$/iu.test(name.raw.trim())) return { surname: `d ${name.surname}`, items: [] };
  // "Garcia Marquez G." (a period, no comma) is read like "Smith John A.", surname first then a
  // given name; its other reading is the two-word surname "garcia marquez" with the initials
  // after it (0.10.0, d-9f33a3).
  if (name.given !== undefined) {
    const g = name.given.split(' ').filter(Boolean);
    if (name.surname.includes(' ') || g.length < 2 || g[0].length < 2 || g.slice(1).some((x) => x.length > 1)) return null;
    if (foldForMatch(name.raw.trim().split(/\s+/)[0]) !== name.surname) return null;
    return { surname: `${name.surname} ${g[0]}`, items: g.slice(1) };
  }
  const w = name.surname.split(' ').filter(Boolean);
  if (w.length !== 2 || isParticle(w[0])) return null;
  return { surname: w[0], items: [w[1], ...name.initials] };
}

/**
 * The four-initial reading of a mixed-case name ending in four capitals after a written-out word
 * ("Gioia SMCL", "Kerr AAFS", "Kerr, AAFS"; 10.1016/j.atmosres.2010.08.016, d-514a9a). parseName
 * does not read four capitals as initials, because they can be a surname in capitals ("Walter van
 * BEEK", a real UQAM-style citation), so this is a further reading, scored like the second one.
 */
function fourInitialsReading(name: ParsedName): Reading | null {
  const t = name.raw.trim().split(/[\s,]+/u).filter(Boolean);
  if (t.length < 2) return null;
  const last = t[t.length - 1];
  if (!/^\p{Lu}{4}$/u.test(last) || !/\p{Ll}/u.test(t[t.length - 2])) return null;
  return { surname: foldForMatch(t.slice(0, -1).join(' ')), items: [...foldForMatch(last)] };
}

function unknownReadings(name: ParsedName): Reading[] {
  const w = name.surname.split(' ').filter(Boolean);
  const out: Reading[] = [{ surname: w.join(' '), items: [] }];
  for (let k = 1; k < w.length; k++) {
    out.push({ surname: w.slice(k).join(' '), items: w.slice(0, k) });
    out.push({ surname: w.slice(0, k).join(' '), items: w.slice(k) });
  }
  return out;
}

type GivenRelation = 'compatible' | 'one_absent' | 'both_absent' | 'conflict';

/**
 * Given names position by position: an initial matches a name with that first letter
 * ("J" / "John" / "JA"), two full names must be equal ("John" / "Jane" conflict), and a
 * shorter list is a prefix of the longer one. Across scripts only first letters are
 * compared, through the loose romanisation.
 */
function compareGiven(a: string[], b: string[], cross: boolean): GivenRelation {
  if (a.length === 0 && b.length === 0) return 'both_absent';
  if (a.length === 0 || b.length === 0) return 'one_absent';
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    const same = cross
      ? looseInitial(x) === looseInitial(y)
      : x.length > 1 && y.length > 1 ? x === y : x[0] === y[0];
    if (!same) return 'conflict';
  }
  return 'compatible';
}

/** The per-name levels (see compareAuthors) for one reading of each name. */
function readingScore(a: Reading, b: Reading): number {
  if (!a.surname || !b.surname || !scriptsComparable(a.surname, b.surname)) return 0;
  const cross = crossScript(a.surname, b.surname);
  const given = compareGiven(a.items, b.items, cross);
  const equal = cross ? looseSurnameMatch(a.surname, b.surname) : sameSurname(a.surname, b.surname);
  if (equal) {
    if (given === 'compatible' || given === 'both_absent') return 1.0;
    return given === 'one_absent' ? 0.75 : 0.5;
  }
  // One word of a two-word surname, with given names that agree on both sides ("García D." /
  // "García Dauder, D.", "Ruiz, M." / "Hernández Ruiz, M."): the same author, as the DOI matcher
  // reads it (owner decision 2026-12-18, d-86f43a: "dedup follows the matcher"). Given names
  // missing on a side or conflicting keep the two apart.
  if (!cross && given === 'compatible' && (wordOfSurname(a.surname, b.surname) || wordOfSurname(b.surname, a.surname))) return 1.0;
  if (!cross && given !== 'conflict') {
    const ka = surnameKey(a.surname);
    const kb = surnameKey(b.surname);
    if (ka.length >= 5 && kb.length >= 5 && ratio(ka, kb) >= 0.85 && !oneTrailingLetter(ka, kb)) return 0.75;
  }
  return 0;
}

/** `single` (one word, two letters or more, not a particle) is a whole word of the surname `multi` of two words or more. */
function wordOfSurname(single: string, multi: string): boolean {
  const s = foldForMatch(single).split(' ').filter(Boolean);
  const m = foldForMatch(multi).split(' ').filter(Boolean);
  return s.length === 1 && s[0].length >= 2 && !isParticle(s[0]) && m.length >= 2 && m.includes(s[0]);
}

/**
 * The longer key is the shorter plus one letter at the end ("obrien" / "obrienz", "wangli" /
 * "wanglin"): a stray initial or a given name one letter longer, not a misspelt surname.
 */
function oneTrailingLetter(a: string, b: string): boolean {
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  return l.length === s.length + 1 && l.startsWith(s);
}

function isSurnameEqual(a: Reading, b: Reading): boolean {
  if (!a.surname || !b.surname || !scriptsComparable(a.surname, b.surname)) return false;
  return crossScript(a.surname, b.surname) ? looseSurnameMatch(a.surname, b.surname) : sameSurname(a.surname, b.surname);
}

function authorEntry(name: string): AuthorEntry {
  return { folded: foldForMatch(name), name: parseName(name) };
}

function ratio(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  return maxLen === 0 ? 0 : 1 - distance(a, b) / maxLen;
}

/**
 * Two names, by level (not by edit distance over the whole name, which made an initial's
 * weight depend on the surname's length):
 *
 * | comparison | score |
 * |---|---|
 * | written identically after folding | 1.0 |
 * | surname equal, given names compatible (J / JA / John) or absent on both sides | 1.0 |
 * | one word of a two-word surname, given names compatible and present on both sides ("Ruiz, M." / "Hernández Ruiz, M."; owner decision 2026-12-18) | 1.0 |
 * | surname equal, one side has no given name | 0.75 |
 * | order unknown on a side, and one reading is compatible ("Wang Wei" / "Wei, W.") | 0.75 (never more) |
 * | surname equal, a given name or initial conflicts (J / K, John / Jane) | 0.5 |
 * | surname near (edit ratio >= 0.85, both keys >= 5 letters), given names not conflicting | 0.75 |
 * | otherwise, or the two scripts cannot be compared (Han / Latin) | 0 |
 *
 * "Surname equal": same key (folded, spaces/hyphens/apostrophes removed), or equal once
 * leading particles are dropped from one side ("van der berg" / "berg"); across Latin,
 * Cyrillic and Greek, the loose romanisation ("Иванов" / "Ivanova").
 */
function authorSimilarity(a: AuthorEntry, b: AuthorEntry): number {
  if (a.folded === b.folded) return 1.0;
  const score = (ra: Reading[], rb: Reading[]): number => {
    // When some reading of each name has the same surname, the given names decide: a near
    // surname from another reading never outscores them ("Maria Garcia" / "Mario Garcia" is
    // Garcia with conflicting given names, 0.5; not the near whole names "mariagarcia" /
    // "mariogarcia", round 11).
    let bestEqual = -1;
    let best = 0;
    for (const x of ra) {
      for (const y of rb) {
        const s = readingScore(x, y);
        if (isSurnameEqual(x, y)) bestEqual = Math.max(bestEqual, s);
        best = Math.max(best, s);
      }
    }
    return bestEqual >= 0 ? bestEqual : best;
  };
  const first = score(readings(a.name), readings(b.name));
  const sure = a.name.order === 'unknown' || b.name.order === 'unknown' ? Math.min(first, 0.75) : first;
  if (sure >= 0.75) return sure;
  // The other reading of a "Garcia Marquez G" or "Gioia SMCL" name, at most 0.75 (its order is not shown).
  const altA = [secondReading(a.name), fourInitialsReading(a.name)].filter((r): r is Reading => r !== null);
  const altB = [secondReading(b.name), fourInitialsReading(b.name)].filter((r): r is Reading => r !== null);
  if (altA.length === 0 && altB.length === 0) return sure;
  const ra = [...readings(a.name), ...altA];
  const rb = [...readings(b.name), ...altB];
  return Math.max(sure, Math.min(score(ra, rb), 0.75));
}

/**
 * Average best-match similarity of every name in `from` against the names in
 * `to`. One-directional — see compareAuthors for why both directions are averaged.
 */
function authorListDirectionalSimilarity(from: AuthorEntry[], to: AuthorEntry[]): number {
  let total = 0;
  for (const a of from) {
    let best = 0;
    for (const b of to) {
      best = Math.max(best, authorSimilarity(a, b));
    }
    total += best;
  }
  return from.length > 0 ? total / from.length : 0;
}

/**
 * Compare two author lists and return similarity score (0-1).
 *
 * Symmetric: `compareAuthors(a, b) === compareAuthors(b, a)`. The earlier
 * implementation averaged best-matches over list 1 only, so the score depended
 * on argument order whenever the two lists differed in length (D9) — e.g.
 * ["Smith"] vs ["Smith", "Jones"] scored 1.0 one way and ~0.6 the other, making
 * dedup similarity non-deterministic with respect to pair ordering. We now
 * average both directions, which penalizes an unmatched extra author regardless
 * of which argument it sits in.
 *
 * Prefix rule (0.3.0): a list that is a prefix of the other (a reference that names
 * only the first author or two, with or without "et al.") scores the mean of the
 * positional pairs when every positional pair scores at least 0.75; the result is the
 * larger of that and the symmetric average. Still symmetric.
 */
export function compareAuthors(
  authors1: string | readonly string[],
  authors2: string | readonly string[]
): number {
  // Split into individual author names: strings and every array element go through
  // splitAuthorList, which keeps "Smith, J." as ONE author (the old split on every comma
  // made it two, so a list's score depended on how it was written). Each name is then
  // read once by parseName and scored by level (authorSimilarity).
  const authors1List = splitAuthorList(authors1).map(authorEntry).filter(a => a.folded.length > 0);
  const authors2List = splitAuthorList(authors2).map(authorEntry).filter(a => a.folded.length > 0);

  if (authors1List.length === 0 || authors2List.length === 0) {
    // If both are missing, consider it a neutral match (0.5); if only one is, low.
    return authors1List.length === 0 && authors2List.length === 0 ? 0.5 : 0.0;
  }

  // Average both directions so the score is order-independent (commutative).
  const both = (
    authorListDirectionalSimilarity(authors1List, authors2List) +
    authorListDirectionalSimilarity(authors2List, authors1List)
  ) / 2;
  return Math.max(both, prefixListSimilarity(authors1List, authors2List));
}

/**
 * A shorter list that is the start of the longer one ("Smith, J." or "Smith, J., et al."
 * against the full list): the reference listed only its first author(s). Scored as the
 * shorter list against the same positions of the longer one, each name at least 0.75 (the
 * first author must match); 0 otherwise. Owner default, round 11: the first author alone
 * merges with the full list. Symmetric in its arguments.
 */
function prefixListSimilarity(a: AuthorEntry[], b: AuthorEntry[]): number {
  if (a.length === b.length) return 0;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  let total = 0;
  for (let i = 0; i < short.length; i++) {
    const s = authorSimilarity(short[i], long[i]);
    if (s < 0.75) return 0;
    total += s;
  }
  return total / short.length;
}

/**
 * Compare two titles and return similarity score (0-1)
 * Uses Levenshtein distance normalized by title length
 */
export function compareTitle(title1: string, title2: string): number {
  if (!title1 || !title2) {
    // If both are missing, consider it a neutral match (0.5)
    if (!title1 && !title2) return 0.5;
    // If only one is missing, low similarity
    return 0.0;
  }

  // Normalize titles
  // Unicode-aware fold (2026-11-18): the ASCII-only rule emptied every non-Latin title,
  // so two identical Russian titles scored 0.0.
  const norm1 = foldForMatch(title1);
  const norm2 = foldForMatch(title2);

  if (norm1.length === 0 || norm2.length === 0) {
    // Both titles present but made only of symbols ("???", "∑∫"): equal or not, never the
    // neutral 0.5 that two ABSENT titles get (review 2026-11-19).
    if (norm1.length === 0 && norm2.length === 0) return title1.trim() === title2.trim() ? 1.0 : 0.0;
    return 0.0;
  }

  // Calculate Levenshtein distance
  const maxLen = Math.max(norm1.length, norm2.length);
  const dist = distance(norm1, norm2);

  // Convert to similarity score (1 = identical, 0 = completely different)
  return 1 - (dist / maxLen);
}

/**
 * Compare years and return similarity score (0-1)
 */
export function compareYear(
  year1: string | number | null | undefined,
  year2: string | number | null | undefined
): number {
  // Years as sets (0.8.0, d-83c186, d-29fd37): every year a value gives ("1781/1998" gives 1781
  // and 1998, "(2019)" and "c. 1984" give their year; 0.2.x read none of the last two), plus the
  // number 0.2.x read, so no pair scores lower than in 0.2.x. A value giving no year ("in press",
  // "n.d.") counts as missing.
  const a = valueYears(year1);
  const b = valueYears(year2);
  if (a.length === 0 || b.length === 0) {
    // Both missing: neutral. One missing: low similarity.
    return a.length === 0 && b.length === 0 ? 0.5 : 0.0;
  }
  // Exact match = 1.0, off by 1 = 0.5, off by 2+ = 0.0
  const gap = closestYearGap(a, b);
  return gap === 0 ? 1.0 : gap === 1 ? 0.5 : 0.0;
}

/**
 * Score metadata completeness for a reference (0-1)
 * Higher score = more complete metadata
 */
export function scoreMetadataCompleteness(ref: ReferenceInput): number {
  let score = 0;
  let totalFields = 0;

  // Check critical fields
  if (ref.normalized_title) {
    score += 1;
  }
  totalFields += 1;

  if (ref.normalized_authors && ref.normalized_authors.length > 0) {
    score += 1;
  }
  totalFields += 1;

  // A year counts only when compareYear can read one: "in press" is no year (0.7.0, d-b2e959).
  if (valueYears(ref.normalized_year).length > 0) {
    score += 1;
  }
  totalFields += 1;

  // Check additional fields
  // A DOI counts only when it is one (a junk `doi` such as "n/a" is not).
  if (comparableDoi(ref)) {
    score += 0.5;
  }
  totalFields += 0.5;

  if (ref.parsed_data?.source) {
    score += 0.5;
  }
  totalFields += 0.5;

  if (ref.parsed_data?.volume) {
    score += 0.25;
  }
  totalFields += 0.25;

  if (ref.parsed_data?.pages) {
    score += 0.25;
  }
  totalFields += 0.25;

  return totalFields > 0 ? score / totalFields : 0;
}

/**
 * A reference's DOI for comparison: cleaned, lower-cased; '' when it is not a DOI. Round 11
 * (owner default): what a link adds after the DOI is dropped ("/full", "/pdf", "/epdf",
 * "/abstract", a query string or a fragment), and so is a preprint version ("v2" ending under a
 * registrant that mints one DOI per version, `DOI_REGISTRANTS` in src/doi/registrants.ts): versions of one
 * preprint are one work. A preprint and its published version carry different DOIs and
 * stay different.
 *
 * Reads `doi` only, never `suggested_doi` (unlike `referenceDoi`): a suggestion is a DOI the
 * tool proposed, not one the author wrote, and a wrong suggestion must not force two
 * references into one (v0.3.0 review 3, decided).
 */
/** The reference's DOI: `doi`, or else a doi.org link in `url` (0.9.0, d-0227f9). */
function writtenDoi(ref: ReferenceInput): string | undefined {
  if (typeof ref.doi === 'string' && ref.doi.trim()) return ref.doi;
  // Only a doi.org link, read by the one shared link reader; a publisher page is not a DOI.
  return typeof ref.url === 'string' && parseDoi(ref.url).link ? ref.url : undefined;
}

function comparableDoi(ref: ReferenceInput): { base: string; fragment: string; short?: true } | null {
  // The one DOI key (doiIdentityKey): ASCII case only, a repeated slash after the prefix folded.
  // A doi.org link that leads elsewhere gives no DOI, as for every reader (0.6.0 review round 4).
  const written = writtenDoi(ref);
  if (typeof written === 'string' && parseDoi(written).elsewhere) return null;
  const whole = doiIdentityKey(written);
  // A shortDOI is an alias of one full DOI that is not known here (expanding it needs doi.org):
  // compared only with the same shortDOI (0.6.0, d-b3c4eb; before, two references with one
  // shortDOI had no DOI relation at all).
  if (SHORT_DOI.test(whole)) return { base: whole, fragment: '', short: true };
  // Anything else that is not a DOI (no DOI, a malformed one) gives no relation: the metadata
  // decides. That is the only reason this returns null.
  if (!DOI_SHAPE.test(whole)) return null;
  // A link's query and fragment are dropped by cleanDoiInput, for every reader. Written bare,
  // a "#..." is kept apart here: some registered DOIs hold one (10.15475/.../28#page-1 and
  // .../28#article-... are two DOIs), so two different fragments are two works, while one
  // fragment beside the plain DOI is one work (owner default, v0.3.0 round 11; review 8).
  // A final "#" (Wiley SICI DOIs end in "CO;2-#") is part of the DOI.
  const split = splitDoiFragment(whole);
  let d = split.base;
  const fragment = split.fragment;
  // A publisher page ending ("10.3389/x.01234/full" copied from a journal page) is dropped
  // here only, for comparison: some registered DOIs end in one (10.58079/pdf), so lookups
  // keep it, and two references that differ only by it are one work.
  // Only when what remains is still a DOI: 10.58079/pdf is itself a DOI, and reading it as
  // "10.58079" left it with no DOI, so it merged with a work of another DOI (v0.3.0 review 9).
  const withoutPage = d.replace(PAGE_ENDING, '');
  if (DOI_SHAPE.test(withoutPage)) d = withoutPage;
  // A version suffix is dropped only for registrants that version that way (DOI_REGISTRANTS
  // in src/doi/registrants.ts); elsewhere `10.5555/a.v1` and `.v2` are two works.
  d = doiWithoutVersion(d);
  return DOI_SHAPE.test(d) ? { base: d, fragment } : null;
}

/** `same` / `different` by DOI alone, `null` unless both references carry one. */
function doiIdentity(ref1: ReferenceInput, ref2: ReferenceInput): 'same' | 'different' | null {
  const d1 = comparableDoi(ref1);
  const d2 = comparableDoi(ref2);
  if (!d1 || !d2) return null;
  // A shortDOI beside a full DOI, or two different shortDOIs, may still be one work.
  if (d1.short || d2.short) return d1.short && d2.short && d1.base === d2.base ? 'same' : null;
  if (d1.base !== d2.base) return 'different';
  return d1.fragment === d2.fragment || !d1.fragment || !d2.fragment ? 'same' : 'different';
}

/**
 * How two references' DOIs relate (see {@link calculateSimilarity}):
 *  - `same`: both carry the same DOI (after `cleanDoiInput`, case, a link tail and a preprint
 *    version are ignored), and their metadata does not contradict it;
 *  - `same-contradicted`: the same DOI, but the author score AND the title-word share are below
 *    {@link SAME_DOI_CONTRADICTION} (another work's metadata under one DOI: a DOI copied onto
 *    the wrong reference). Not forced to 1; the weighted score decides;
 *  - `different`: both carry a DOI and they differ;
 *  - `null`: at least one carries no well-formed DOI, or a shortDOI (`10/abc`) is compared with
 *    anything but the same shortDOI (a shortDOI is an alias of a full DOI not known here, so
 *    it is neither the same as nor different from another DOI). Two references with one
 *    shortDOI are `same` (0.6.0).
 */
export type DoiRelation = 'same' | 'same-contradicted' | 'different' | null;

/**
 * Under this author score AND this title-word share, one DOI on two references is
 * contradicted (owner default, round 11). The author score is `compareAuthors`. The title
 * share is the share of the shorter title's words (3+ letters) found in the other title,
 * not the edit-distance `compareTitle`: two unrelated titles of similar length score 0.3-0.4
 * by edit distance (shared letters), but share no words, while a title shortened to its
 * first words keeps a share of 1. Both sides must have authors and titles in one script;
 * otherwise there is no contradiction to see.
 */
export const SAME_DOI_CONTRADICTION = 0.3;

function titleWordShare(t1: string, t2: string): number {
  // Length is counted on the decomposed form: a two-syllable Hangul word ("과학") is five
  // letters, as its romanisation is, not two (consult 2026-12-09).
  const words = (t: string) => new Set(foldForMatch(t).split(' ').filter((w) => matchLength(w) >= 3));
  const a = words(t1);
  const b = words(t2);
  const [s, l] = a.size <= b.size ? [a, b] : [b, a];
  if (s.size === 0) return 1;
  let n = 0;
  for (const w of s) if (l.has(w)) n++;
  return n / s.size;
}

function sameDoiContradicted(ref1: ReferenceInput, ref2: ReferenceInput, authorSim: number): boolean {
  const t1 = ref1.normalized_title || '';
  const t2 = ref2.normalized_title || '';
  if (!(ref1.normalized_authors?.length) || !(ref2.normalized_authors?.length) || !t1 || !t2) return false;
  if (!scriptsComparable(foldForMatch(t1), foldForMatch(t2)) || crossScript(foldForMatch(t1), foldForMatch(t2))) return false;
  return authorSim < SAME_DOI_CONTRADICTION && titleWordShare(t1, t2) < SAME_DOI_CONTRADICTION;
}

export function doiRelation(ref1: ReferenceInput, ref2: ReferenceInput): DoiRelation {
  const identity = doiIdentity(ref1, ref2);
  if (identity !== 'same') return identity;
  const authorSim = compareAuthors(ref1.normalized_authors ?? [], ref2.normalized_authors ?? []);
  return sameDoiContradicted(ref1, ref2, authorSim) ? 'same-contradicted' : 'same';
}

/** Fallback merge threshold for the different-DOI cap when the config carries none. */
const DEFAULT_THRESHOLD = 0.85;

/**
 * Calculate similarity between two references.
 *
 * Identifiers first: when both references carry a DOI (`doi`, read with `cleanDoiInput`,
 * case-insensitive, a link tail such as "/full" and a preprint version such as "v2"
 * ignored), the same DOI is the same work (similarity 1.0) and two different DOIs are two
 * works, so the weighted score is capped strictly below `config.threshold` (below 0.85 when
 * the config has no numeric threshold): a preprint and its published version, which carry
 * different DOIs, are not scored as one however alike their metadata. One exception: the
 * same DOI on two references whose authors AND titles both score below
 * {@link SAME_DOI_CONTRADICTION} is not forced to 1 (`doiRelation` says
 * `same-contradicted`); the weighted score decides. Otherwise the weighted
 * author/title/year score.
 */
export function calculateSimilarity(
  ref1: ReferenceInput,
  ref2: ReferenceInput,
  config: DeduplicationConfig
): number {
  // Get normalized data
  // Passed as arrays: joining with ", " and splitting again read "Smith, J." as two people.
  const authors1 = ref1.normalized_authors ?? [];
  const authors2 = ref2.normalized_authors ?? [];
  const title1 = ref1.normalized_title || '';
  const title2 = ref2.normalized_title || '';
  const year1 = ref1.normalized_year;
  const year2 = ref2.normalized_year;

  const dois = doiIdentity(ref1, ref2);

  // Calculate component similarities
  const authorSim = compareAuthors(authors1, authors2);
  const titleSim = compareTitle(title1, title2);
  if (dois === 'same' && !sameDoiContradicted(ref1, ref2, authorSim)) return 1.0;
  const yearSim = compareYear(year1, year2);

  // Calculate year weighting (derived from other weights)
  const yearWeighting = 1.0 - config.authorWeighting - config.titleWeighting;

  // Weighted average
  const similarity =
    authorSim * config.authorWeighting +
    titleSim * config.titleWeighting +
    yearSim * yearWeighting;

  if (dois === 'different' || otherWorkByTitle(title1, title2)) return Math.min(similarity, differentDoiCap(config));
  return similarity;
}

/**
 * Two titles that name two works however alike they read (0.9.0, d-980372): different parts of
 * one series ("... Part I" and "... Part II", "Part 1" and "Part 2", "Part A" and "Part B"), or a
 * notice and the paper it is about ("Corrigendum: <title>" and "<title>"). Scored as two
 * different DOIs are: below the merge threshold.
 */
/**
 * Two references that are two works whatever their similarity: different DOIs, or titles that
 * name different parts or a notice and its article. Grouping never puts such a pair in one group.
 */
export function twoWorks(ref1: ReferenceInput, ref2: ReferenceInput): boolean {
  return doiRelation(ref1, ref2) === 'different' || otherWorkByTitle(ref1.normalized_title || '', ref2.normalized_title || '');
}

function otherWorkByTitle(t1: string, t2: string): boolean {
  if (!t1 || !t2) return false;
  if (isNoticeTitle(t1) !== isNoticeTitle(t2) || noticeOf(t1, t2) || noticeOf(t2, t1)) return true;
  const p1 = recordNamedPart(foldForMatch(t1).split(' ').filter(Boolean));
  const p2 = recordNamedPart(foldForMatch(t2).split(' ').filter(Boolean));
  return p1 !== null && p2 !== null && differentParts(p1, p2);
}

/** A notice word opening a title with its punctuation stripped, as a consumer may pass it. */
const BARE_NOTICE = new RegExp(`^(?:${OTHER_NOTICE_NAMES.map((n) => n.folded).join('|')}|(?:(?:publishers?|authors?|editorial|editors?) )?(?:erratum|errata|corrigendum|corrigenda|corrections?|addend(?:um|a)|expression of concern|retraction|withdrawal)(?: (?:note|notice|statement))?)(?: (?:to|zu|к статье))? (.+)$`);

/**
 * `notice` is a notice word followed by `title` ("corrigendum a theory of everything" and
 * "a theory of everything"). For titles whose punctuation was stripped before they reached the
 * library, where "Correction: ..." and the work "Correction for attenuation" read alike: the rest
 * must be the other title, so a title that merely opens with the word is not read as a notice.
 */
function noticeOf(notice: string, title: string): boolean {
  const m = BARE_NOTICE.exec(foldForMatch(notice));
  const other = foldForMatch(title);
  return m !== null && other.length > 0 && !BARE_NOTICE.test(other) && m[1] === other;
}

/** Strictly below the merge threshold: two different DOIs never reach it. */
function differentDoiCap(config: DeduplicationConfig): number {
  const t = typeof config?.threshold === 'number' && Number.isFinite(config.threshold) ? config.threshold : DEFAULT_THRESHOLD;
  return Math.max(0, t - 1e-6);
}
