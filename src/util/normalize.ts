/**
 * The one place each input shape is read.
 *
 * Class fixed 2026-11-18 ("one shape read differently in different code paths"): before
 * this module the library cleaned a DOI in eleven places with four different rules and folded names and titles with
 * an ASCII-only rule that deleted every non-Latin letter — so two identical Cyrillic or
 * Chinese titles scored 0.0 similarity, and "Müller" became "m ller". Every reader now goes
 * through these functions, and `tests/parity/` binds them with variant matrices.
 *
 * Years are NOT read here in this release: a shared year reader was tried and regressed
 * against the 0.2.x rules in review, so the 0.2.x year code stays where it was (DOI
 * matcher, deduplication, journal metadata) until a redesign ships on its own.
 */

import { GROUP_WORD, isParticle } from './surnames.js';

/**
 * The DOI shape, the one copy every reader uses: `10.<registrant>/<suffix>`. Registrant codes
 * run from 3 digits (10.231, 10.488, 10.978 and 10.979 are registered, checked against the
 * DOI handle server 2026-11-20) to 9. Before 0.3.0 two readers allowed 3 digits and two
 * required 4, so `10.231/x.` was well-formed to one and kept its full stop in the other.
 * A registrant code may be subdivided (`10.5555.1/x`: the 10.5555.1 prefix is registered at
 * the handle server, checked 2026-12-10); before 0.6.0 this shape rejected one while the
 * relation, search and replacement readers each accepted it with a pattern of their own.
 * A lone surrogate (half of an emoji, from a broken record) is no DOI: no link or request can be
 * built from it (0.6.0 review round 3: a relation id holding one threw, and the preprint finding
 * was lost).
 */
export const DOI_SHAPE = /^10\.\d{3,9}(?:\.\d+)*\/(?!.*\p{Cs})\S+$/u;
/** The start of a DOI: `10.<registrant>/`. */
export const DOI_START = /^10\.\d{3,9}(?:\.\d+)*\//;
/**
 * The shortDOI shape (`10/<token>`, a shortdoi.org alias), the one copy every reader uses. Tokens
 * shortdoi.org issues are letters and digits (`10/gt3vmw`); the token starts with one, and `.`, `_`
 * and `-` are allowed after it. Before 0.3.0 cleanDoiInput required a letter or digit first while
 * isMalformedDoi and isShortFormDoi accepted `10/-abc` (review 10).
 */
export const SHORT_DOI = /^10\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** The start of a shortDOI: `10/` and the token's first character (see SHORT_DOI). */
export const SHORT_DOI_START = /^10\/[A-Za-z0-9]/;

/**
 * What a publisher page link leaves after a DOI: `/full`, `/fulltext`, `/pdf`, `/epdf`,
 * `/abstract`, or a `.pdf` file ending (0.6.0 added `/fulltext` and `.pdf`, review 11 F3).
 * Some registered DOIs end in one (10.58079/pdf), so it is never cut from a DOI as written:
 * deduplication ignores it when comparing, and `doiForLookup` drops it only when doi.org says
 * the DOI as written is not registered. The one definition of it in the library.
 */
export const PAGE_ENDING = /(?:\/(?:full|fulltext|pdf|epdf|abstract)|\.pdf)\/?$/iu;

/**
 * A `doi:` label. It may also be written without its colon, `DOI 10.1007/...` (Springer's
 * reference style), or with a space before it, `DOI : 10.x/y` (0.6.0: before, either stayed, and
 * every lookup asked for "DOI 10.1007/..."). Without a colon it is a label only before `10.`/`10/`.
 */
const DOI_LABEL = /^(?:doi\s*:\s*|doi\s+(?=10[./]))/i;

/** The DOI resolver's host (`doi.org`, `dx.`/`www.`, a trailing root dot), as a pattern source. */
export const RESOLVER_HOST_SRC = String.raw`(?:dx\.|www\.)?doi\.org\.?`;
const RESOLVER_HOSTNAME = new RegExp(String.raw`^${RESOLVER_HOST_SRC}$`, 'iu');

