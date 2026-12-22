import type { SkippedDoiField } from '../doi/doiShape.js';
import type { ReferenceDoiRead } from '../doi/shortDoi.js';
export interface BeallsList {
  lastUpdated: string;
  source: string;
  note?: string;
  publishers: string[];
  indicators: {
    rapid_publication: string[];
    guaranteed_acceptance: string[];
    excessive_marketing: string[];
    suspicious_fees: string[];
    poor_quality_signals: string[];
  };
  knownLegitimatePublishers: string[];
}

export interface DOAJResult {
  found: boolean;
  /** True when DOAJ could not be asked or gave no readable answer; `found: false` then means "unknown", not "not listed". */
  unavailable?: boolean;
  /** Why DOAJ was unavailable: `malformed_response`, `http_<status>`, a network code, or (DOAJ not asked) `invalid_issn` or `no_issn`. */
  reason?: string;
  journalTitle?: string;
  publisher?: string;
  issn?: string;
  eissn?: string;
  url?: string;
}

export interface OpenAlexSource {
  id: string;
  display_name: string;
  issn_l?: string;
  issn?: string[];
  host_organization_name?: string;
  homepage_url?: string;
  type?: string;
  is_oa?: boolean;
  is_in_doaj?: boolean;
}

export interface OpenAlexResult {
  found: boolean;
  /** True when OpenAlex could not be asked or gave no readable answer; `found: false` then means "unknown". */
  unavailable?: boolean;
  /** Why OpenAlex was unavailable (`rate_limited: 429`, `malformed_response: ...`, a network code). */
  reason?: string;
  journalTitle?: string;
  publisher?: string;
  issn?: string;
  eissn?: string;
  /** Every valid ISSN of the source, once each, in order (0.7.0). */
  issns?: string[];
  /** The journal-name search found two or more journals of that name with no ISSN in common, and took none (0.7.0). */
  ambiguous?: boolean;
  /** Locations of the work passed over before the venue, or all of them when none is one: a repository, an ebook platform, or nothing readable (0.7.0). */
  locationsPassedOver?: number;
  url?: string;
  openalexId?: string;
}

export interface HeuristicsResult {
  isPredatory: boolean;
  confidence: number;
  indicators: string[];
  details: string[];
}

/** Where the venue returned came from (0.12.0): the DOI's Crossref record, its OpenAlex record, or the reference text alone. */
export type VenueSource = 'crossref' | 'openalex' | 'text';

/** A source that names another venue than the one returned (0.12.0). */
export interface VenueConflict {
  source: VenueSource;
  /**
   * `no_issn_in_common`: both list ISSNs and share none (it can be one journal's print and online
   * editions, deposited apart). `another_name`: the names differ and no ISSN settles it; for `text`
   * it can be the same journal written short ("J Exp Psychol Gen").
   */
  reason: 'no_issn_in_common' | 'another_name';
  journal?: string;
  issns: string[];
}

export interface JournalMetadata {
  /**
   * The source of the venue returned (0.12.0): every field below describes that source's journal.
   * `text` means the journal was read from the reference alone, no record confirmed it. Absent when
   * nothing named a journal or ISSN.
   */
  venueSource?: VenueSource;
  /** The sources that name another venue, with what they name (0.12.0). Present only when one does. */
  venueConflicts?: VenueConflict[];
  /** The DOI fields written before the one checked and not read as its DOI (0.12.0, d-d13463; `skippedDoiFields`). */
  doiSkipped?: SkippedDoiField[];
  /** The DOI read (a full one; a shortDOI is not expanded here) and how it was read from the reference (0.12.0, d-7a322a). */
  doiRead?: ReferenceDoiRead;
  journal?: string;
  issn?: string;
  /** ISSNs Crossref listed that fail the ISSN check digit (not used for any lookup). */
  issnRejected?: string[];
  /**
   * ISSN-shaped text in the reference not taken as its ISSN (0.7.0): an unlabelled number that
   * passes the check digit (it cannot be told from a page range), a labelled one failing the
   * check digit, or a labelled ISSN not among the ISSNs retained for this extraction (the venue's:
   * Crossref's, the DOI's OpenAlex record's, or the text's own), which need not be every ISSN the
   * journal has (a print-only deposit does not list the online edition). An ISSN the venue lists
   * is never listed.
   */
  issnTextRejected?: string[];
  /**
   * Evidence not used, by name (0.7.0): a source that shares no ISSN with the venue held, gives
   * another name, or does not confirm it (`"text: no ISSN in common"`, `"openalex doi record:
   * another name"`, `"text: does not confirm the journal"`), a name search that found no journal
   * listing the ISSNs held (`"openalex name search: none of the top 5 results lists these ISSNs"`), or a reading
   * cap reached (`"text:
   * over 20 ISSN labels"`, `"text: over 10 ISSNs in a list"`). "No ISSN in common" is relative to
   * the ISSNs retained for this extraction, not every ISSN the journal has: a record listing only
   * the print edition does not list the online one. OpenAlex locations skipped are counted in
   * `OpenAlexResult.locationsPassedOver`, not here. Present only when something was passed over.
   */
  venuePassedOver?: string[];
  publisher?: string;
  /**
   * OpenAlex lookups that were wanted and could not be answered (`"doi: rate_limited: 429"`,
   * `"journal: timeout"`). Present only when one failed: the missing fields above are then
   * "unknown", not "OpenAlex has none".
   */
  lookupsUnavailable?: string[];
}

export interface VerificationResult {
  status: 'legitimate' | 'predatory' | 'unknown';
  /** What decided the verdict; 'known_legitimate' (the publisher allowlist) since 0.5.0. */
  source: 'bealls_list' | 'doaj' | 'heuristics' | 'combined' | 'known_legitimate';
  confidence: number;
  isPredatory: boolean;
  reasoning: string;
  sources: string[];
  details: {
    beallsCheck?: boolean;
    doajCheck?: DOAJResult;
    heuristicsCheck?: HeuristicsResult;
  };
}

/**
 * Predatory-journal screening configuration. The library reads only `heuristicSensitivity`
 * (in `checkHeuristics`). The `use*` switches are the CALLER's: they say which of the library's
 * functions the caller runs (`checkBeallsList`, `checkDOAJ`, `checkHeuristics`, and the
 * `useOpenAlex` argument of `extractJournalMetadata`); no library function reads them.
 */
export interface PluginConfig {
  useBeallsList?: boolean;
  useDOAJ?: boolean;
  useHeuristics?: boolean;
  useOpenAlex?: boolean;
  heuristicSensitivity?: 'low' | 'medium' | 'high';
}
