import type { ReferenceInput } from '../types.js';
import type { JournalMetadata } from './types.js';
import type { MetadataCredentials } from '../http/credentials.js';
import { log } from '../util/log.js';
import { searchOpenAlexByJournalName, resolveOpenAlexByDOI, journalKey } from './openAlex.js';
import { doiIdentityKey, normalizeIssn, PAGE_ENDING, parseDoi } from '../util/normalize.js';
import { referenceDoi, referenceDoiRejected } from '../doi/doiShape.js';
import { doiForLookup } from '../doi/shortDoi.js';

/**
 * Validate if a reference looks like an actual reference entry
 * Filters out text that was incorrectly parsed as a reference
 */

export function isValidReference(reference: ReferenceInput): boolean {
  if (!reference.raw_text || reference.raw_text.trim().length < 20) {
    return false; // Too short to be a real reference
  }

  const text = reference.raw_text.trim();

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
    /^Figure\s+\d+/i,
    /^Table\s+\d+/i,
    /^See\s+/i,
    /^Cf\./i,
    /^e\.g\./i,
    /^i\.e\./i,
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
    // it (van Dijk, de la Cruz) are surnames too (0.7.0, d-53987c: they were skipped).
    /^(?:(?:van|von|de|der|den|del|della|di|da|du|la|le|ten|ter|dos|das)\s+)*\p{Lu}[\p{L}'’-]*\p{Ll}[\p{L}'’-]*,\s*\p{Lu}/u.test(text);

  // A year with a date after it ("(2019, March 3)"), "(in press)" and "(forthcoming)" are years
  // too (0.7.0, d-53987c).
  const hasYear = !!reference.parsed_data?.year ||
    /\((?:\d{4}[a-z]?(?:,\s*[^()]{1,30})?|n\.d\.|in press|forthcoming)\)/i.test(text);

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

/**
 * Extract journal metadata from reference
 * Now includes OpenAlex API lookups for better extraction
 */
export async function extractJournalMetadata(reference: ReferenceInput, useOpenAlex: boolean = true, creds?: MetadataCredentials): Promise<JournalMetadata> {
  const metadata: JournalMetadata = {};
  let crossrefGaveIssn = false;
  // Every valid ISSN Crossref listed, in order, and the Crossref journal name and publisher:
  // the DOI-bound evidence of the attached record (0.7.0).
  const crossrefIssns: string[] = [];
  let crossrefJournalSet = false;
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

  // Priority 1: Extract from DOI Crossref data (most reliable). An attached record of another
  // work is no evidence about this one (0.6.0 review: its journal, ISSN and publisher were
  // taken). Compared only with a full DOI: a shortDOI's record carries the expanded DOI.
  const attachedDoi = typeof reference.doi_crossref_data?.DOI === 'string' ? reference.doi_crossref_data.DOI : '';
  const ownDoi = referenceDoi(reference);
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

    // Extract journal title from container-title (can be string or array)
    if (crossrefData['container-title']) {
      const containerTitle = crossrefData['container-title'];
      if (Array.isArray(containerTitle) && containerTitle.length > 0) {
        metadata.journal = containerTitle[0];
      } else if (typeof containerTitle === 'string') {
        metadata.journal = containerTitle;
      }
    }

    // Crossref serves the abbreviation as `short-container-title`, an array (the old
    // `container-title-short` is not a Crossref field, so this never fired).
    const shortTitle = crossrefData['short-container-title'];
    if (!metadata.journal && Array.isArray(shortTitle) && typeof shortTitle[0] === 'string' && shortTitle[0]) {
      metadata.journal = shortTitle[0];
    }

    // The first ISSN that passes the check digit; one that fails is listed in
    // issnRejected, not silently dropped.
    const crossrefIssnList: unknown[] = Array.isArray(crossrefData.ISSN)
      ? crossrefData.ISSN
      : typeof crossrefData.ISSN === 'string' ? [crossrefData.ISSN] : [];
    for (const raw of crossrefIssnList) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      crossrefGaveIssn = true;
      const issn = normalizeIssn(raw);
      if (issn) { if (!crossrefIssns.includes(issn)) crossrefIssns.push(issn); }
      else (metadata.issnRejected ??= []).push(raw);
    }
    crossrefJournalSet = metadata.journal !== undefined;

    // Extract publisher
    if (typeof crossrefData.publisher === 'string' && crossrefData.publisher.trim()) {
      crossrefPublisher = crossrefData.publisher;
    }
  }

  // Priority 2: Extract from parsed_data
  if (!metadata.journal && reference.parsed_data?.source) {
    metadata.journal = reference.parsed_data.source;
  }

  // Priority 3: Extract ISSN from raw text (format: XXXX-XXXX or XXXX-XXXX-X)
  // Only when Crossref listed no ISSN: a page range such as 1015-1028 can pass the check
  // digit (about 1 in 12 do), so the text never overrides what Crossref deposited.
  if (!crossrefGaveIssn) {
    // Only an ISSN labelled as one is read: "ISSN 1932-6203", "eISSN: ...", "ISSN-L ...",
    // "ISSN (Online): ...", "ISSN print ...", "ISSN No. ...", "ISSN (1932-6203)"; a labelled one
    // may omit the hyphen ("ISSN 19326203"). A parenthetical after the label is only an edition
    // word (print, online, electronic, e, p, web, linking): "ISSN (see pages) 1004-1028" is not a
    // label. A number running on ("1004-1028-5") is not an ISSN. Unlabelled, the hyphen (any
    // dash) is required, or "2019 2020" would read as one. An unlabelled number of the same shape cannot be told from a
    // page range or an article number: about 1 in 11 page ranges ("1004-1028") passes the check
    // digit, and two rules that judged by the numbers or by the words before them each rejected
    // real ISSNs and accepted page ranges (0.7.0, d-5dfb65; consult 2026-12-10, v0.7.0 rounds
    // 1-2). Every candidate passed over is listed in issnTextRejected, once; the ISSN then comes
    // from Crossref or OpenAlex. A second labelled ISSN (print and online) is kept in textIssns:
    // the DOI's record below decides which one is this journal's, so the order in the text does
    // not (consult 2026-12-10, v0.7.0 round 3).
    const labelled = new Set<string>();
    // The label: a Unicode word boundary before it ("préISSN" is no label), `ISSN`, `ISSNs` or
    // `ISSN-L`, an edition parenthetical, an edition word or "No.", then the value; a list after
    // it ("ISSN 1932-6203 (print), 1932-6211 (online)", "ISSN: print ...; online ...") is read
    // item by item (consult 2026-12-10, v0.7.0 round 4).
    const EDITION = '(?:print|online|electronic|e|p|web|linking)';
    const VALUE = '(\\d{4}[\\-\\u2010-\\u2015\\u2212]?\\d{3}[\\dxX])(?![\\p{L}\\p{N}]|[\\-\\u2010-\\u2015\\u2212]\\p{N})';
    const labelRe = new RegExp(
      `(?<![\\p{L}\\p{N}])(?:[ep]-?)?ISSN(?:s|-L)?(?![\\p{L}\\p{N}])(?:\\s*\\(\\s*${EDITION}\\s*\\))?(?:\\s+(?:print|online|electronic))?(?:\\s+(?:no\\.?|number|nr\\.?))?[\\s:=\\-\\u2010-\\u2015\\u2212]*(?:(?:print|online|electronic)\\s*[:=]?\\s*)?\\(?${VALUE}`,
      'giu',
    );
    const nextRe = new RegExp(
      `\\)?(?:\\s*\\(\\s*${EDITION}\\s*\\))?\\s*(?:[,;/]|and)\\s*(?:(?:print|online|electronic|[ep]-?ISSN)\\s*[:=]?\\s*)?${VALUE}`,
      'iuy',
    );
    const takeLabelled = (value: string) => {
      labelled.add(value);
      const issn = normalizeIssn(value);
      if (!issn) { rejectText(value); return; }
      if (!textIssns.includes(issn)) textIssns.push(issn);
    };
    for (const m of reference.raw_text.matchAll(labelRe)) {
      takeLabelled(m[1]);
      nextRe.lastIndex = (m.index ?? 0) + m[0].length;
      for (let n = nextRe.exec(reference.raw_text); n; n = nextRe.exec(reference.raw_text)) takeLabelled(n[1]);
    }
    for (const m of reference.raw_text.matchAll(/\b(\d{4}[\-\u2010-\u2015\u2212]\d{3}[\dxX])\b/gu)) {
      if (labelled.has(m[1]) || !normalizeIssn(m[1])) continue;
      rejectText(m[1]);
    }
  }

  // Priority 4: Fallback - try to extract journal name from raw text
  // This is more flexible than the previous regex
  // A name found here is a guess (text evidence); a DOI-bound record outranks it below (0.7.0, d-afd63b).
  if (!metadata.journal) {
    const rawText = reference.raw_text;

    // Pattern 1: Look for common journal indicators followed by title
    // Matches: "Journal of X", "Review of Y", "Nature", "Science", etc.
    const journalPattern1 = rawText.match(
      /\b(?:Journal|Review|Magazine|Quarterly|Annual|Proceedings|Bulletin|Letters|Transactions|Communications|Reports|Studies|Research|Science|Nature|Cell|Lancet|BMJ|PLOS|PLoS)\s+(?:of\s+)?([A-Z][^.,;]{3,50}?)(?:[.,;]|\s+\d)/i
    );
    if (journalPattern1) {
      const journalName = journalPattern1[0].replace(/[.,;]\s*$/, '').trim();
      if (journalName.length > 3) {
        metadata.journal = journalName;
      }
    }

    // Pattern 2: APA-style - Extract journal name after title
    // Format: "Author (Year). Title. Journal Name, Volume(Issue), Pages"
    // Or: "Author (Year). Title. Journal Name, Volume, Pages"
    if (!metadata.journal) {
      // The 0.2.x year anchor, kept as it was (2026-11-19); see extractYearFromReference.
      const yearMatch = rawText.match(/\((\d{4}[a-z]?)\)/);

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
          const sentences = afterYear.split(/\.\s+/);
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

    // Pattern 3: Look for common journal name patterns in the text
    // Many journals have distinctive capitalization or formatting
    if (!metadata.journal) {
      // Look for text that looks like a journal name (capitalized, reasonable length)
      // Usually appears after the title
      const capitalizedPhrase = rawText.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,4})\b/);
      if (capitalizedPhrase) {
        const candidate = capitalizedPhrase[1];
        // Check if it's not likely to be an author name (too many words = probably not journal)
        // Check if it contains journal-like words
        if (candidate.split(/\s+/).length <= 4 &&
          (candidate.match(/\b(?:Journal|Review|Science|Nature|Letters|Communications|Behavioral|Psychology|Research)\b/i) ||
            candidate.length >= 5)) {
          metadata.journal = candidate;
        }
      }
    }

    // Pattern 4: Look for italicized text or text in quotes (journals are often formatted)
    if (!metadata.journal) {
      const quotedMatch = rawText.match(/["']([^"']{5,80})["']/);
      if (quotedMatch && !quotedMatch[1].match(/^(http|www)/i)) {
        const candidate = quotedMatch[1];
        if (candidate.match(/\b(?:Journal|Review|Science|Nature|Letters|Communications)\b/i) ||
          (candidate[0] === candidate[0].toUpperCase() && candidate.length > 5)) {
          metadata.journal = candidate;
        }
      }
    }
  }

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
      // Filter out common false positives.
      // Every pattern below is case-insensitive (`/i`) or lower-cases inline, so
      // no pre-lowered copy of the journal name is needed.

      // Common false positive patterns
      const falsePositives = [
        /^(in|on|at|the|a|an)\s+/i,  // Starts with common words
        /^(study|studies|figure|table|note|see|cf|e\.g|i\.e)/i,  // Common document elements
        /^(r package|package version|computer software|retrieved from)/i,  // Software references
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
      const isFalsePositive = falsePositives.some(pattern => pattern.test(metadata.journal!));

      // Additional checks: if it's a very long phrase or contains too many common words, it's probably not a journal
      const words = metadata.journal.split(/\s+/);
      const hasTooManyCommonWords = words.filter(w =>
        ['the', 'of', 'and', 'in', 'on', 'at', 'a', 'an', 'to', 'for', 'with', 'from', 'by', 'is', 'was', 'are', 'were'].includes(w.toLowerCase())
      ).length > words.length * 0.4; // More than 40% common words

      // If it's a question or very long, probably not a journal
      const isQuestion = metadata.journal.includes('?');
      const isTooLong = metadata.journal.length > 80;

      // If it contains common non-journal indicators
      const hasNonJournalIndicators = /(preference|scale|choice|measure|test|study|figure|table|note|interval|confidence|interpretation|based on|replicating|extending)/i.test(metadata.journal);

      if (isFalsePositive || hasTooManyCommonWords || isQuestion || isTooLong || hasNonJournalIndicators) {
        metadata.journal = undefined;
      }
    }
  }

  // If we still don't have publisher, try to extract from raw text
  // Look for common publisher patterns
  if (reference.raw_text) {
    // Pattern: "Publisher Name" or "Published by Publisher Name"
    const publisherPatterns = [
      /published\s+by\s+([A-Z][^.,;]{3,50}?)(?:[.,;]|\s+$)/i,
      /publisher[:\s]+([A-Z][^.,;]{3,50}?)(?:[.,;]|\s+$)/i,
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
  // DOI's OpenAlex record, then the reference text (a parsed or guessed name, a labelled ISSN, a
  // publisher phrase). A weaker source fills a field only when it AGREES with that source: it
  // shares an ISSN, or names the same journal. Before 0.7.0 each field was filled on its own, so
  // one journal's ISSN sat beside another's name or publisher, and DOAJ and Beall's list screened
  // different journals (consult 2026-12-10, v0.7.0 rounds 1-4).
  type Venue = { journal?: string; issns: string[]; publisher?: string };
  const crossrefVenue: Venue = {
    journal: crossrefJournalSet ? metadata.journal : undefined,
    issns: crossrefIssns,
    publisher: crossrefPublisher,
  };
  const textVenue: Venue = {
    journal: crossrefJournalSet ? undefined : metadata.journal,
    issns: textIssns,
    publisher: textPublisher,
  };
  const identifies = (v: Venue | undefined): v is Venue => !!v && (!!v.journal || v.issns.length > 0);
  const agrees = (a: Venue, b: Venue) => a.issns.some((x) => b.issns.includes(x))
    || (!!a.journal && !!b.journal && journalKey(a.journal) === journalKey(b.journal));
  const samePublisher = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

  // Priority 5: the DOI's OpenAlex record, unless Crossref gave the whole venue. A lookup that
  // could not be answered is recorded, so a missing field reads as "unknown", not "none".
  const unavailableLookup = (what: string) => {
    (metadata.lookupsUnavailable ??= []).push(what);
  };
  if (attachedUnresolved) unavailableLookup(attachedUnresolved);
  let recordVenue: Venue | undefined;
  const doi = referenceDoi(reference);
  const crossrefWhole = !!crossrefVenue.journal && crossrefVenue.issns.length > 0 && !!crossrefVenue.publisher;
  if (useOpenAlex && doi && !crossrefWhole) {
    try {
      const r = await resolveOpenAlexByDOI(doi, creds);
      if (r.unavailable) unavailableLookup(`doi: ${r.reason ?? 'unavailable'}`);
      if (r.found) {
        const issns = (r.issns ?? [r.issn, r.eissn]).map((x) => (x ? normalizeIssn(x) : null)).filter((x): x is string => x !== null);
        recordVenue = { journal: r.journalTitle || undefined, issns, publisher: r.publisher || undefined };
      }
      // Rate limiting: wait 200ms between OpenAlex API calls (polite pool)
      await new Promise(resolve => setTimeout(resolve, 200));
    } catch (error: any) {
      log.warn(`OpenAlex DOI lookup failed for ${doi}:`, error.message);
      unavailableLookup(`doi: ${error?.message ?? 'error'}`);
    }
  }

  const sources = [crossrefVenue, recordVenue, textVenue].filter((v): v is Venue => !!v);
  const authority = sources.find(identifies);
  const out: Venue = { issns: [] };
  if (authority) {
    out.journal = authority.journal;
    out.issns = [...authority.issns];
    out.publisher = authority.publisher;
    for (const v of sources) {
      if (v === authority || !identifies(v) || !agrees(v, out)) continue;
      out.journal ??= v.journal;
      out.publisher ??= v.publisher;
      // A text ISSN joins only the text's own venue; a DOI-bound source's ISSNs join any.
      if (v !== textVenue || authority === textVenue) for (const x of v.issns) if (!out.issns.includes(x)) out.issns.push(x);
    }
  } else {
    // Nothing names the venue: a publisher alone is still a lead for Beall's list.
    out.publisher = crossrefVenue.publisher ?? recordVenue?.publisher ?? textVenue.publisher;
  }
  // The ISSN: the first the text gives that the venue lists (print or online), else the venue's first.
  let issn = textIssns.find((x) => out.issns.includes(x)) ?? out.issns[0];

  // Priority 6: OpenAlex by journal name, the weakest evidence: only when no DOI record named the
  // venue, and its hit is used only when it agrees with what is held: it lists the ISSN held,
  // or, with no ISSN held, gives the publisher held; with neither held, the name match decides.
  if (useOpenAlex && out.journal && (!issn || !out.publisher) && !identifies(recordVenue)) {
    try {
      const r = await searchOpenAlexByJournalName(out.journal, creds);
      if (r.unavailable) unavailableLookup(`journal: ${r.reason ?? 'unavailable'}`);
      if (r.found) {
        const hitIssns = (r.issns ?? [r.issn, r.eissn]).map((x) => (x ? normalizeIssn(x) : null)).filter((x): x is string => x !== null);
        const use = issn ? hitIssns.includes(issn)
          : out.publisher ? samePublisher(out.publisher, r.publisher)
          : true;
        if (use) {
          issn ??= hitIssns[0];
          out.publisher ??= r.publisher || undefined;
          // Update journal name if OpenAlex has a better/canonical version
          if (r.journalTitle && journalKey(r.journalTitle) !== journalKey(out.journal)) out.journal = r.journalTitle;
        }
      }
      // Rate limiting: wait 200ms between OpenAlex API calls (polite pool)
      await new Promise(resolve => setTimeout(resolve, 200));
    } catch (error: any) {
      log.warn(`OpenAlex journal search failed for "${out.journal}":`, error.message);
      unavailableLookup(`journal: ${error?.message ?? 'error'}`);
    }
  }

  metadata.journal = out.journal;
  metadata.issn = issn;
  metadata.publisher = out.publisher;
  if (metadata.journal === undefined) delete metadata.journal;
  if (metadata.issn === undefined) delete metadata.issn;
  if (metadata.publisher === undefined) delete metadata.publisher;
  // Every labelled text ISSN not taken is listed as passed over.
  for (const x of textIssns) if (x !== issn) rejectText(x);
  if (issn) unreject(issn);

  return metadata;
}