/** What starts a link: an http(s) scheme, then the authority up to the path, query or fragment. */
const LINK_START = /^(?:https?:[\/\\]*)?([^\/\\?#\s]*)/iu;

/**
 * A doi.org link as a browser reads it: the WHATWG URL parser decides the host and the port (0.6.0
 * review round 10: hand-written patterns for the resolver missed one spelling per round, and a
 * `doi:` label hid the rest). Measured 2026-12-10 with curl and Node's URL parser: an empty port,
 * the scheme's default port (zero-padded too) and a percent-encoded host reach the resolver; any
 * other port, a port that does not match the scheme included, reaches nothing. `null` when the
 * input is not a doi.org link; else `rest` is what follows the host (one `/` or `\` dropped),
 * `path` the raw path, and `reaches` whether the link reaches the resolver at all.
 */
function readResolverLink(written: string): { rest: string; path: string; reaches: boolean } | null {
  // A tab or line break in the scheme and host is dropped, as the parser drops it (0.6.0 review
  // rounds 11-12: "https://d<TAB>oi.org/10..." and "ht<TAB>tps://doi.org/10..." were split at the
  // tab). In the path it stays: whitespace inside a DOI is reported, never joined (pinned).
  const head = /^([^\/\\?#:]*:)([\/\\\t\n\r]*)([^\/\\?#]*)/u.exec(written);
  const s =
    head && /^https?:$/iu.test(head[1].replace(/[\t\n\r]/gu, ''))
      ? head[0].replace(/[\t\n\r]/gu, '') + written.slice(head[0].length)
      : written;
  const m = LINK_START.exec(s);
  if (!m || !m[1]) return null;
  const after = s.slice(m[0].length);
  const rest = after.replace(/^[\/\\]/u, '');
  const path = after.split(/[?#]/u)[0];
  let u: URL;
  try {
    u = new URL(/^https?:/iu.test(s) ? m[0] : 'https://' + m[1]);
  } catch {
    // The parser refused the port (above 65535, not a number, a second port). When the parser
    // reads the host alone as the resolver's, it is still a link, one that reaches nothing (0.6.0
    // review rounds 11-12: it read as no link, so a DOI written in `url` read as no DOI written;
    // the host is read by the parser too, so every spelling it maps to doi.org counts).
    const host = m[1].replace(/^.*@/u, '').replace(/:.*$/u, '');
    let name: string;
    try {
      name = new URL('https://' + host).hostname;
    } catch {
      return null;
    }
    return RESOLVER_HOSTNAME.test(name) ? { rest, path, reaches: false } : null;
  }
  if (!RESOLVER_HOSTNAME.test(u.hostname)) return null;
  return { rest, path, reaches: u.port === '' };
}

/**
 * Reduce any written form of a DOI to the DOI itself: surrounding whitespace removed,
 * resolver URL or `doi:` label removed, percent-encoding decoded. Case is PRESERVED (DOIs
 * are case-insensitive, but callers report the DOI back and some compare case-folded
 * themselves). Anything that is not a DOI is returned trimmed and otherwise unchanged, so
 * shape checks downstream still see it and reject it.
 */
export function cleanDoiInput(doi: string | null | undefined): string {
  return readDoi(doi).doi;
}

/**
 * A doi.org link that does not lead to the DOI read from it: a `.` or `..` path segment (also
 * `%2e`, which a browser reads as a dot), in the link or in the DOI it decodes to, or a raw
 * backslash (a browser reads it as `/`). An encoded backslash (`%5C`) is kept by the browser
 * and doi.org reads it as part of the handle (measured 2026-12-10: the WHATWG URL parser keeps
 * "/10.1/..%5Chelp"; doi.org's handle API names the handle "10.1/..\help"), so it does not.
 */
export function resolverLinkLeadsElsewhere(raw: string): boolean {
  const link = raw.trim();
  const read = readDoiAsWritten(link);
  // A link on a port that reaches no resolver leads nowhere (0.6.0 review round 10: this reader
  // and readDoi disagreed on it). Not a link: the string itself is checked for dot segments.
  return read.link ? read.nowhere || linkLeadsElsewhere(read.path, read.doi) : linkLeadsElsewhere(link.split(/[?#]/u)[0], read.doi);
}

/**
 * A doi.org link whose path is written as a DOI (`10.` or `10/`) but leads elsewhere or nowhere. In
 * a reference's `url` only this is a DOI written that gives none; a doi.org web page there
 * ("/help", "/./", "/help/../x") is a plain address, no DOI written (0.6.0 review round 8).
 */
export function resolverLinkWritesDoiGivingNone(raw: string): boolean {
  const read = readDoiAsWritten(raw.trim());
  return read.link && /^10[./]/u.test(read.doi) && (read.nowhere || linkLeadsElsewhere(read.path, read.doi));
}

/** The raw path (before any `?`/`#`) or the DOI read from it has a dot segment or a raw backslash. */
function linkLeadsElsewhere(path: string, read: string): boolean {
  const p = path.replace(/%2e/giu, '.');
  if (p.includes(String.fromCharCode(92))) return true;
  return [read, p].some((x) => x.split('/').some((seg) => seg === '.' || seg === '..'));
}

/** A DOI as every reader reads it (0.6.0, d-7023fe): one parse, so no reader splits it its own way. */
export interface ParsedDoi {
  /** `cleanDoiInput`'s reading. */
  doi: string;
  /** `doi` without its fragment (`splitDoiFragment`). */
  base: string;
  /** A `#...` the DOI was written with bare (a link's own fragment is already cut), or ''. */
  fragment: string;
  /** Written as a doi.org link (also inside a `doi:` label). */
  link: boolean;
  /** A doi.org link that gives no DOI: it leads to another page than the DOI read from it (`resolverLinkLeadsElsewhere`), or to a resolver page that is no DOI (`/help`). `doi` is then '' and `shape` is `malformed`. */
  elsewhere: boolean;
  /** `full`: `DOI_SHAPE`; `short`: a shortDOI (`SHORT_DOI`); `malformed`: anything else written; `empty`: nothing. */
  shape: 'full' | 'short' | 'malformed' | 'empty';
}

/**
 * Parse a written DOI once: what `cleanDoiInput` reads, whether it was a link, its shape, and
 * its fragment. `isMalformedDoi`, `isShortFormDoi`, deduplication's DOI comparison and
 * `doiForLookup` all read it from here.
 */
export function parseDoi(input: string | null | undefined): ParsedDoi {
  const { doi, link, elsewhere } = readDoi(input);
  const { base, fragment } = splitDoiFragment(doi);
  const shape = elsewhere ? 'malformed' : !doi ? 'empty' : DOI_SHAPE.test(doi) ? 'full' : SHORT_DOI.test(doi) ? 'short' : 'malformed';
  return { doi, base, fragment, link, elsewhere, shape };
}

/**
 * A DOI's `#...` part: from the first `#` that has a character after it. Some registered DOIs
 * hold one (10.15475/dhz/kfn/1918/12/28#page-1); a final `#` (Wiley SICI DOIs end `CO;2-#`)
 * is part of the DOI, never a fragment. One rule for deduplication and the lookups: before
 * 0.6.0 they split `10.1/a#b#c` at different `#`s.
 */
export function splitDoiFragment(doi: string): { base: string; fragment: string } {
  const at = doi.search(/#./u);
  return at >= 0 ? { base: doi.slice(0, at), fragment: doi.slice(at) } : { base: doi, fragment: '' };
}

/**
 * The one reading of a written DOI. A doi.org link that leads elsewhere gives no DOI (''), for
 * every reader at once (0.6.0 review round 5: the relation, replacement and direct-input
 * readers each had their own check, and three of them missed a `doi:` label or had none).
 */
function readDoi(doi: string | null | undefined): { doi: string; link: boolean; elsewhere: boolean } {
  const read = readDoiAsWritten(doi);
  // Also a resolver page that is no DOI ("https://doi.org/help", the bare resolver): the link
  // gives no DOI either (0.6.0 review round 6: its page name was looked up as one).
  const elsewhere = read.link && (read.nowhere || !/^10[./]/u.test(read.doi) || linkLeadsElsewhere(read.path, read.doi));
  return { doi: elsewhere ? '' : read.doi, link: read.link, elsewhere };
}

function readDoiAsWritten(doi: string | null | undefined): { doi: string; link: boolean; nowhere: boolean; path: string } {
  if (typeof doi !== 'string') return { doi: '', link: false, nowhere: false, path: '' };
  let d = doi.trim();
  // A label and a link in either order, each read the same way ("doi: https://doi.org/10.x/y",
  // "https://doi.org/doi:10.x/y"): a link inside a label is still a link (v0.3.0 review 9; 0.6.0
  // review round 10: the port and encoded-host checks ran before the label was removed).
  let isLink = false;
  let nowhere = false;
  let path = '';
  for (let i = 0; i < 4; i++) {
    const before = d;
    d = d.replace(DOI_LABEL, '').trim();
    const link = readResolverLink(d);
    if (link) {
      if (!isLink) path = link.path;
      isLink = true;
      nowhere ||= !link.reaches;
      d = link.rest.trim();
    }
    if (d === before) break;
  }
  // In a resolver link a raw "?" starts the query and a raw "#" the fragment: neither is part
  // of the DOI (a DOI's own "#" or "?" is written %23 / %3F in a link, and is decoded below).
  // Cut before decoding. A final "#" stays, with or without a query after it: Wiley SICI DOIs
  // end in "CO;2-#".
  if (isLink) {
    const cut = d.search(/[?#]/);
    // Only after a SICI check slot ("...CO;2-#"): an empty fragment after any other DOI is the
    // link's own (0.6.0 review round 8: "https://doi.org/10.48550/arXiv.1706.03762#" was looked up
    // with its "#"; measured 2026-12-10, the link reaches the same record as without it).
    if (cut >= 0) d = /^#(?:\?.*)?$/.test(d.slice(cut)) && d.slice(0, cut).endsWith('-') ? d.slice(0, cut + 1) : d.slice(0, cut);
  }
  // Only a "?" written as such starts a query; one decoded from %3F is part of the DOI.
  const rawQuery = d.includes('?');
  if (/%[0-9a-f]{2}/i.test(d)) {
    try {
      const decoded = decodeURIComponent(d);
      // An escape that decodes to whitespace ("10.1000/a%20b") is kept encoded, written bare
      // or inside a resolver URL alike: decoding it would turn a well-formed DOI into one
      // with a space in it, which the shape check then reports as malformed (0.2.x kept
      // the encoded form and called it well-formed).
      if (countWhitespace(decoded) <= countWhitespace(d)) d = decoded;
    } catch {
      // A malformed escape is left as written; the shape check will reject it.
    }
  }
  d = d.trim();
  // A shortDOI ("10/gt3vmw") arrives in the same links and citations as a full DOI. Its
  // token is letters and digits only, so a "#..." after it is never part of it.
  const isShort = SHORT_DOI_START.test(d);
  if (isShort) d = d.replace(/#.*$/, '');
  if (DOI_START.test(d) || isShort) {
    for (let prev = ''; prev !== d; ) {
      prev = d;
      d = stripLinkTail(stripCitationTail(d), rawQuery);
    }
  }
  return { doi: d, link: isLink, nowhere, path };
}

/**
 * What a copied link leaves after a DOI written without its resolver (v0.3.0 reviews 7 and
 * 8): a query of `key=value` pairs ("?utm_source=x"), a lone final "?", and trailing
 * slashes. Before, only deduplication dropped them, so the preprint, retraction and Crossref
 * lookups asked for "10.x/y?utm_source=x", got no record, and a preprint read as clean.
 * Measured 2026-11-22 (doi.org handle API, DataCite search): "10.5334/irsp.571/" is not a
 * DOI and "10.5334/irsp.571" is; one DataCite DOI holds "?" (10.4125/pd00??th), none a
 * `key=value` query. NOT cut from a DOI written bare: a "#..." fragment (28,387 DataCite DOIs
 * hold one, e.g. 10.15475/dhz/kfn/1918/12/28#page-1, a different DOI from .../28) and a
 * page ending ("/full", "/pdf": 10.58079/pdf and 10.82364/144/ssu/ref/meta/full are DOIs).
 */
function stripLinkTail(doi: string, rawQuery: boolean): string {
  return (rawQuery ? doi.replace(/\?(?:\S*=\S*)?$/, '') : doi).replace(/\/+$/, '');
}

function countWhitespace(s: string): number {
  return s.match(/\s/g)?.length ?? 0;
}

const CLOSE_TO_OPEN: Record<string, string> = { ')': '(', ']': '[', '>': '<', '}': '{' };

/**
 * What a citation writes after a DOI ("[preprint]", "(PMID 123)", "Accessed 2020") follows
 * a space; it starts with a bracket or one of these words.
 */
const CITATION_TAIL = /^(?:[\[(]|(?:doi|pmid|pmcid|available|accessed|retrieved|epub|published|pdf|url)\b|https?:)/i;

/**
 * What a citation puts after a DOI is not part of it (review 2026-11-19). A space is cut at
 * only when a citation tail follows it: "10.1371/journal.pone. 0123456" is a DOI broken by a
 * space, and stays whole so the shape check reports it, as 0.2.x did, instead of becoming the
 * different DOI "10.1371/journal.pone". Trailing . , ; : and quotes are sentence
 * punctuation; a closing bracket is dropped only when it closes nothing inside the DOI, so
 * "10.1016/S0140-6736(20)30183-5" and SICI forms ending in ">" stay whole while
 * "10.1101/x)." loses ")." Applied to input that starts with a DOI only.
 */
function stripCitationTail(doi: string): string {
  const m = doi.match(/^(\S+)\s+([\s\S]*)$/);
  let d = m && CITATION_TAIL.test(m[2]) ? m[1] : doi;
  const count = (ch: string) => d.split(ch).length - 1;
  for (;;) {
    const last = d.slice(-1);
    if (/[.,;:'"‘’“”]/.test(last)) d = d.slice(0, -1);
    else if (CLOSE_TO_OPEN[last] && count(last) > count(CLOSE_TO_OPEN[last])) d = d.slice(0, -1);
    else return d;
  }
}

/** `encodeURIComponent(cleanDoiInput(doi))` — the only form a DOI may take inside a URL. */
export function doiForUrl(doi: string | null | undefined): string {
  return encodeURIComponent(cleanDoiInput(doi));
}

/**
 * Fold text for similarity matching: Unicode-aware. Accents on Latin, Greek and Cyrillic
 * letters are removed by decomposition (Muller for M-umlaut-ller, Cyrillic short i -> i, the
 * Turkish dotted capital I -> i); so are the optional vowel points of Hebrew and Arabic, which
 * most writing leaves out. Every letter, digit and combining mark of every other script is
 * kept, recomposed (Japanese voiced kana stay voiced; a Devanagari vowel sign stays). Before
 * 0.5.0 every combining mark was dropped, so voiced and unvoiced kana matched and Indic words
 * lost their vowels (review r3 2026-11-19). A mark with no letter before it (an emoji's
 * variation selector, U+FE0F) and every variation selector are dropped, so a warning sign
 * glued to "guaranteed" folds the same with or without its selector (consult 2026-12-09).
 * All other characters become one space.
 */
const FOLD_EXTRA: Record<string, string> = { 'ø': 'o', 'ł': 'l', 'ß': 'ss', 'đ': 'd', 'ı': 'i', 'æ': 'ae', 'œ': 'oe', 'þ': 'th' };
/**
 * Hebrew points and cantillation, Arabic harakat, Quranic and extended Arabic marks: optional
 * vocalisation. Not the marks that spell a different letter: U+0653-0655 (madda, hamza above
 * and below; U+0623 decomposes to alef + hamza) and U+065F wavy hamza (review round 2), the
 * Hebrew shin and sin dots U+05C1-05C2, and the tone marks U+08EA-08EF (review round 3). Syriac
 * vowel points and its other optional marks (U+0730-074A) and the Arabic marks U+08CA-08D2 since 0.9.0
 * (d-08b392).
 */
const OPTIONAL_POINTS = /[\u0591-\u05C0\u05C3-\u05C7\u0610-\u061A\u064B-\u0652\u0656-\u065E\u0670\u06D6-\u06ED\u0730-\u074A\u08CA-\u08E9\u08F0-\u08FF]/gu;
/** Variation selectors, Mongolian free variation selectors included. */
const VARIATION_SELECTORS = /[\uFE00-\uFE0F\u180B-\u180D\u180F\u{E0100}-\u{E01EF}]/gu;
/**
 * Characters that are not part of the word and do not split it: every invisible format character
 * (Unicode category Cf: soft hyphen, zero-width non-joiner and joiner, word joiner, byte-order
 * mark, direction marks and controls, the Mongolian vowel separator, invisible math operators,
 * deprecated format controls, number signs, interlinear annotation marks, tag characters), and
 * Arabic tatweel (a stretch, not a letter). PDF extraction leaves them inside words. Before review
 * round 2 they split a word in two; until 0.9.0 (d-fa5add) a hand-kept list of 18 was removed and
 * the other 152 still split it. The one exception is U+200B ZERO WIDTH SPACE, a place a word may
 * break (used between words in some scripts and titles), which stays a word boundary (round 4).
 */
const INVISIBLE_IN_WORD = /\u0640|(?!\u200B)\p{Cf}/gu;

/**
 * The text without the characters `foldForMatch` removes from inside words. For a reader that
 * splits text before folding it: JavaScript's `\s` matches U+FEFF, so a byte-order mark inside a
 * word split it there (0.9.0).
 */
export function withoutInvisibleInWord(text: string): string {
  return text.replace(INVISIBLE_IN_WORD, '');
}

/** Kana voicing marks (dakuten, handakuten): part of one kana, not a letter of their own. */
const KANA_VOICING = /[\u3099\u309A]/gu;

/**
 * The length of a word for the title word-length rules: its letters after full decomposition
 * (a two-syllable Hangul word is five, as its romanisation is), with a kana voicing mark not
 * counted ("ga" is as long as "ka"; 0.9.0, d-035dff).
 */
export function matchLength(word: string): number {
  return [...word.normalize('NFKD').replace(KANA_VOICING, '')].length;
}

export function foldForMatch(text: string | null | undefined): string {
  if (typeof text !== 'string') return '';
  return text
    .normalize('NFKD')
    .replace(VARIATION_SELECTORS, '')
    .replace(INVISIBLE_IN_WORD, '')
    .replace(/([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])\p{M}+/gu, '$1')
    // Only the marks among these code points (U+05BE maqaf and U+05C0 paseq are punctuation).
    .replace(OPTIONAL_POINTS, (c) => (/\p{M}/u.test(c) ? '' : c))
    .normalize('NFC')
    .toLowerCase()
    // Letters NFKD does not decompose: Østergaard, Łukasz, Straße, Đorđević, ı.
    .replace(/[øłßđıæœþ]/g, (c) => FOLD_EXTRA[c] ?? c)
    // A mark after no letter, digit or mark belongs to nothing.
    .replace(/(^|[^\p{L}\p{M}\p{N}])\p{M}+/gu, '$1')
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ------------------------------------------------------------------------------ names

/**
 * One author name, read once. `parseName` is the only place the library decides which part
 * of a name is the surname; deduplication and `splitAuthorList` use it.
 */
export interface ParsedName {
  /** Folded surname ("van der berg", "garcia marquez"). For order `unknown`, the whole folded name. */
  surname: string;
  /** Folded initials of the given names, in order ("ja"); `''` when none are written or the order is unknown. */
  initials: string;
  /** Folded given names, one word per name or initial ("john a"), present only when at least one is written in full. */
  given?: string;
  /**
   * `known`: a comma, initials at one end ("Smith JA", "J. A. Smith"), initials before a
   * surname ("John A. Smith"), or a single word (a surname alone). `unknown`: two or more
   * full words with no comma and no initial ("Wang Wei", "John Smith"): either word could be
   * the surname, and no guess is made.
   */
  order: 'known' | 'unknown';
  /** The name as given. */
  raw: string;
}

/** Jr and Sr are always suffixes; a roman numeral is one unless it is the only given part ("Ivanov II"). */
const SUFFIX = /^(?:jr|sr)\.?$/i;
const ROMAN_SUFFIX = /^(?:ii|iii|iv)\.?$/i;

/** A name with no case information (all lower-case or all capitals). */
function isCaseless(text: string): boolean {
  return !(/\p{Ll}/u.test(text) && /\p{Lu}/u.test(text));
}

/**
 * The one definition of initials: "J", "J.", "JA", "J.A.", "J.-P.", "J-H" (one to three
 * letters, a trailing comma ignored). A single letter of any case is an initial ("alder j").
 * Two or three letters with no separator ("JA") are initials only in a name written in
 * mixed case: in "WANG WEI" or "smith ja" they could be a word.
 */
function isInitialsToken(token: string, caseless: boolean): boolean {
  const t = token.replace(/,+$/, '');
  const parts = t.match(/\p{L}[.\-‐]*/gu);
  if (!parts || parts.join('') !== t || parts.length > 3) return false;
  if (parts.length === 1) return true;
  if (!caseless && /^[\p{Lu}.\-‐]+$/u.test(t)) return true;
  return parts.slice(0, -1).every((p) => p.length > 1);
}

function tokensOf(text: string): string[] {
  return text.split(/\s+/).map((t) => t.replace(/,+$/, '')).filter((t) => t.length > 0);
}

function withoutTrailingEtAl(text: string): string {
  return text.trim().replace(/,?\s*\bet\.?\s+al\b\.?$/i, '').trim();
}

/** Four undotted capitals ("SMCL"): initials only as the last word of a Vancouver name. */
const FOUR_INITIALS = /^\p{Lu}{4}$/u;

/** Initials and given names from the given-name tokens. */
function givenParts(tokens: string[], caseless: boolean, four = false): { initials: string; given?: string } {
  const items: string[] = [];
  let anyFull = false;
  for (const t of tokens) {
    if (isInitialsToken(t, caseless) || (four && FOUR_INITIALS.test(t))) {
      items.push(...[...foldForMatch(t).replace(/ /g, '')]);
    } else {
      const words = foldForMatch(t).split(' ').filter(Boolean);
      if (words.length > 0) anyFull = true;
      items.push(...words);
    }
  }
  const initials = items.map((w) => w.slice(0, 1)).join('');
  return anyFull ? { initials, given: items.join(' ') } : { initials };
}

/**
 * Read one author name into surname, initials and given names (see {@link ParsedName}).
 * Suffixes (Jr, Sr, II, III, IV after other given parts) and a trailing "et al." are
 * dropped. Folded input is read too: in "alder j" the one-letter word is the initial.
 */
export function parseName(raw: string): ParsedName {
  const original = typeof raw === 'string' ? raw : '';
  const text = withoutTrailingEtAl(original);
  const caseless = isCaseless(text);
  const known = (surname: string, given: string[], four = false): ParsedName => ({
    surname: foldForMatch(surname),
    ...givenParts(given, caseless, four),
    order: 'known',
    raw: original,
  });

  const comma = text.indexOf(',');
  if (comma >= 0) {
    let surnameTokens = tokensOf(text.slice(0, comma));
    if (surnameTokens.length > 1 && SUFFIX.test(surnameTokens[surnameTokens.length - 1])) surnameTokens = surnameTokens.slice(0, -1);
    let given = tokensOf(text.slice(comma + 1)).filter((t) => !SUFFIX.test(t));
    if (given.length > 1) given = given.filter((t) => !ROMAN_SUFFIX.test(t));
    return known(surnameTokens.join(' '), given);
  }

  const tokens = tokensOf(text);
  for (;;) {
    const last = tokens[tokens.length - 1];
    if (tokens.length > 1 && SUFFIX.test(last)) tokens.pop();
    else if (tokens.length > 2 && ROMAN_SUFFIX.test(last)) tokens.pop();
    else break;
  }
  if (tokens.length <= 1) return known(tokens.join(' '), []);

  // Particles before one word: a surname alone ("van der Berg").
  let p = 0;
  while (p < tokens.length - 1 && /^\p{L}+$/u.test(tokens[p]) && isParticle(tokens[p])) p++;
  // A separate "d" or "D" before one word is an initial ("D Smith", folded "d smith"): the
  // particle d is written joined to its surname ("D'Angelo", one token), so it is never read
  // from a separate one-letter word here (0.10.0, d-7af332). The folded "d angelo" is read the
  // same way; deduplication also compares its particle reading.
  if (p === 1 && tokens.length === 2 && /^d$/i.test(tokens[0])) return known(tokens[1], [tokens[0]]);
  if (p === tokens.length - 1) return known(tokens.join(' '), []);

  const n = tokens.length;
  // Four undotted capitals after a surname written in mixed case are initials ("Gioia SMCL",
  // "Kerr AAFS"), as the matcher reads them (v0.10.0 consult rounds 3 and 6).
  const four = !caseless && n >= 2 && FOUR_INITIALS.test(tokens[n - 1]) && /\p{Ll}/u.test(tokens[n - 2]);
  const flags = tokens.map((t, i) => isInitialsToken(t, caseless) || (four && i === n - 1));
  // Leading particles are part of the surname, even a one-letter one ("o brien z" is
  // O'Brien Z. folded, not three unknown words: round 11).
  if (!flags[p] && flags[n - 1]) {
    // Vancouver: "Smith JA", "van der Berg JH", "lee j h", "o brien z".
    let r = n - 1;
    while (r > p && flags[r - 1]) r--;
    // Surname first, then a full given name and an initial with a period ("Smith John A."):
    // the surname is the first word (with its particles), the rest are given names. A
    // Vancouver list writes its initials without periods, so "Garcia Marquez G" keeps its
    // two-word surname (round 11).
    const periodInitial = tokens.slice(r).some((t) => t.includes('.'));
    if (periodInitial && !caseless && r - p >= 2 && tokens.slice(p + 1, r).every((t) => /^\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?$/u.test(t))) {
      return known(tokens.slice(0, p + 1).join(' '), tokens.slice(p + 1));
    }
    return known(tokens.slice(0, r).join(' '), tokens.slice(r), four);
  }
  if (!flags[n - 1] && flags.some(Boolean)) {
    // Given names first: the surname is everything after the last initial
    // ("J. A. Smith", "G. Garcia Marquez", "John A. Smith").
    const lastInitial = flags.lastIndexOf(true);
    return known(tokens.slice(lastInitial + 1).join(' '), tokens.slice(0, lastInitial + 1));
  }
  return { surname: foldForMatch(tokens.join(' ')), initials: '', order: 'unknown', raw: original };
}

function isEtAl(piece: string): boolean {
  return /^et\.?\s+al\b\.?$/i.test(piece.trim());
}

/**
 * Acronyms of intergovernmental and public bodies. Written alone in an author list they are
 * an organisation, so the capitals after them are the next author, not their initials
 * ("EC, IMF, OECD, UN and World Bank" is five; v0.10.0 consult round 6).
 */
const ORG_ACRONYM = new Set(['EC', 'EU', 'IMF', 'OECD', 'UN', 'WHO', 'UNESCO', 'UNICEF', 'WFP', 'FAO', 'ILO', 'UNDP', 'UNEP', 'UNHCR', 'UNFPA', 'UNAIDS', 'UNCTAD', 'UNIDO', 'IFAD', 'WTO', 'IEA', 'IPCC', 'NASA', 'NOAA', 'CDC', 'NIH', 'NSF', 'ECB', 'ADB', 'AfDB', 'IDB', 'EBRD', 'EIB', 'IOM', 'WMO', 'ITU', 'UNODC', 'OHCHR', 'UNRWA', 'NICE']);

/** A connector inside an organisation's name: "Department OF Health", "Centers FOR Disease Control". */
const ORG_CONNECTOR = /^(?:of|for|on)$/;

/**
 * The head of an organisation's name: three words or more, a lower-case connector ("of",
 * "for", "on") among them, every other word capitalised ("Department of Health", "National
 * Academies of Sciences", "U.S. Department of Health").
 */
function isOrgHead(piece: string): boolean {
  const words = piece.split(/\s+/).filter(Boolean);
  if (words.length < 3 || !words.some((w) => ORG_CONNECTOR.test(w))) return false;
  return words.every((w) => ORG_CONNECTOR.test(w) || /^(?:and|the|&)$/.test(w) || /^\p{Lu}/u.test(w));
}

/**
 * The rest of an organisation's name after "and" or a comma ("Human Services", "Engineering",
 * "Prevention", "Social Care"): one or two capitalised words written out (no initial), none
 * naming an organisation of its own ("National Research Council"), no connector, and not a surname
 * whose initials come next ("..., Smith, J."). After the word "and" up to four words ("Department of
 * Education and Early Childhood Development"), unless three or more end in a country and repeat a
 * word of the head ("Department of Health and Public Health England" names two; consult rounds 3-5); after "&" or a comma three words are an organisation
 * of their own ("Department of Health and Social Care & Public Health England" names two; v0.10.0
 * consult rounds 1-2).
 */
const NATION = /^(?:England|Scotland|Wales|Ireland|Britain|Kingdom|Canada|Australia|Zealand|America|States|Europe|Africa|India)$/u;

function isOrgTail(piece: string, next: string | undefined, sep = '', head?: string): boolean {
  const words = piece.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > (/^\s*and\s*$/iu.test(sep) ? 4 : 2)) return false;
  // Three words or more ending in a country and repeating a word of the organisation before them
  // ("Department of Health and Public Health England") name a body of their own; "Department of
  // Health and Social Services Northern Ireland" and "Division of Mental Health and Mental
  // Retardation Services" are one (consult rounds 3-5).
  if (words.length >= 3 && head !== undefined && NATION.test(words[words.length - 1])) {
    const own = new Set(head.split(/\s+/).filter((w) => /^\p{Lu}/u.test(w)));
    if (words.some((w) => own.has(w))) return false;
  }
  if (!words.every((w) => /^\p{Lu}\p{Ll}/u.test(w)) || GROUP_WORD.test(piece)) return false;
  return next === undefined || !tokensOf(next).every((t) => isInitialsToken(t, false));
}

/**
 * The text cut into the organisation names written in it, kept whole, and the runs between
 * them ("Department of Health and Human Services; Smith, J." gives the group and "Smith, J.").
 * Null when it names no organisation joined by "and", "&" or a comma (0.10.0, d-60625c).
 */
function groupRuns(text: string): Array<{ text: string; group: boolean }> | null {
  const parts = text.split(/(\s*(?:,\s*(?:and\b|&)?|;|&|\band\b)\s*)/i);
  const units: Array<{ text: string; sep: string; group: boolean }> = [];
  let found = false;
  for (let k = 0; k < parts.length; k += 2) {
    const piece = parts[k].trim();
    const sep = k > 0 ? parts[k - 1] : '';
    if (!piece) continue;
    const last = units[units.length - 1];
    const next = parts[k + 2]?.trim();
    // One capitalised word, then "and" and an organisation's name, opening the list is one
    // organisation ("Food and Agriculture Organization of the United Nations"; consult round 6).
    if (last && k === 2 && /^\s*and\s*$/iu.test(sep) && /^\p{Lu}\p{Ll}+$/u.test(last.text) && /^\p{Lu}/u.test(piece) && GROUP_WORD.test(piece)) {
      last.text = `${last.text}${sep}${piece}`;
      last.group = true;
      found = true;
    } else if (last && !sep.includes(';') && isOrgHead(last.text) && isOrgTail(piece, parts[k + 1]?.includes(',') ? next : undefined, sep, last.text)) {
      last.text = `${last.text}${sep}${piece}`;
      last.group = true;
      found = true;
    } else {
      units.push({ text: piece, sep, group: false });
    }
  }
  if (!found) return null;
  const runs: Array<{ text: string; group: boolean }> = [];
  for (const u of units) {
    const last = runs[runs.length - 1];
    if (!u.group && last && !last.group) last.text = `${last.text}${u.sep}${u.text}`;
    else runs.push({ text: u.text, group: u.group });
  }
  return runs;
}

function splitOne(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const runs = groupRuns(trimmed);
  if (runs) return runs.flatMap((r) => (r.group ? [r.text] : splitPeople(r.text)));
  return splitPeople(trimmed);
}

function splitPeople(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const caseless = isCaseless(trimmed);
  const allInitials = (piece: string) => {
    const toks = tokensOf(piece);
    return toks.length > 0 && toks.every((t) => isInitialsToken(t, caseless));
  };
  const hasInitial = (piece: string) => tokensOf(piece).some((t) => isInitialsToken(t, caseless));
  // One comma and no initial on either side is one name ("Smith, John"), as a string or as
  // an array element: a full given name, not a second author.
  if (!/[;&]|\band\b/i.test(trimmed)) {
    const sides = trimmed.split(',');
    if (sides.length === 2 && sides.every((s) => s.trim().length > 0 && !hasInitial(s))) return [trimmed];
  }
  const out: string[] = [];
  for (const group of trimmed.split(/\s*(?:;|&|\band\b)\s*/i)) {
    const groupStart = out.length;
    for (const piece of group.split(',').map((s) => s.trim()).filter((s) => s.length > 0)) {
      if (isEtAl(piece)) continue;
      const prev = out[out.length - 1];
      const isSuffix = SUFFIX.test(piece) || ROMAN_SUFFIX.test(piece);
      // Initials join the surname before them, unless that entry already has its given
      // part ("Smith, J., LI, X.": LI starts a new author). A given part mixing full names
      // and initials ("John A.", "J. Alan") joins a bare surname (no initial of its own:
      // "Smith JA, Jones KB" stays two Vancouver names) written before it after a comma, never
      // one before ";", "&" or "and" ("Department of Health and Smith J" is two authors; 0.10.0).
      // Initials alone join only within their group either: "UNESCO, UNICEF, and WFP" is three
      // (WFP is no initials of UNICEF; consult round 5).
      const givenPart = (allInitials(piece) && out.length > groupStart) || (hasInitial(piece) && out.length > groupStart && prev !== undefined && !hasInitial(prev));
      if (prev !== undefined && (isSuffix || (givenPart && !prev.includes(',') && !ORG_ACRONYM.has(prev)))) {
        out[out.length - 1] = `${prev}, ${piece}`;
      } else {
        out.push(piece);
      }
    }
  }
  return out;
}

/**
 * Split a written author list into one entry per author.
 *
 * The comma is ambiguous: in "Smith, J., Jones, K." it separates surname from initials AND
 * author from author. Rule: `;`, `&` and the word "and" always separate authors; a comma
 * separates authors unless what follows it is only initials (the {@link parseName}
 * definition: "J.", "JA", "J.-P.") or a suffix (Jr., III), which is joined to the surname
 * before it. "et al." is dropped. Every element of an array goes through the same rule
 * ("Smith J, Jones K" as one element is two authors), except that a string or element with
 * exactly one comma, no `;`/`&`/"and", and no initial on either side ("Smith, John") stays
 * one name.
 */
export function splitAuthorList(authors: string | readonly string[] | null | undefined): string[] {
  if (authors === null || authors === undefined) return [];
  if (Array.isArray(authors)) return authors.flatMap((a) => splitOne(String(a ?? '')));
  return splitOne(String(authors));
}

/** Is y[-m[-d]] a real calendar date (year 1000-9999, month 1-12, day within the month)? */
export function isCalendarDate(y: unknown, m?: unknown, d?: unknown): boolean {
  if (!Number.isInteger(y) || (y as number) < 1000 || (y as number) > 9999) return false;
  if (m === undefined) return d === undefined;
  if (!Number.isInteger(m) || (m as number) < 1 || (m as number) > 12) return false;
  if (d === undefined) return true;
  const year = y as number;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const max = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][(m as number) - 1];
  return Number.isInteger(d) && (d as number) >= 1 && (d as number) <= max;
}

/**
 * Crossref `date-parts` as ISO text: [2019, 3, 5] -> "2019-03-05", [2019, 3] -> "2019-03",
 * [2019] -> "2019". Undefined when there is no year, or when the parts are not a calendar date:
 * a day without a month ([2022, null, 42]; before 0.5.0 it read as "2022"), month 13, or
 * 30 February (before 0.5.0 written out as "2024-02-30", consult 2026-12-09). The retraction
 * reader keeps a deposited non-date visible through its own path (`formatRawDateParts`).
 */
export function formatDateParts(parts: unknown): string | undefined {
  if (!Array.isArray(parts)) return undefined;
  // A part written as digit text ("2019", "3") is that number; any other text is no date
  // (0.7.0, d-03210f: before, digit text was no date; Crossref's schema says numbers, and none of
  // 2,585 recorded dates had text parts).
  const [y, m, d] = readDigitText(parts);
  const mm = m === null ? undefined : m;
  const dd = d === null ? undefined : d;
  if (!isCalendarDate(y, mm, dd)) return undefined;
  return formatRawDateParts([y, mm, dd]);
}

/**
 * The day of a Crossref notice's `updated` (or `date`) field: its `date-parts` when they form a
 * real calendar date, else the date of its `date-time`, else undefined. A notice dated only by
 * `date-time` had no date before 0.5.0 (review round 2).
 */
export function noticeDay(field: unknown): string | undefined {
  const f = field as any;
  const fromParts = formatDateParts(f?.['date-parts']?.[0]);
  const fromTime = noticeDateTimeDay(f?.['date-time']);
  // Parts that give only the year or month yield to a date-time whose day lies inside them
  // (0.7.0, d-afd1d7: [[2020]] with "2020-03-05T..." was "2020").
  if (fromParts && fromTime && fromParts.length < 10 && fromTime.startsWith(`${fromParts}-`)) return fromTime;
  return fromParts ?? fromTime;
}

/** The day of a real ISO date-time with a time part, else undefined. */
function noticeDateTimeDay(dt: unknown): string | undefined {
  // The time part must be a real time too: '2020-01-02T99:99Z' and a bare 'T' are no date
  // (review round 3; the same rule as the retraction reader's).
  const m = typeof dt === 'string'
    ? /^\s*(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?\s*$/u.exec(dt)
    : null;
  return m && isCalendarDate(Number(m[1]), Number(m[2]), Number(m[3])) ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}

/**
 * Order two notice days (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`) earliest first, at the precision both
 * carry: a date sorts by the last day of the period it names, then the finer one first, so a
 * year-only "2020" comes after "2020-03-05" (it may be later) and before "2021-01-01". A missing
 * or unreadable date sorts last. The rule the retraction check orders notices by; before 0.7.0
 * the expression-of-concern and replies checks sorted the text, and "2020" came first (d-afd1d7).
 */
export function compareNoticeDays(a: string | null | undefined, b: string | null | undefined): number {
  const key = (s: string | null | undefined): [number, number] => {
    const m = typeof s === 'string' ? /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(s) : null;
    // Not a calendar date ("2020-12-32", month 13) sorts last, like an unreadable one.
    if (!m || !isCalendarDate(Number(m[1]), m[2] ? Number(m[2]) : undefined, m[3] ? Number(m[3]) : undefined)) return [Infinity, 3];
    // A plain number per period end (yyyymmdd, 99 past a month's or year's last day): Date.UTC
    // reads years 0-99 as 1900-1999 (consult 2026-12-10, v0.7.0 round 1).
    const y = Number(m[1]) * 10000;
    if (m[3]) return [y + Number(m[2]) * 100 + Number(m[3]), 0];
    if (m[2]) return [y + Number(m[2]) * 100 + 99, 1];
    return [y + 9999, 2];
  };
  const [ea, ra] = key(a);
  const [eb, rb] = key(b);
  if (ea !== eb) return ea < eb ? -1 : 1;
  return ra - rb;
}

/** Date parts with each part written as digit text ("2019", "3") read as that number. */
function readDigitText(parts: unknown[]): unknown[] {
  return parts.map((p) => (typeof p === 'string' && /^\d{1,4}$/.test(p) ? Number(p) : p));
}

/**
 * Pad y[-m[-d]] as written, without checking it is a calendar date. Undefined with no numeric
 * year. Digit text reads as its number, as in `formatDateParts` (0.7.0).
 */
export function formatRawDateParts(parts: unknown): string | undefined {
  if (!Array.isArray(parts)) return undefined;
  const [y, m, d] = readDigitText(parts);
  if (typeof y !== 'number') return undefined;
  // A present month or day that is not a number ([2024, '13']) is no date (review round 2), nor
  // a part that is negative or fractional ([-5], [2020, 1.5]; review round 3).
  if ((m != null && typeof m !== 'number') || (d != null && typeof d !== 'number')) return undefined;
  if ([y, m, d].some((n) => typeof n === 'number' && !(Number.isInteger(n) && n >= 0))) return undefined;
  if (typeof m !== 'number' && d !== undefined && d !== null) return undefined;
  let s = String(y).padStart(4, '0');
  if (typeof m === 'number') s += `-${String(m).padStart(2, '0')}`;
  if (typeof m === 'number' && typeof d === 'number') s += `-${String(d).padStart(2, '0')}`;
  return s;
}

/**
 * The one key two DOIs are compared by: the DOI as `cleanDoiInput` reads it (resolver, label and
 * percent-encoding removed), ASCII letters lower-cased and nothing else (DOI Handbook 3.3: DOIs
 * are case-insensitive for Basic Latin only; before 0.5.0 a capital and a small A-umlaut were
 * one DOI), and a repeated slash right after the prefix read as one (real records write
 * 10.1037//0882-7974.17.4.677 for 10.1037/0882-7974.17.4.677). A doubled slash inside the
 * suffix is kept: 10.1234/a//b is not 10.1234/a/b (consult 2026-12-09).
 *
 * Escapes are decoded once, as `cleanDoiInput` decodes them. Decoding until none is left was
 * tried for 0.7.0 and dropped: it made distinct DOIs one (10.1000/a/b and a record of
 * 10.1000/a%252Fb) and broke the match of a DOI holding %20 with its own record (consult
 * 2026-12-10, v0.7.0 round 1).
 */
export function doiIdentityKey(doi: string | null | undefined): string {
  return cleanDoiInput(doi)
    .replace(/[A-Z]/g, (c) => c.toLowerCase())
    .replace(/^(10\.[^/]+)\/{2,}/, '$1/');
}

/**
 * An ISSN in the one form the indexes answer to: "1932-6203", check digit X upper-cased.
 * Accepts it with or without the hyphen, with spaces, or with an `ISSN` label. Null for
 * anything that is not eight ISSN characters. DOAJ finds `issn:1932-6203` and returns
 * nothing for `issn:19326203` (measured 2026-11-18), so the hyphen is not optional.
 */
export function normalizeIssn(issn: string | null | undefined): string | null {
  if (typeof issn !== 'string') return null;
  const s = issn.replace(/^\s*(?:e-?|p-?)?issn\s*:?\s*/i, '').replace(/[\s\u2010-\u2015\u2212-]/g, '').toUpperCase();
  if (!/^\d{7}[\dX]$/.test(s)) return null;
  // The ISSN check digit (mod 11): without it a page range "1648-1655" or a year range
  // "2019-2020" has the same shape as an ISSN.
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += Number(s[i]) * (8 - i);
  const check = (11 - (sum % 11)) % 11;
  if (s[7] !== (check === 10 ? 'X' : String(check))) return null;
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}


