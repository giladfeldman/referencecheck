import type { ReferenceInput } from '../types.js';
import type { JournalMetadata, VenueSource } from './types.js';
import type { MetadataCredentials } from '../http/credentials.js';
import { log } from '../util/log.js';
import { searchOpenAlexByJournalName, resolveOpenAlexByDOI, journalNameKey } from './openAlex.js';
import { DOI_SHAPE, doiIdentityKey, normalizeIssn, PAGE_ENDING, parseDoi } from '../util/normalize.js';
import { doiSkippedNote, isShortFormDoi, referenceDoi, referenceDoiCandidates, referenceDoiRejected } from '../doi/doiShape.js';
import { doiForLookup, doiNotes, resolveReferenceDoi, type ReferenceDoiNotes } from '../doi/shortDoi.js';
import { YEAR_SRC } from '../util/years.js';
import { decodeEntities } from '../util/entities.js';
import { journalFromLocator, namesBookOrProceedings, PUBLISHER } from './journalFromLocator.js';

/** The Vancouver year slot ("Lancet. 2019;393:1", "2019 Mar 3;12(1)") and a closing IEEE year
 * (", 2015."), over the one year range the year readers use (0.9.0, d-9876b7). */
const VANCOUVER_YEAR = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${YEAR_SRC})(?:\s+\p{Lu}\p{Ll}{2,8}\.?(?:\s*[-/–]\s*\p{Lu}\p{Ll}{2,8}\.?)?(?:\s+\d{1,2}(?:\s*[-–]\s*\d{1,2})?)?)?\s*[;:]\s*\d`, 'u');
const CLOSING_YEAR = new RegExp(String.raw`,\s*(?:${YEAR_SRC})\.?\s*$`);
/**
 * A year written bare right after the author list, as its own field: "& Dabbish, L. 2015. Working
 * with machines ..." (Academy of Management), "Feldman G. 2017 Making sense of agency ..." (Royal
 * Society), "Mitchell EB. 2004 Inferences ...": after initials and their full stop, then a full
 * stop, a comma or a capitalised word (0.12.0: 120 of 967 real references in the DOI-pair corpus
 * read no year and were not taken as references).
 */
const AUTHOR_YEAR = new RegExp(String.raw`(?:(?<!\p{L})\p{Lu}{1,3}\.|\bet al\.)\s+(?:${YEAR_SRC})[a-z]?(?:[.,]|\s+\p{Lu})`, 'u');
/**
 * A year written as its own field after a full stop or a month: "Cochrane Database Syst Rev.
 * 2012. https://..." (Vancouver), "p. 344, Sep. 2020, doi: ..." (IEEE) (0.12.0).
 */
const YEAR_FIELD = new RegExp(String.raw`(?:(?<=[.;]\s)|(?<=\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s))(?:${YEAR_SRC})[a-z]?(?=[.,;](?:\s|$))`, 'u');
/** Initials, then a surname of two words or with a particle, as physics journals write it:
 * "A. Van Proeyen,", "W.D. van Suijlekom,", "J Beltran Jimenez," (0.12.0: 3,287 of 24,247 real
 * references in Eur. Phys. J. C and JHEP deposits were not taken as references). */
const INITIALS_FIRST_LONG_SURNAME = /^(?:\p{Lu}\.(?:\s?-?\p{Lu}\.){0,4}\s*|(?![AI]\s)\p{Lu}\s+)(?:(?:van|von|de|der|den|del|della|di|da|du|la|le|ten|ter|dos|das)\s+|['’]t\s+){0,3}\p{Lu}[\p{L}'’-]{1,60}(?:\s\p{Lu}[\p{L}'’-]{1,60}){0,2}(?:,|\s+and\b|\s+et\.? al\b)/u;
/** A named collaboration as the author: "FCC collaboration, ...", "Particle Data Group collaboration, ...". */
const COLLABORATION = /^(?!The\b)(?:\p{Lu}[\p{L}\d-]{1,30}(?:,?\s+and\s|\s|,\s)){1,8}[Cc]ollaborations?\s*[,:(]/u;
/** The year closing a publisher's bracket: "(Wiley, New York, 1972)", not an in-text citation ("(Weinstein, 1980)"). */
const PUBLISHER_YEAR = new RegExp(String.raw`\(\p{Lu}(?:(?!&|\band\b|\bet al\b)[^()\d]){1,60}[,:](?:(?!&|\band\b|\bet al\b)[^()\d]){2,60},\s*(?:${YEAR_SRC})\)`, 'u');
/** A written DOI or arXiv id ("arXiv:1810.12067", "hep-th/9910030", "math/0603601"). */
const WORK_ID = /\b10\.\d{4,9}\/\S|\barXiv\s*:\s*\S*\d{4}|(?<![\p{L}/.])(?:hep-(?:th|ph|ex|lat)|gr-qc|astro-ph|cond-mat|quant-ph|nucl-(?:th|ex)|math(?:-ph)?)\/\d{7}\b/iu;
/** A word of an author section: a capitalised word or initials, a connector, a particle. */
const NAME_TOKEN = /^(?:[‘’'"“(]?\p{Lu}[\p{L}\p{M}'’.\-]*[,.;:)”"’]*|&|and|et|al\.?,?|of|for|the|on|in|by|van|von|de|der|den|del|della|di|da|du|la|le|ten|ter|dos|das)$/u;
/**
 * The reference opens with an author section of any written shape: a group ("Open Science
 * Collaboration. (2015). ...", "American College of Emergency Physicians. Clinical ..."), a
 * surname of two words or with a particle ("Strohkorb Sebo, S., ...", "Kordes-de Vaal, J. H.",
 * "Van't Veer, A. E."), initials without full stops joined by "and" ("Baccini L and Sattler T
 * (2021)"). Every word before the year (or, with no year next, before the first full stop) is a
 * name word, and what follows is what a reference writes there: after a year in brackets a
 * full stop, comma or colon, so "Smith and Jones (2019) showed that ..." stays prose (0.12.0).
 */
function opensWithAuthorSection(text: string): boolean {
  // A group's acronym in brackets may stand in it ("Collaborative Open-science REsearch (CORE).").
  const paren = /^([^()]{2,300}?(?:\([^()\d]{1,20}\)[^()]{0,100}?)?)\s*\((?:\d{4}[a-z]?(?:,\s*[^()]{1,30})?|n\.d\.|in press|forthcoming)\)(\s*[.,:]|\s+\p{Lu})/iu.exec(text);
  const bare = paren ? null : new RegExp(String.raw`^(.{2,300}?)\s+(?:${YEAR_SRC})[a-rt-z]?(?:[.,]|\s+\p{Lu})`, 'u').exec(text);
  const sentence = paren || bare ? null : /^(.{2,200}?\.)\s+\p{Lu}/u.exec(text);
  const lead = (paren ?? bare ?? sentence)?.[1];
  if (!lead) return false;
  const tokens = lead.trim().split(/\s+/u);
  if (!tokens.every((t) => NAME_TOKEN.test(t))) return false;
  // A year in brackets and then a capitalised word, with no punctuation between: the author
  // section must show it is one, by initials or a closing full stop ("Baccini L and Sattler T
  // (2021) Austerity ...", "Open Science Collaboration. (2015) Estimating ...").
  if (paren && !/[.,:]/u.test(paren[2]) && !(/\.$/u.test(lead.trim()) || tokens.some((t) => /^\p{Lu}{1,3}\.?,?$/u.test(t)))) return false;
  // One word: a group written so ("CIFOR. (2005).") or a name ending its sentence.
  return tokens.length >= 2 || /^\p{Lu}{3,}\.?$|\.$/u.test(tokens[0]);
}

/**
 * Validate if a reference looks like an actual reference entry
 * Filters out text that was incorrectly parsed as a reference
 */

export function isValidReference(reference: ReferenceInput): boolean {
  if (!reference.raw_text || reference.raw_text.trim().length < 20) {
    return false; // Too short to be a real reference
  }

  // A list number ("[12] A. Smith, ...", IEEE; "16. White H. ...", 0.12.0) is not part of the entry (0.8.0,
  // consult round 1: the bracket rule below rejected every raw IEEE entry).
  const text = reference.raw_text.trim().replace(/^(?:\[\d{1,4}\]|\d{1,3}\.)\s+(?=\S)/, '');

  // Skip if it looks like part of the main text (not a reference entry)
  const mainTextIndicators = [
    /^We\s+(extended|replicated|tested|found|hypothesized|analyzed)/i,
    /^In\s+(Study|Experiment|this|our)/i,
    /^For\s+(Study|Experiment|this)/i,
    /^The\s+(target|present|current|following)/i,
    /^This\s+(study|experiment|article|paper|research)/i,
    /^Our\s+(study|experiment|analysis|findings)/i,
    /^Note\./i,
    /^\[/i, // Starts with bracket (likely a confidence interval or note)
    // A figure or table label is a number, a letter or both ("Table A.", "Table S2", "Fig. 3";
    // 0.8.0, consult round 1: "Table A. Life expectancy ..., United States, 2019" passed).
    /^(?:Figure|Fig\.?|Table)\s+(?:[A-Z]?\d+|[A-Z])\b/i,
    /^See\s+/i,
    /^Cf\./i,
    /^e\.g\./i,
    /^i\.e\./i,
    // A sentence opening with a discourse word and a comma ("However, Patients improved after
    // Smith et al. (2019) ..."): no surname is written so (0.12.0, d-519e24).
    /^(?:However|Moreover|Furthermore|Therefore|Thus|Hence|Additionally|Similarly|Likewise|Indeed|Finally|Nevertheless|Nonetheless|Consequently|Accordingly|Notably|Importantly|Interestingly|Specifically|Overall|Conversely|Meanwhile|Instead|Alternatively|Unfortunately|Lastly|First|Firstly|Second|Secondly|Third|Thirdly|Again|Still|Yet|Here|Next|Then|Together|Taken together|In contrast|In addition|In particular|In sum|In summary|In short|For example|For instance|Of note|To date|To this end|As such|As expected|As a result|On the other hand),\s/u,
  ];

  for (const pattern of mainTextIndicators) {
    if (pattern.test(text)) {
      return false; // Looks like main text, not a reference
    }
  }

  // A valid reference should have at least one of:
  // - Authors (parsed_data or raw text pattern)
  // - Year
  // - Title
  // - Source/journal name
  const hasAuthors = (reference.parsed_data?.authors && reference.parsed_data.authors.length > 0) ||
    // Author pattern at start ("Surname, I."). Unicode-aware (\p{Lu}/\p{Ll}) so
    // Cyrillic / Greek / accented-Latin surnames are recognized, not only ASCII +
    // Latin-1 (D6). Cased-script surnames only — CJK references have no
    // "Surname, Initial" analogue and must carry parsed_data.authors.
    // A capital inside the surname (McDonald, O'Brien, DeWitt) and a lower-case particle before
    // it (van Dijk, de la Cruz; De Marchis capitalised, consult round 1) are surnames too (0.7.0, d-53987c: they were skipped). Each run is
    // bounded: unbounded, the two runs made the test quadratic on a long word with no comma
    // (v0.7.0 review: 32,000 letters took 2.8 s).
    // After the comma an initial ("Smith, J."), or a given name written out and then what a
    // reference writes next: punctuation, an initial, "and" / "&", a year or another capitalised
    // name ("Smith, John (2019)", "Smith, Mary Ann, and ..."), never a lower-case word ("However,
    // Patients improved ..."; 0.12.0, d-519e24).
    /^(?:(?:[vV]an|[vV]on|[dD]e|[dD]er|[dD]en|[dD]el|[dD]ella|[dD]i|[dD]a|[dD]u|[lL]a|[lL]e|[tT]en|[tT]er|[dD]os|[dD]as)\s+)*\p{Lu}[\p{L}'’-]{0,60}\p{Ll}[\p{L}'’-]{0,60},\s*\p{Lu}(?:[.\-\p{Lu},;:&()]|\s|$|[\p{Ll}'’-]{1,40}(?:[.,;:&()\]]|$|\s+(?:\p{Lu}|and\b|&|\(|\[|\d)))/u.test(text) ||
    // Vancouver "Surname I," / "Surname IJ." (0.8.0, d-511edd: "Smith J, Jones K. T. Lancet.
    // 2019;393:1" was rejected, as in 0.2.x).
    /^(?:(?:[vV]an|[vV]on|[dD]e|[dD]er|[dD]en|[dD]el|[dD]ella|[dD]i|[dD]a|[dD]u|[lL]a|[lL]e|[tT]en|[tT]er|[dD]os|[dD]as)\s+)*\p{Lu}[\p{L}'’-]{0,60}\p{Ll}[\p{L}'’-]{0,60}\s\p{Lu}{1,3}(?:[,.]|\s+et al\b)/u.test(text) ||
    // IEEE "A. Smith," / "A. B. Smith and" (0.8.0, consult round 1).
    /^\p{Lu}\.(?:\s?-?\p{Lu}\.)*\s+\p{Lu}[\p{L}'’-]{0,60}\p{Ll}[\p{L}'’-]{0,60}(?:,|\s+and\b|\s+et al\b)/u.test(text) ||
    INITIALS_FIRST_LONG_SURNAME.test(text) ||
    COLLABORATION.test(text) ||
    opensWithAuthorSection(text);

  // A year with a date after it ("(2019, March 3)"), "(in press)" and "(forthcoming)" are years
  // too (0.7.0, d-53987c).
  const hasYear = !!reference.parsed_data?.year ||
    /\((?:\d{4}[a-z]?(?:,\s*[^()]{1,30})?|n\.d\.|in press|forthcoming)\)/i.test(text) ||
    // The Vancouver year slot ("Lancet. 2019;393:1", "2019 Mar 3;12(1)") and a closing IEEE year
    // (", 2015.") are years too (0.8.0, d-511edd).
    VANCOUVER_YEAR.test(text) ||
    CLOSING_YEAR.test(text) ||
    AUTHOR_YEAR.test(text) ||
    YEAR_FIELD.test(text) ||
    PUBLISHER_YEAR.test(text) ||
    // After an author section, a written DOI or arXiv id places the work as a year does
    // ("J. Kim, Large AdS black holes from QFT, arXiv:1810.12067"). Prose naming one has no
    // author section (0.12.0).
    (hasAuthors && WORK_ID.test(text));

  const hasTitle = !!reference.parsed_data?.title;

  const hasSource = !!reference.parsed_data?.source ||
    !!reference.doi_crossref_data?.['container-title'];

  // Must have at least 2 of these to be considered a valid reference
  const validIndicators = [hasAuthors, hasYear, hasTitle, hasSource].filter(Boolean).length;

  if (validIndicators < 2) {
    return false; // Doesn't have enough reference-like structure
  }

  // Additional check: if it's very long and doesn't have typical reference structure, skip it
  if (text.length > 500 && !hasYear && !hasSource) {
    return false; // Too long and missing key reference elements
  }

  return true;
}

/** Whether a journal name read from citation text is a misreading (a phrase, a title, software). */
export function journalNameRejected(name: string): boolean {
  // Filter out common false positives. Measured 2026-12-20 (d-dc22fd) on 967 real references
  // (the DOI-pair corpus) scored against each work's Crossref journal title, and on 5,000 Crossref
  // journal titles: the rules dropped real names in Title Case ("The Lancet", "Proceedings of the
  // National Academy of Sciences", "Applied Psychological Measurement", "Studies in Romanticism");
  // a misreading they must still drop is a sentence-case phrase or a title ("review of the
  // literature", "Rational choice theory"). So a leading "The", the common-word share and a
  // "Studies" opening count only where the name does not read as a Title Case name, and an
  // indicator is a whole word. A capital is tested without /i: under /iu, \p{Lu} matches any letter.

  // Common false positive patterns
  const falsePositives = [
    /^(in|on|at|a|an)\s+/i,  // Starts with common words
    /^[Tt][Hh][Ee]\s+(?!\p{Lu})/u,  // "the value of", not "The Lancet"
    /^(study|figure|table|note|see|cf|e\.g|i\.e)/i,  // Common document elements
    /^[Ss][Tt][Uu][Dd][Ii][Ee][Ss]\b(?!\s+(?:in|on|of)\s+(?:the\s+)?\p{Lu})/u,  // "Studies show", not "Studies in (the) Romanticism"
    /^(r package|package version|computer software|(?:last )?(?:retrieved|accessed|downloaded|viewed|visited|consulted) (?:on|from|at|in)\b)/i,  // Software references
    /^(?:e-?issn|p-?issn|issn|published by|available (?:at|from|online)|doi:|https?:|www\.)/i,  // A label or identifier in the source slot (d-e80e93)
    /^(registered report|stage \d+|manuscript template)/i,  // Report types
    /^(guide to|commentary on|replication of|revisiting)/i,  // Commentary/guide titles
    /^(choice|spending|preference|effort|gain|windfall)/i,  // Common research terms
    /^(delay|deservingness|permanent income|general theory)/i,  // Book/theory titles
    /^(basic functions|language and environment)/i,  // Software descriptions
    /^(are people|more money|the value|the interpretation)/i,  // Question/statement starts
    /^(nature of|key driver|underlying mechanism)/i,  // Descriptive phrases
    /^(studies from|studies by|extended the studies)/i,  // References to studies
    /^(jamovi|r:|version \d+)/i,  // Software names/versions
    /^(pp\.|pages?|chapter|section)/i,  // Page/chapter references
    /^\[.*\]$/,  // Bracketed content (like confidence intervals)
    /^\d+\.\d+/,  // Starts with numbers (like version numbers)
    /^(no\.|number|vol\.|volume)/i,  // Volume/issue references
  ];

  // Check if it matches any false positive pattern
  const isFalsePositive = falsePositives.some(pattern => pattern.test(name));

  // Additional checks: if it's a very long phrase or contains too many common words, it's probably not a journal
  const words = name.split(/\s+/);
  const COMMON = ['the', 'of', 'and', 'in', 'on', 'at', 'a', 'an', 'to', 'for', 'with', 'from', 'by', 'is', 'was', 'are', 'were'];
  // Title Case: every other word opens with a capital (or is no word: "&", "-", a number).
  const titleCase = words.every((w) => COMMON.includes(w.toLowerCase()) || !/^\p{L}/u.test(w) || /^\p{Lu}/u.test(w));
  const hasTooManyCommonWords = !titleCase
    && words.filter((w) => COMMON.includes(w.toLowerCase())).length > words.length * 0.4; // More than 40% common words

  // If it's a question or very long, probably not a journal
  const isQuestion = name.includes('?');
  // 200, not 80 (d-9721b7, 2026-12-21): 334 of 5,000 Crossref journal titles run past 80 characters
  // ("Annals of Behavioral Medicine: A Publication of the Society of Behavioral Medicine", cited so
  // in a real reference); 2 run past 200, both trial descriptions deposited as titles. Every long
  // misreading met in 940 real references was a question, dropped above.
  const isTooLong = name.length > 200;

  // If it contains common non-journal indicators
  // In a Title Case name an indicator is a whole word ("Applied Psychological Measurement" and
  // "Gastrointestinal Endoscopy" hold none); in any other name a part of a word still counts
  // ("review and molecular testing").
  const INDICATORS = String.raw`preference|scale|choice|measure|test|study|figure|table|note|interval|confidence|interpretation|based on|replicating|extending`;
  const hasNonJournalIndicators = titleCase
    ? new RegExp(String.raw`\b(?:${INDICATORS})s?\b`, 'i').test(name)
    : new RegExp(`(?:${INDICATORS})`, 'i').test(name);
  // A name cut off after a common word and a number ("Proceedings of the 2", from "…of the 2nd
  // Conference"): none of the 5,000 Crossref titles ends so.
  const isCut = /\b(?:the|of|and|in|on|for|at|to)\s+\d+$/i.test(name);

  return isFalsePositive || hasTooManyCommonWords || isQuestion || isTooLong || hasNonJournalIndicators || isCut;
}

/**
 * Extract journal metadata from reference
 * Now includes OpenAlex API lookups for better extraction
 */

/** Words a shortened journal name drops ("J Chem Phys" for "The Journal of Chemical Physics"). */
const SHORT_NAME_DROPPED = new Set(['the', 'of', 'and', 'for', 'in', 'on', 'a', 'an', 'de', 'la', 'le', 'des', 'der', 'die', 'und', 'y', 'e', 'et']);

/**
 * Can `written`, a journal name read from a reference, be a short form of `full`? Each of its words
 * begins with the same letter as a word of `full`, in the same order, and keeps that word's letter
 * order ("Natl" for "National", "Bioinf" for "Bioinformatics"); words of `full` may be missing ("Phys
 * Lett" for "Physics Letters B"); or it is the initials of `full` ("JAMA"). Used only not to call a short form a
 * conflict: of 4,266 real references with their own record, 2,497 write the journal in another form
 * (measured 2026-12-22). It confirms nothing.
 */
function mayShorten(written: string, full: string): boolean {
  const words = (s: string) => journalNameKey(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w && !SHORT_NAME_DROPPED.has(w));
  const a = words(written.replace(/\(.*$/u, ''));
  const b = words(full);
  if (a.length === 0 || b.length === 0) return false;
  if (a.length === 1 && a[0] === b.map((w) => w[0]).join('').slice(0, a[0].length) && a[0].length >= 3) return true;
  const within = (s: string, t: string) => {
    if (s[0] !== t[0]) return false;
    let i = 0;
    for (const ch of t) if (ch === s[i]) i++;
    return i === s.length;
  };
  let at = 0;
  for (const w of b) if (at < a.length && within(a[at], w)) at++;
  return at === a.length;
}

export async function extractJournalMetadata(reference: ReferenceInput, useOpenAlex: boolean = true, creds?: MetadataCredentials): Promise<JournalMetadata> {
  const resolved: { notes?: ReferenceDoiNotes } = {};
  const metadata = await journalMetadataFor(reference, useOpenAlex, creds, resolved);
  return { ...metadata, ...(resolved.notes ?? journalDoiNotes(reference)) };
}

/** Whether a shortDOI stands before the first full DOI: which work is meant takes a request (`resolveReferenceDoi`). */
const shortDoiFirst = (reference: ReferenceInput): boolean => isShortFormDoi(referenceDoiCandidates(reference).find((c) => DOI_SHAPE.test(c.doi) || isShortFormDoi(c.doi))?.doi ?? '');

/** Which DOI was read, when no request was made about it: a shortDOI or a page ending is then left out. */
function journalDoiNotes(reference: ReferenceInput): ReferenceDoiNotes {
  const doi = referenceDoi(reference);
  const field = referenceDoiCandidates(reference).find((c) => c.doi === doi)?.field;
  const read = parseDoi(doi);
  if (!field || read.shape !== 'full' || shortDoiFirst(reference) || read.fragment || PAGE_ENDING.test(doi)) return doiSkippedNote(reference);
  return doiNotes(reference, field, doi);
}

async function journalMetadataFor(reference: ReferenceInput, useOpenAlex: boolean, creds: MetadataCredentials | undefined, resolved: { notes?: ReferenceDoiNotes }): Promise<JournalMetadata> {
  const metadata: JournalMetadata = {};
  // Every valid ISSN Crossref listed, in order, and the Crossref journal name and publisher:
  // the DOI-bound evidence of the attached record (0.7.0).
  const crossrefIssns: string[] = [];
  let crossrefJournal: string | undefined;
  let crossrefPublisher: string | undefined;
  // Every labelled ISSN read from the text, in order.
  const textIssns: string[] = [];
  const rejectText = (x: string) => {
    const list = (metadata.issnTextRejected ??= []);
    if (!list.includes(x)) list.push(x);
  };
  const unreject = (x: string) => {
    if (metadata.issnTextRejected) metadata.issnTextRejected = metadata.issnTextRejected.filter((y) => y !== x);
    if (metadata.issnTextRejected?.length === 0) delete metadata.issnTextRejected;
  };
  let textPublisher: string | undefined;
  // Every venue source passed over, and every reading cap reached, by name (review R2, d-ea4bb5).
  const passOver = (what: string) => {
    const list = (metadata.venuePassedOver ??= []);
    if (!list.includes(what)) list.push(what);
  };

  // Priority 1: Extract from DOI Crossref data (most reliable). An attached record of another
  // work is no evidence about this one (0.6.0 review: its journal, ISSN and publisher were
  // taken). Compared only with a full DOI: a shortDOI's record carries the expanded DOI.
  const attachedDoi = typeof reference.doi_crossref_data?.DOI === 'string' ? reference.doi_crossref_data.DOI : '';
  let ownDoi = referenceDoi(reference);
  // A shortDOI before a full DOI in another field: every check asks about the work it names (0.12.0).
  if (attachedDoi && shortDoiFirst(reference)) {
    const r = await resolveReferenceDoi(reference, creds);
    if (r.doi) { ownDoi = r.doi; resolved.notes = r.notes; }
  }
  // The DOI as written, or the DOI without its fragment or page ending (the one the lookup
  // uses when doi.org does not know the written one; 0.6.0 review round 2).
  const own = parseDoi(ownDoi);
  // A record of the shorter DOI counts only when the lookup uses that DOI: doi.org says the DOI as
  // written is not registered and the shorter one is (0.6.0 review round 3: when the written DOI
  // is registered, the shorter DOI's record is another work's).
  const shorterKeys = new Set([own.base, own.base.replace(PAGE_ENDING, ''), ownDoi.replace(PAGE_ENDING, '')].map(doiIdentityKey));
  shorterKeys.delete(doiIdentityKey(ownDoi));
  const attachedKey = attachedDoi ? doiIdentityKey(attachedDoi) : '';
  // A malformed DOI is compared too (0.6.0 review round 4: a DOI holding a lone surrogate is no
  // longer DOI-shaped, and an unrelated record was then trusted); only a shortDOI is not.
  let attachedIsOther = !!attachedDoi && (own.shape === 'full' || own.shape === 'malformed') && attachedKey !== doiIdentityKey(ownDoi);
  // A DOI written as a doi.org link that leads elsewhere was rejected, not absent: nothing then
  // binds an attached record to this work (0.6.0 review round 5: the record was trusted).
  const writtenRejected = referenceDoiRejected(reference);
  if (writtenRejected && reference.doi_crossref_data) attachedIsOther = true;
  let attachedUnresolved = '';
  if (attachedIsOther && shorterKeys.has(attachedKey)) {
    const looked = await doiForLookup(ownDoi, creds);
    attachedIsOther = !!looked.unexpanded || doiIdentityKey(looked.doi) !== attachedKey;
    // Not known to be this work's record: said, so a missing journal reads as unknown (round 4).
    if (looked.unexpanded) attachedUnresolved = `attached Crossref record (${attachedDoi.slice(0, 80)}): ${looked.unexpanded.detail}`;
  }
  if (attachedIsOther) log.warn(`Attached Crossref record is for ${attachedDoi.slice(0, 80)}, not ${ownDoi}; ignored`);
  if (reference.doi_crossref_data && !attachedIsOther) {
    const crossrefData = reference.doi_crossref_data;

    // Extract journal title from container-title (can be string or array). Kept apart from the
    // name read from the text: the two are compared below, never merged unchecked (0.7.0).
    const containerTitle = crossrefData['container-title'];
    const firstTitle = Array.isArray(containerTitle) ? containerTitle[0] : containerTitle;
    if (typeof firstTitle === 'string' && firstTitle.trim()) crossrefJournal = firstTitle;

    // Crossref serves the abbreviation as `short-container-title`, an array (the old
    // `container-title-short` is not a Crossref field, so this never fired).
    const shortTitle = crossrefData['short-container-title'];
    if (!crossrefJournal && Array.isArray(shortTitle) && typeof shortTitle[0] === 'string' && shortTitle[0].trim()) {
      crossrefJournal = shortTitle[0];
    }
    // Trimmed of edge punctuation only: the false-positive filters below are for names guessed
    // from the text, not for a deposited title.
    crossrefJournal = crossrefJournal?.replace(/^[.,;:\s]+|[.,;:\s]+$/g, '') || undefined;

    // Every ISSN that passes the check digit; one that fails is listed in issnRejected, not
    // silently dropped.
    const crossrefIssnList: unknown[] = Array.isArray(crossrefData.ISSN)
      ? crossrefData.ISSN
      : typeof crossrefData.ISSN === 'string' ? [crossrefData.ISSN] : [];
    for (const raw of crossrefIssnList) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const issn = normalizeIssn(raw);
      if (issn) { if (!crossrefIssns.includes(issn)) crossrefIssns.push(issn); }
      else (metadata.issnRejected ??= []).push(raw);
    }

    // Extract publisher
    if (typeof crossrefData.publisher === 'string' && crossrefData.publisher.trim()) {
      crossrefPublisher = crossrefData.publisher;
    }
  }

  // Priority 2: Extract from parsed_data (the text's name for the venue; Crossref's is apart).
  if (reference.parsed_data?.source) {
    metadata.journal = reference.parsed_data.source;
  }

  // Priority 3: ISSNs labelled as such in the reference text, always read (a text ISSN never
  // overrides a DOI-bound one; below it only chooses among the venue's own ISSNs and is listed
  // when not one of them). Labels: "ISSN", "ISSNs", "eISSN", "pISSN", "ISSN-L", "ISSN (Online):",
  // "ISSN ( print )", "ISSN print", "ISSN: print", "ISSN No.", "ISSN number:", "ISSN =", "ISSN -",
  // "ISSN (1932-6203)", "ISSN19326203"; the label is a word of its own ("préISSN", "foo_ISSN" are
  // none); a parenthetical after it is only an edition word, so "ISSN (see pages) 1004-1028" is no
  // label; a number running on ("1004-1028-5", any dash) is no ISSN. A list after the label is
  // read only where each item is marked as an ISSN (an edition word, or a plural label), so a page
  // range after an ISSN is not ("ISSN 1932-6204, 1004-1028 pp."). An unlabelled number of the
  // same shape cannot be told from a page range or an article number: about 1 in 11 page ranges
  // ("1004-1028") passes the check digit, and two rules that judged by the numbers or by the words
  // before them each failed (0.7.0, d-5dfb65; consult 2026-12-10, v0.7.0 rounds 1-5); it is listed
  // in issnTextRejected. The label is found first and the rest read with bounded patterns at that
  // point, so no input makes this slow (round 5: a run of spaces made one pattern quadratic).
  {
    const DASH = '[\\-\\u2010-\\u2015\\u2212]';
    const VALUE = `(\\d{4}${DASH}?\\d{3}[\\dxX])(?![\\p{L}\\p{N}]|${DASH}\\p{N})`;
    const EDITION = '(?:print|online|electronic|e|p|web|linking)';
    const PAREN = `\\([ \\t]{0,3}(${EDITION})[ \\t]{0,3}\\)`;
    const labelAt = /(?<![\p{L}\p{N}_])(?:[ep]-?)?ISSN(s|-L)?(?!\p{L})/giu;
    const headRe = new RegExp(
      `(?:[ \\t]{0,3}${PAREN})?(?:[ \\t]{1,3}(?:print|online|electronic))?(?:[ \\t]{1,3}(?:no\\.?|number|nr\\.?))?[\\s:=]{0,8}(?:${DASH}[ \\t]{0,3})?(?:(?:print|online|electronic)[\\s:=]{0,8})?\\(?${VALUE}`,
      'iuy',
    );
    const nextRe = new RegExp(
      `\\)?(?:[ \\t]?${PAREN})?[ \\t]?(?:[,;/]|(?<!\\p{L})and(?!\\p{L}))[ \\t]{0,3}(?:(print|online|electronic|[ep]-?ISSN)[\\s:=]{0,3})?${VALUE}(?:[ \\t]?${PAREN})?`,
      'iuy',
    );
    const labelled = new Set<string>();
    const takeLabelled = (value: string) => {
      labelled.add(value);
      const issn = normalizeIssn(value);
      if (!issn) { rejectText(value); return; }
      if (!textIssns.includes(issn)) textIssns.push(issn);
    };
    const raw = reference.raw_text;
    let labels = 0;
    for (const l of raw.matchAll(labelAt)) {
      if (++labels > 20) { passOver('text: over 20 ISSN labels'); break; }
      headRe.lastIndex = (l.index ?? 0) + l[0].length;
      const head = headRe.exec(raw);
      if (!head) continue;
      takeLabelled(head[2]);
      // A list follows only a valid first ISSN (round 6: an invalid one opened a list that read a
      // page range).
      if (!normalizeIssn(head[2])) continue;
      const plural = (l[1] ?? '').toLowerCase() === 's';
      nextRe.lastIndex = headRe.lastIndex;
      let items = 0;
      for (let n = nextRe.exec(raw); n; n = nextRe.exec(raw)) {
        // n[2]: an edition word before the item; n[4]: an edition parenthetical after it.
        if (!plural && !n[2] && !n[4]) break;
        if (++items > 10) { passOver('text: over 10 ISSNs in a list'); break; }
        takeLabelled(n[3]);
      }
    }
    const unlabelledRe = new RegExp(`(?<![\\p{L}\\p{N}]|\\p{N}${DASH})(\\d{4}${DASH}\\d{3}[\\dxX])(?![\\p{L}\\p{N}]|${DASH}\\p{N})`, 'gu');
    for (const m of raw.matchAll(unlabelledRe)) {
      if (labelled.has(m[1]) || !normalizeIssn(m[1])) continue;
      rejectText(m[1]);
    }
  }

  // Priority 4: the name read from the citation text.
  // A name found here is a guess (text evidence); a DOI-bound record outranks it below (0.7.0, d-afd63b).
  // First the name right before the volume and page, where every style writes it (0.12.0, d-86f4ca).
  const located = metadata.journal ? undefined : journalFromLocator(reference.raw_text);
  if (located) metadata.journal = located;
  // A chapter or proceedings paper names no journal, so nothing is guessed for it.
  if (!metadata.journal && !namesBookOrProceedings(reference.raw_text)) {
    const rawText = reference.raw_text;

    // APA-style - Extract journal name after title
    // Format: "Author (Year). Title. Journal Name, Volume(Issue), Pages"
    // Or: "Author (Year). Title. Journal Name, Volume, Pages"
    {
      // The 0.2.x year anchor, kept as it was (2026-11-19); the year sets are read by referenceYears in src/util/years.ts.
      // An APA full date counts as the year too ("(2020, May 12)", "(2017, July 12-15)"; d-e80e93:
      // the UW-Whitewater APA guide's Wired example read the author named in the title instead).
      const yearMatch = rawText.match(/\((\d{4}[a-z]?)(?:,\s*\p{L}[\p{L}/.]{2,20}(?:\s+\d{1,2}(?:[-\u2013]\d{1,2})?)?)?\)/u);

      if (yearMatch && yearMatch.index !== undefined) {
        // Find the title (usually ends with a period after the year)
        const afterYear = rawText.slice(yearMatch.index + yearMatch[0].length);

        // Look for volume pattern: "Journal Name, Volume(Issue)" or "Journal Name, Volume"
        const volumePattern = /,\s*(\d+)(?:\((\d+)\))?/;
        const volumeMatch = afterYear.match(volumePattern);

        if (volumeMatch && volumeMatch.index !== undefined) {
          // Extract text between year and volume (this should contain title + journal)
          const beforeVolume = afterYear.slice(0, volumeMatch.index).trim();

          // Split by periods to separate title from journal
          // Title is usually the first sentence, journal is often the second
          const parts = beforeVolume.split(/\.\s+/);

          if (parts.length >= 2) {
            // Journal is likely the last part before the volume
            const journalCandidate = parts[parts.length - 1]
              .replace(/^[.,;:\s]+/, '')
              .replace(/[.,;:\s]+$/, '')
              .trim();

            // Validate: should be capitalized, reasonable length, not just numbers
            if (journalCandidate.length >= 3 &&
              journalCandidate.length < 100 &&
              !journalCandidate.match(/^\d+$/) &&
              journalCandidate[0] === journalCandidate[0].toUpperCase()) {
              metadata.journal = journalCandidate;
            }
          } else if (parts.length === 1 && beforeVolume.length > 10) {
            // If no period found, try to extract from the end before volume
            // Look for capitalized words at the end
            const words = beforeVolume.split(/\s+/);
            const lastWords = words.slice(-3); // Last 3 words might be journal
            const candidate = lastWords.join(' ').replace(/[.,;:\s]+$/, '').trim();

            if (candidate.length >= 3 && candidate[0] === candidate[0].toUpperCase()) {
              metadata.journal = candidate;
            }
          }
        } else {
          // No volume pattern found - try to extract journal from text after title
          // Look for capitalized words that might be a journal name
          // The text after the year opens with the full stop that ends the date: the title is the
          // first sentence after it and the source the second (d-e80e93: the title was read).
          const sentences = afterYear.replace(/^[\s.]+/, '').split(/\.\s+/);
          if (sentences.length >= 2) {
            // Second sentence might be journal name
            const journalCandidate = sentences[1]
              .replace(/^[.,;:\s]+/, '')
              .split(/[.,;]/)[0]
              .trim();

            if (journalCandidate.length >= 3 &&
              journalCandidate.length < 100 &&
              journalCandidate[0] === journalCandidate[0].toUpperCase() &&
              !journalCandidate.match(/^\d+$/)) {
              metadata.journal = journalCandidate;
            }
          }
        }
      }
    }
  }

  // A guess that ran on into its volume and page ("... community health 15:21501319241288029").
  if (metadata.journal && !located && !reference.parsed_data?.source) metadata.journal = metadata.journal.replace(/\s+\d{1,4}(?:\([^()]*\))?\s*[:,]\s*\d[\w–-]*$/u, '');
  // Clean up and validate extracted journal name
  if (metadata.journal) {
    metadata.journal = metadata.journal
      .replace(/^[.,;:\s]+/, '')
      .replace(/[.,;:\s]+$/, '')
      .trim();

    // Remove if it's too short or looks invalid
    if (metadata.journal.length < 2 || metadata.journal.match(/^\d+$/)) {
      metadata.journal = undefined;
    } else {
      // The filters are for a guess from anywhere in the text; the place of a located name is its
      // evidence ("Patient Preference and Adherence, 18, 435", d-56fec6).
      if (!located && !reference.parsed_data?.source && PUBLISHER.test(metadata.journal)) metadata.journal = undefined;
      else if (!located && journalNameRejected(metadata.journal)) metadata.journal = undefined;
    }
  }

  // If we still don't have publisher, try to extract from raw text
  // Look for common publisher patterns
  if (reference.raw_text) {
    // Pattern: "Publisher Name" or "Published by Publisher Name"
    const publisherPatterns = [
      /published\s+by\s+([A-Z][^.,;]{3,50}?)(?:[.,;]|\s+$)/i,
      // Only a label ("Publisher: X"): "Publisher Correction: <title>" is a notice title (round 12).
      /\bpublisher\s*:\s*([A-Z][^.,;]{3,50}?)(?:[.,;]|\s+$)/i,
      /©\s*(\d{4})\s+([A-Z][^.,;]{3,50}?)(?:[.,;]|\s+$)/i, // Copyright pattern
    ];

    for (const pattern of publisherPatterns) {
      const match = reference.raw_text.match(pattern);
      if (match) {
        // The publisher is the last group: the copyright pattern's first group is its year
        // (0.7.0, d-afd63b: "(c) 2019 Elsevier" gave the publisher "2019").
        const publisher = match[match.length - 1];
        if (publisher && publisher.length > 2 && publisher.length < 100) {
          textPublisher = publisher.trim();
          break;
        }
      }
    }
  }

  // The journal is one venue: its name, ISSN and publisher come from ONE source, the strongest
  // that identifies it (a name or an ISSN): the attached Crossref record of this DOI, then the
  // DOI's OpenAlex record, then the reference text (a parsed or guessed name, labelled ISSNs, a
  // publisher phrase). Another source adds a missing field only when it CONFIRMS that source (an
  // ISSN in common, or the same name) and contradicts neither it nor what was added (a different
  // name, or ISSNs with none in common); confirmation is checked against the first source alone,
  // so a chain of partial matches cannot bring in a third journal. So every field returned
  // describes one journal, or is absent (consult 2026-12-10, v0.7.0 rounds 1-5). Before 0.7.0 each
  // field was filled on its own, and DOAJ and Beall's list could screen different journals.
  type Venue = { journal?: string; issns: string[]; publisher?: string };
  const crossrefVenue: Venue = { journal: crossrefJournal, issns: crossrefIssns, publisher: crossrefPublisher };
  const textVenue: Venue = { journal: metadata.journal, issns: textIssns, publisher: textPublisher };
  // Names compare whole: case, accents and punctuation aside, every word counts ("Law and
  // Medicine" is not "Law Medicine", "Alpha Reviews" is not "Alpha Review").
  const nameKey = journalNameKey;
  const identifies = (v: Venue | undefined): boolean => !!v && (!!v.journal || v.issns.length > 0);
  const confirms = (a: Venue, b: Venue) => a.issns.some((x) => b.issns.includes(x))
    || (!!a.journal && !!b.journal && nameKey(a.journal) === nameKey(b.journal));
  // An ISSN in common outweighs a different name: Crossref may give "Proc Natl Acad Sci U S A"
  // where OpenAlex gives "Proceedings of the National Academy of Sciences" (round 6).
  const shareIssn = (a: Venue, b: Venue) => a.issns.some((x) => b.issns.includes(x));
  const contradicts = (a: Venue, b: Venue) => (a.issns.length > 0 && b.issns.length > 0 && !shareIssn(a, b))
    || (!shareIssn(a, b) && !!a.journal && !!b.journal && nameKey(a.journal) !== nameKey(b.journal));
  const readIssnList = (r: { issns?: string[]; issn?: string; eissn?: string }) =>
    (r.issns ?? [r.issn, r.eissn]).map((x) => (x ? normalizeIssn(x) : null)).filter((x): x is string => x !== null);

  // Priority 5: the DOI's OpenAlex record, unless Crossref gave the whole venue. A lookup that
  // could not be answered is recorded, so a missing field reads as "unknown", not "none".
  const unavailableLookup = (what: string) => {
    (metadata.lookupsUnavailable ??= []).push(what);
  };
  if (attachedUnresolved) unavailableLookup(attachedUnresolved);
  let recordVenue: Venue | undefined;
  const crossrefWhole = !!crossrefVenue.journal && crossrefVenue.issns.length > 0 && !!crossrefVenue.publisher;
  if (useOpenAlex && referenceDoi(reference) && !crossrefWhole) {
    // The DOI every other check asks about, and named in the answer (0.12.0).
    const read = await resolveReferenceDoi(reference, creds);
    resolved.notes = read.notes;
    const doi = read.doi ?? referenceDoi(reference);
    try {
      const r = await resolveOpenAlexByDOI(doi, creds);
      if (r.unavailable) unavailableLookup(`doi: ${r.reason ?? 'unavailable'}`);
      if (r.found) recordVenue = { journal: r.journalTitle || undefined, issns: readIssnList(r), publisher: r.publisher || undefined };
      // Rate limiting: wait 200ms between OpenAlex API calls (polite pool)
      await new Promise(resolve => setTimeout(resolve, 200));
    } catch (error: any) {
      log.warn(`OpenAlex DOI lookup failed for ${doi}:`, error.message);
      unavailableLookup(`doi: ${error?.message ?? 'error'}`);
    }
  }

  const sources = [crossrefVenue, recordVenue, textVenue].filter((v): v is Venue => !!v);
  const authority = sources.find(identifies);
  let out: Venue = { issns: [] };
  if (authority) {
    const base: Venue = { ...authority, issns: [...authority.issns] };
    out = { ...authority, issns: [...authority.issns] };
    const sourceId = (v: Venue): VenueSource => (v === crossrefVenue ? 'crossref' : v === recordVenue ? 'openalex' : 'text');
    metadata.venueSource = sourceId(authority);
    const sourceName = (v: Venue) => (v === crossrefVenue ? 'crossref' : v === recordVenue ? 'openalex doi record' : 'text');
    for (const v of sources) {
      if (v === authority || !identifies(v)) continue;
      if (contradicts(v, out)) {
        // Both list ISSNs and none is shared (a print and an online edition the record does not
        // list both of, as JAMA's deposit), or, sharing none, the names differ (consult round 9).
        const issnClash = v.issns.length > 0 && out.issns.length > 0 && !shareIssn(v, out);
        const shortForm = v === textVenue && !issnClash && (mayShorten(v.journal ?? '', out.journal ?? '') || mayShorten(out.journal ?? '', v.journal ?? ''));
        if (!shortForm) (metadata.venueConflicts ??= []).push({
          source: sourceId(v),
          reason: issnClash ? 'no_issn_in_common' : 'another_name',
          ...(v.journal ? { journal: decodeEntities(v.journal) } : {}),
          issns: [...v.issns],
        });
        passOver(`${sourceName(v)}: ${issnClash ? 'no ISSN in common' : 'another name'}`);
        continue;
      }
      if (!confirms(v, base)) { passOver(`${sourceName(v)}: does not confirm the journal`); continue; }
      out.journal ??= v.journal;
      out.publisher ??= v.publisher;
      // A DOI-bound source that confirms adds its ISSNs (a deposit may list only the print
      // edition). The text adds ISSNs only to a venue that has none, so a stray ISSN in the text
      // is passed over, not adopted (rounds 5-6).
      if (v !== textVenue || out.issns.length === 0) for (const x of v.issns) if (!out.issns.includes(x)) out.issns.push(x);
    }
    // A publisher from a DOI-bound record that names no journal belongs to the DOI's venue too
    // (round 6: Crossref gave only the publisher, OpenAlex the journal).
    if (authority !== textVenue) for (const v of [crossrefVenue, recordVenue]) if (v && !identifies(v)) out.publisher ??= v.publisher;
  } else {
    // Nothing names a venue: a publisher alone is still a lead for Beall's list.
    out.publisher = crossrefVenue.publisher ?? recordVenue?.publisher ?? textVenue.publisher;
  }

  // Priority 6: OpenAlex by journal name fills only a missing publisher, for an ISSN the venue
  // already holds: the hit must list one of those ISSNs. It never supplies an ISSN or a name:
  // journals share and vary names (a look-alike "The Annals of Internal Medicine" of another
  // publisher, one journal split across two records, "PNAS, USA"), so a name alone cannot say
  // which journal was meant (owner decision 2026-12-11, consult v0.7.0 rounds 9-11).
  if (useOpenAlex && out.journal && out.issns.length > 0 && !out.publisher && !identifies(recordVenue)) {
    try {
      const r = await searchOpenAlexByJournalName(out.journal, creds, out.issns);
      if (r.unavailable) unavailableLookup(`journal: ${r.reason ?? 'unavailable'}`);
      else if (!r.found) passOver('openalex name search: none of the top 5 results lists these ISSNs');
      else out.publisher = r.publisher || undefined;
      // Rate limiting: wait 200ms between OpenAlex API calls (polite pool)
      await new Promise(resolve => setTimeout(resolve, 200));
    } catch (error: any) {
      log.warn(`OpenAlex journal search failed for "${out.journal}":`, error.message);
      unavailableLookup(`journal: ${error?.message ?? 'error'}`);
    }
  }

  // The ISSN: the first the text gives that the venue lists (print or online), else the venue's first.
  const issn = textIssns.find((x) => out.issns.includes(x)) ?? out.issns[0];
  metadata.journal = out.journal;
  metadata.issn = issn;
  metadata.publisher = out.publisher;
  if (metadata.journal === undefined) delete metadata.journal;
  if (metadata.issn === undefined) delete metadata.issn;
  if (metadata.publisher === undefined) delete metadata.publisher;
  // A text ISSN that is not one of the venue's ISSNs is listed as passed over; one the venue lists
  // is not, wherever it stood (an old Elsevier DOI, 10.1016/0140-6736(91)..., holds its ISSN).
  for (const x of textIssns) if (!out.issns.includes(x)) rejectText(x);
  for (const x of metadata.issnTextRejected ?? []) {
    const n = normalizeIssn(x);
    if (n && out.issns.includes(n)) unreject(x);
  }

  // The names as a reader prints them: Crossref serves some escaped ("Dentistry: Oral Health &amp;
  // Cosmesis", 10.24966/dohc-6783/100009; 0.12.0).
  if (metadata.journal) metadata.journal = decodeEntities(metadata.journal);
  if (metadata.publisher) metadata.publisher = decodeEntities(metadata.publisher);
  return metadata;
}
