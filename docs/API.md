# referencecheck API reference

Every function, constant and type exported from the package root:

```ts
import { checkRetractionDetailed, validateDOI /* , ... */ } from 'referencecheck';
```

Network functions are `async`. This page is checked against the source by
`npm run docs:check`: a new export, field, parameter, literal value, issue code, environment
variable or script flag that is not named here or in the README fails the build.

- [Shared input: `ReferenceInput`](#shared-input-referenceinput)
- [Credentials and HTTP](#credentials-and-http)
- [DOI validation and lookup](#doi-validation-and-lookup)
- [DOI shape and shortDOIs](#doi-shape-and-shortdois)
- [Retraction](#retraction)
- [Expression of concern](#expression-of-concern)
- [Replies and errata](#replies-and-errata)
- [Preprints](#preprints)
- [Open access](#open-access)
- [Citation counts](#citation-counts)
- [Predatory-journal screening](#predatory-journal-screening)
- [Deduplication](#deduplication)
- [Issue codes](#issue-codes)

## Shared input: `ReferenceInput`

```ts
interface ReferenceInput {
  id: string;                         // your identifier; echoed nowhere by the checks except as you use it
  raw_text: string;                   // the reference as written
  doi?: string;
  suggested_doi?: string;             // used when `doi` is empty
  doi_crossref_data?: any;            // a Crossref `message` object, if you already fetched one
  parsed_data?: ParsedReferenceInput;
  normalized_authors?: string[];      // deduplication input
  normalized_title?: string;          // deduplication input
  normalized_year?: string;           // deduplication input
  url?: string;
  journal_validation_checked_at?: string; // declared; not read by any function
}

interface ParsedReferenceInput {
  authors?: unknown[];
  year?: string;
  title?: string;
  source?: string;                    // journal or book title
  volume?: string;
  pages?: string;
}
```

## Credentials and HTTP

### `MetadataCredentials`

```ts
interface MetadataCredentials {
  crossrefEmail?: string;   // contact address for Crossref's polite pool; also sent as `email=` to NCBI E-utilities (PubMed) on the retract-and-replace lookup and on the check for a disputed retraction (0.13.0)
  openAlexEmail?: string;   // contact address for OpenAlex's polite pool (query and User-Agent)
  unpaywallEmail?: string;  // contact address Unpaywall requires (else contactEmail)
  contactEmail?: string;    // contact address for DOAJ, OpenCitations, and Unpaywall without its own
  semanticScholarApiKey?: string; // optional, used by fetchAbstract
}
```

When a field is absent the library sends `DEFAULT_POLITE_EMAIL`, a fixed project address.

### Logging: `setLogger(logger)`

Every message the library writes goes through one logger (0.5.0; before, `console` was called
directly and could not be silenced). Defaults: `debug` silent, `warn` / `error` to the console.
`setLogger(null)` silences all three; `setLogger({ warn, error, debug })` replaces the ones given;
`setLogger(undefined)` restores the defaults.

```ts
interface ReferencecheckLogger {
  debug: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
}
```

### Could not check: `Unavailable`

```ts
type UnavailableReason = 'not_indexed' | 'rate_limited' | 'server_error' | 'timeout'
  | 'http_error' | 'network' | 'malformed_response' | 'internal_error'
  | 'invalid_doi';  // no DOI read from the input: nothing asked (0.12.0; was not_indexed)
interface Unavailable { reason: UnavailableReason; detail?: string }
```

The `...Detailed` checks return `{ ..., complete: boolean, unavailable?: Unavailable }`.
`complete: false` means the source gave no answer, and an empty result is then "could not
check", never the clean answer. `malformed_response` covers a 200 that is not the source's
answer: an HTML page, an empty body, a record of ANOTHER work, or a field of the wrong shape
(an `updated-by` that is not a list; from 0.12.0 also an explicit `null` where a Crossref record
holds a list or `relation`: Crossref leaves an empty one out, so only an absent field means none).

From 0.7.0:

- Only a 200 is a whole answer. A 206 (partial content), 203 or 204 is `http_error` with the
  status as `detail`. Every source applies this (before, any 2xx was read as the answer). DOAJ
  and OpenAlex name the status in their `reason` string as they name every status (DOAJ
  `http_206`, OpenAlex `http_error: 206`);
  an abstract source's attempt is `outcome: 'error'` with `detail: 'HTTP 206'`.
- `internal_error` is a fault in this library or its setup, not the network: a `TypeError`,
  `ReferenceError`, `RangeError` or `SyntaxError` that is not a request error, with
  `"<name>: <message>"` as `detail` (before, it read as `network`). A `TypeError` that carries
  a `cause` is how `fetch` reports a network failure, so it stays `network`.

| Export | Does |
|---|---|
| `DEFAULT_POLITE_EMAIL` | the fallback contact address (a string constant) |
| `getCrossrefUserAgent(creds?)` | the `User-Agent` sent to Crossref, naming `creds.crossrefEmail` or the default |
| `crossrefGet(url, config?, creds?)` | `axios.get` with that User-Agent, a 10 s default timeout, and retries on 429, 502, 503 and 504 (3 attempts; 429 honours `Retry-After`, capped at 30 s). Throws the last error when retries run out |
| `getOpenAlexEmail(creds?)` | `creds.openAlexEmail`, else `DEFAULT_POLITE_EMAIL` |
| `formatError(error, context?)` | one-line description of any thrown value: `[context] message (Name) Caused by: …`; adds `Code`, `Details` and `Hint` for database-style error objects, and the first stack lines when `NODE_ENV` is `development` |

## DOI validation and lookup

### `validateDOI(doi, creds?)`

Returns `Promise<{ valid; data?: CrossrefResult; error?; source?: 'crossref' | 'resolver'; unavailable?: Unavailable }>`.
Reads the DOI through `cleanDoiInput` (resolver URL, `doi:` label, whitespace and percent-encoding removed, like every other DOI reader here), asks Crossref, and on Crossref's own 404 (the text `Resource not found.`) asks doi.org
whether the DOI resolves (`source: 'resolver'`, `score: 50`, no metadata). A shortDOI
(`10/abc`) is expanded through doi.org first and its full DOI validated; one that does not
expand is `valid: false` (an error starting `[DOI resolver]` when doi.org gave no answer). A Crossref 200
without a work record is `valid: false` with the error `[Crossref API] 200 without a work
record` (the source could not answer), never a crash. Results are cached in memory for 30 minutes.
`unavailable` (0.7.0) is set when `valid` is false because no source answered: a 200 without a
record or a record of another DOI (`malformed_response`), a 429 (`rate_limited`), a 5xx, a
timeout, doi.org giving no answer, a Crossref 404 that is not Crossref's own miss (a gateway's
route miss, a bodiless or HTML 404: `http_error`, 0.12.0), or a link that gives no DOI. A definitive "not registered"
(Crossref 404 and doi.org 404) carries none, so `valid: false` without `unavailable` is the only
answer that says the DOI does not exist.
The DOI is validated as written: a copied page ending is not dropped (`10.3389/x.01234/full` is
`valid: false`), unlike the lookups, which ask about the DOI the author meant (`doiForLookup`).

```ts
interface CrossrefResult {
  found: boolean;
  doi?: string;
  title?: string;
  authors?: string[];        // "Family, Given"
  publishedDate?: string;    // ISO, at the precision Crossref gives: "1998-02", "2019-03-05" (before 0.3.0: "1998-2"). Read the year from the string: new Date("2019-01") is UTC midnight, 2018 west of UTC
  journal?: string;
  score: number;             // 100 from a DOI lookup, 50 from the resolver fallback, Crossref's relevance score from a search
  rawData?: any;             // the Crossref message
  // Set only on a result found by findDOIFromReference / findDOIFromReferenceDetailed (0.3.0):
  authorCheck?: DoiMatchCheck;
  yearCheck?: DoiMatchCheck;
  titleCheck?: DoiMatchCheck;
}

// How one check of a found DOI against the reference went:
//  'matched'        the evidence agrees
//  'mismatched'     the evidence disagrees (the candidate is rejected; never on a returned result)
//  'not_comparable' nothing to compare: no surname or year read from the reference, none in the
//                   Crossref record, names or titles in scripts that cannot be compared (Han vs
//                   Latin), or a title with fewer than two distinctive words. Does not reject.
type DoiMatchCheck = 'matched' | 'mismatched' | 'not_comparable';
```

### `validateMultipleDOIs(dois, creds?)`

`Promise<Map<doi, { valid; data?; error?; unavailable? }>>`, 5 at a time with a 1 s pause between groups.

### `findDOIFromReference(referenceText, creds?)`

Finds the DOI of a free-text reference, or `null`, with Crossref's bibliographic search (top 5; a relevance score of at least 50, or, from 0.12.0, the volume and first page the reference cites). A record of
type `dataset`, `peer-review`, `component`, `grant` or `report` with no volume is rejected when the reference cites a
journal's volume and page (0.12.0; not when what stands there is the record's own series, such as `NBER Working Paper No. 4509`). Each candidate gets three
checks, each `matched`, `mismatched` or `not_comparable` (`DoiMatchCheck`); a candidate is
rejected if any check is `mismatched`, in this order:

- **year**: any year the reference gives (a parenthetical year, or a standalone 1500-2099 year, not one within about 30 characters after an access word in the same clause (`Accessed`, `cited`, `Retrieved`, `viewed`, `updated`, `modified`, `downloaded`, and `Consulté`, `Consultado`, `Abgerufen`, `Zugriff`, `Geraadpleegd` and the like; a dotted date such as `01.07.2020` stays in the clause), nor one in a linked-notice note after the reference (`Erratum in: JAMA. 2005;...`), unless it is the only one the 0.2.x rule would read) within one year of any of the record's dates (`published`, `published-online`, `published-print`, `issued`). Years are read as a set (0.8.0): a year in the title (`The 2008 financial crisis ... 2015`) no longer rejects the right record, and an online date no longer rejects the print year cited. Every candidate the 0.2.x rule accepted on a year it read is still accepted, except on a year in a linked-notice note (it read no year before 1900 outside parentheses, and no `issued` date). The reason names every year compared (`Year mismatch: reference has 2008, 2015, but DOI result has 2011, 2012`);
- **author**: at least one surname matches. Surnames are read as `Surname, I.` (a surname may be
  up to three capitalised words, with name particles such as `van der`, `de la`, `Mc`) or
  Vancouver `Surname IJ` / `Surname J-H` (only name particles before it; from 0.10.0 also in
  capitals, `IWAMOTO J, TAKEDA T`, `VAN DER BERG JH`, read as a list instead of its first word
  only); compared as whole
  words or with spaces removed (`Van Dyke` = `VanDyke`; `de la Cruz` = `Cruz`), so `Li` matches
  neither `Liu` nor `Williams`, and `Smith` not `Goldsmith`; `ü` also matches `ue`. A Cyrillic
  or Greek surname is compared with a Latin one by first letter and consonant skeleton of a
  loose romanisation (`Достоевский` = `Dostoevsky` = `Dostoyevsky`, `Иванов` = `Ivanoff` =
  `Ivanova`; `Иванов` ≠ `Ivashov`, `Ли` ≠ `Lu`); from 0.10.0 the vowels must agree too, within one
  edit per four letters once the final vowels are set aside (`Мартин` ≠ `Morton`). When no surname matches, the check is
  `not_comparable` only if none of the Crossref authors can be compared with any reference
  surname (Han vs Latin), and `mismatched` when any can (a record listing `Jones` and `李`
  against a reference by `Smith` is `mismatched`; from 0.9.0 also when the record lists more
  authors in another script than in the reference's). Given-first lists (`Michael J. LaCour, Donald P.
  Green`, with or without `and`) are read by their last word; from 0.10.0 also an entry closed by
  `et al.` (`A. M. Sirunyan et al., JHEP ...`, `A. M. Sirunyan et al. [CMS]`) and the persons after a
  leading group (`CMS Collaboration, A. M. Sirunyan et. al.`). A list number before the first
  author is not read (`15. `, `[3] `, `(4) `; from 0.10.0 also `[1]Smith`, `1.Smith`, `[1] van der Berg
  JH` and a bare `1 Smith J,`; a title opening with a number, `10 Simple Rules`, keeps it). One-letter
  surnames (a name written `Shakthi Kiran R`, deposited as family `R`) are read from a list that
  opens with one (APA `R, S. K., A, S.`, Vancouver `R SK, A S` or `R S.K.`, IEEE `S. K. R, S. A`;
  0.10.0) and match a record person of that one-letter family whose given name starts with the
  cited initial; with no other surname read, a record of other persons is `mismatched`. **Compare
  back (0.10.0):** when the reference lists three or more persons in a Vancouver or `Surname, I.`
  list and at most one of them is among the record's two or more persons, the check is
  `mismatched` whatever surname they share (a name two letters off, `Jonse`/`Jones`, a person
  deposited given and family swapped, and a name in another script count as present). Each record
  person confirms at most one cited person, and a name two letters off counts only on a record
  person no cited name matches exactly (0.10.0: `Singh S, Roy D, Sinha K` against a record by
  Singh, Gupta and Kar is `mismatched`; `Sinha` no longer counts on the one Singh).
  **Initials (owner decision 2026-12-18):** a cited first initial that is not the first letter of
  any given name of the record person(s) of that surname is `mismatched`, and the reason starts
  `Initial mismatch:` (`Smith, J. A.`, `Smith JA` or `J. A. Smith` against Karen Smith; `Nyíri KJC`
  against J. C. Nyiri). Each part of a hyphenated given name counts (`Jean-Paul` gives J and P), a
  middle name counts (`Sinclair J` against I. J. Sinclair matches), letters are compared after
  `foldForMatch` (`Novak, S.` = Šárka), and across scripts by loose romanisation (`Ivanov, I.` =
  Иван). A word of the record person's family other than the cited surname counts as a given name,
  because Crossref deposits sometimes file a given name or a second surname there (`Dutton L` against
  family `Leslie Dutton`, given `P.`; `Santos SA` against `Santos Silva`, `A.`), and so the second
  word of a double surname can agree with a cited initial (`Ruiz, J.` against `Jiménez Ruiz`,
  Ismael). A romanised Cyrillic `Ya`, `Ia` or `Ja` (`Yu`, `Iu`, `Ju`, ...) abbreviated to two letters is one
  initial: `Sinai, Y.G.` agrees with `Ia.G.` (a written-out `Ian` is no `J`). The initials are read only where the entry's order is not ambiguous: family first with
  initials after (`Smith, J. A.`, `Smith JA`, not `Smith J Sleep ...`; from 0.12.0 also four capitals after
  the comma, `Kerr, AAFS`, unless they spell the record's journal, `Bibbins-Domingo, NEJM 2010`) or, in a list opening with
  an initial, initials before the surname (`J. A. Smith, K. Jones`). A record person with no given
  name, or one in a script that cannot be compared, decides nothing; a surname that is a name
  particle alone (`Le`, `De`, `Al`) is checked when the record's family name is exactly that word; written-out given names
  (`Smith, John`, `John Smith`) are left to the rules above. Until 0.10.0 a shared surname with a
  conflicting initial matched (rounds 11 and 17: `Moodie, L.` for Erica E. M. Moodie). When the
  initial is the only thing that fails, the search outcome carries an `author_initial_conflict`
  flag (see `DoiSearchFlag`). **Comma-only lists (owner decision 2026-12-18):** an author section of
  three or more comma-separated single capitalised words with no initial (`Smith, John, Jones,
  Kate`, `Smith, Jones, Brown, Lee`, `Smith, Jones, Brown, & Lee`; read up to the first bracket,
  period, colon, semicolon or year)
  cannot tell surnames from given names: the author check is `not_comparable` and the outcome is
  flagged `ambiguous_author_list`; MLA `Smith, John, and Kate Jones` is not of this shape. A Vancouver list is used alone
  when one is read; one entry of a surname and one initial is not Vancouver when the text after
  it continues a name (`Michael J. LaCour`). No surname is read from a reference that starts
  with its title (also when the title holds `and`: a reference opening with the first three
  words of the record's title counts no title word as a surname) or names a group author (a word such as `Organization`,
  `Institute`, `Group`, `Collaboration`, from 0.10.0 also `Collaborators`, `Trialists`, `Investigators`, and in capitals; the words of a group name opening the reference are read as no person, `Cholesterol Treatment Trialists, Collaboration.`): the check is then `not_comparable`, unless the
  record lists the same group as an author `name` (0.10.0): compared folded, a leading `The` and a closing
  `Collaboration` set aside (`Open Science Collaboration`; `CMS Collaboration` = `The CMS collaboration` =
  `[CMS]` after `et al.`, `International HapMap Consortium et al.`), the check is `matched`; so it is
  when the author section opens with a group name the record lists (`DDD study et al.`, `UNESCO, World
  Bank, ...`; three letters or more). Another group name (`OSC`) stays `not_comparable`;
- **title**: of the Crossref title's words of four or more letters, stopwords removed, at least
  60% (all of them when the author check is `not_comparable` and the record is not at the cited volume and page, 0.12.0) must occur in the reference text, compared by stem (`organisation` = `organization`,
  `behaviour` = `behavior`, `modelling` = `modeling`, plurals); where all are required, two words that
  begin alike also count as one (`competencies` = `Competences`: at least 6 letters, and all but the last
  4 of the longer word). The main title and the full title
  (with subtitle) are each tried and either may pass, so the subtitle is never required. A
  reference that cuts the title with `...` or `…` is compared on the title words before the
  cut. Fewer than two such words, or a title in another script than the reference, is
  `not_comparable`; so is a one-word main title that occurs in the reference, and a title of
  three such words or fewer that shares at least one word but not 60% when author and year are
  both `matched` (`Neural nets` for `Neural networks`); with no shared word, or without both
  other checks matched, it is `mismatched`. The title is also compared back (0.3.0, review 11):
  in the sentence of the reference that holds the record's title words (after the author
  initials, without bracketed notes such as `[Preprint]`, and without a subtitle written after
  them when the record has none), at least 60% of the distinctive words must be words of the
  record's full title, so `Instrumental Variables Analysis and Mendelian Randomization for
  Causal Inference` is `mismatched` against the record `Commentary: Mendelian Randomization for
  Causal Inference`. A part number written after the title (`Part I`, `II.`) that differs from
  the record's (none, or `Part II`) is `mismatched` whatever the title's length, and so is a
reference that writes no part against a record that names one (`..., Part II`, or a roman
numeral ending the title). A numeral opening the next sentence is a part only after `Part`
(`II Farmaco` is a journal). A reference with
  no punctuation is not compared back. The journal name (the record's container title) written
  after the reference's title is not read as title words, except an occurrence next to a word of
  the record's title, which is kept (0.9.0). A reference written without a title
  (`Perdew JP, Burke K, Ernzerhof M (1996) Phys Rev Lett 77: 3865`) has the title check
  `not_comparable` when author and year are both `matched`, the record's volume and first page
  (two or more characters; leading zeros allowed, `082` for article 82) are written together
  (`77: 3865`, `77, 3865`, `77(18):3865`, `vol. 77, no. 18, pp. 3865-3868`, `77 (1996) 3865` with
  the year in brackets, `B45, 13244` with a series letter, or issue first, `JHEP 03 (2019) 082`,
  `JCAP 04, 003 (2019)`),
  an issue written with them is the record's issue, and before the volume the reference has fewer
  than two lower-case words of four or more letters that are not stopwords or author names (a
  sentence-case title has them; an author list and a journal name such as `Phys Rev B Condens
  Matter` do not). The journal need not be written (0.9.0). Word lengths are counted with `matchLength`.

A grouped reference is read with `subEntries(text)`: an optional list number (`21.`, `(12)`), then
`(a)` or `a)` before a capital, then `(b)`/`b)`, `(c)`/`c)` ... in order, each after `;`, `,` or
`.`. The lookup searches for and matches the first sub-entry, without its label; the text of
each later sub-entry, labels `(b)` to `(z)` (the list number may be bare, `4 (a)`; a lead-in ending in `see`
or a colon, such as `For selected reviews, see: (a)`, `See, for example: (a)` or `See also: (b)`, may
precede a label, one without `see` only when `(b)` follows; a bracketed note such as
`[PubMed: 21305626]` may stand between labels; a label may hold spaces, `( j)`), is returned in `otherSubEntries`, not looked up. A later sub-entry may be
another work (`(a) Becke ...; (b) Lee ...`) or a notice about the first (`(b) Erratum ...`): look
each up on its own to check it (0.9.0). Two shapes without an `(a)` are groups too (0.12.0): a
`see` lead-in followed directly by the first work, when `(b)` follows (`For recent reviews, see:
<work>; (b) <work>`), and works under one number with no labels, each ending with its year in
brackets and a semicolon, the next opening with initials (`A. deRujula, ..., Nucl. Phys. B35, 365
(1971); M. Gorchtein, ...`); works joined by prose are not split.

A `not_comparable` check does not reject; the returned result carries all three checks.
Theses, dissertations, unpublished manuscripts, personal communications, and works "in
preparation", "submitted" or "under review" are skipped without a request. Surnames are folded
with `foldForMatch` on both sides. A quoted title ends at its closing quote (`"Faux Reality
Detector", 10th International Conference ...`: the venue is not read as title words; 0.8.0).

**Notices (0.8.0).** A correction, erratum, retraction or expression-of-concern notice shares the
authors, title and often a year (within one) of the work it is about, so the three checks cannot
separate them. A record is a notice when its title opens or closes as one (`Correction: ...`,
`Erratum: "..."`, `Erratum for <authors>, <title>`, the plural `Corrections to "..."` / `Corrections to: ...` / `Corrections to <Surname> et al.`, or any
title opening `Corrections` on a record with a correction `update-to` naming another work
(`Corrections to Scaling Laws` and the textbook `Corrections: From Research, ...` have none and are works), `Publisher Correction: ...`, `Retraction Note
to: ...`, `Withdrawal notice to ...`, `Editorial retraction`, `...—Correction`; and, since 0.9.0, `Addenda to
...` (the plural of `Addendum`), APS's
`Publisher's Note: ...` and the non-English names `Corrección en el artículo de ...`, `Fe de erratas`,
`Berichtigung`, `Korrigendum`, `Rectificatif`, `Errata corrige`, `Retractación`, `Rétractation` and
`Retratação`, Norwegian/Danish `Rettelse`, Swedish `Rättelse`, Hungarian `Helyesbítés`, Polish
`Sprostowanie`, Italian `Rettifica`, Dutch `Correctie`, Russian `Исправление` and `Поправка`, Chinese
`勘误`, each followed by a colon (also the full-width `：`), `to`, `zu` or `к статье`, a bracket (also
`（`, `【`, `「`, `«`) or the end, and `Corrección en el artículo`
and `Retratação pública` whatever follows; a notice titled in another language matches a reference that
writes any notice word (PubMed's English `[Correction in article by ...]`);
`Corrección de errores en ...` is a work), or when its
Crossref `update-to` names ANOTHER work as retracted, withdrawn, removed or of concern (this finds
`Withdrawal of <title>`, `Retraction of articles`, and notices that repeat the article's title). A
notice matches only a reference that writes its notice word as a whole word (a plural, `errata`
and `corrigenda` count; `Correctional` does not), more often than the record's title does apart
from its notice mark, outside a linked-notice note (`Erratum in: ...`, `Published correction
appears in ...`, `[published correction appears in ...]`, `[Erratum in: ...]`, `[errata in West J
Med ...]`, `[Erratum: Phys. Rev. Lett. 113, 119901 (2014)]`; from 0.12.0 also `(Erratum: Phys. Rev. D 11, 703
(1975))`, `(Addendum: ...)`, `[Corrigendum: ...]` and `[Erratum ibid. 11 (1975) 703]` after a number other
than a year; or a closing `. Erratum: Phys. Rev.
Lett. 113, 119901 (2014)`, `. Erratum: Phys. Rev. Lett. 113 (2014) 119901.` or `. Erratum- ibid.
71:129901(2005).`, when the text before it already cites something (holds a number) and what
follows, once brackets, `ibid.` and an issue `no.` are set aside, has no word starting in lowercase,
at most 80 characters, a year and another number; a sub-entry label such as `(b)` does not count as
the citation before it), or (0.9.0) a sentence opening with a notice name after a citation that
already holds a year and a volume-and-page locator (`... 57 (1975) 291-323. Addenda to our paper ...`);
or that says it is the notice
(`Retraction of: ...`, `(Retraction of 351, 637, 1998)`, `[retraction of Garey CE, ...]`); or,
for a notice titled `[Retracted] <title>` (Spandidos), that writes `Retracted` just before that
title, bracketed or not. The
word is the title's (`correction`, `erratum`, `retraction`, `withdrawal`, `concern` ...) or, for a
notice known only by `update-to`, the update's: `retraction`, `withdrawal`, `removal`, `concern`, or
`correction` for a `Corrections` title with a correction update.
`(retracted)` after an article's title and `retractor` are not the word, and a bracketed
translated title (`[Retraction of processes ...]`, `[Correction in article by ...]`) is neither a
note nor a notice. A record that is not a notice does not match a reference that is one. Either
way the title check is `mismatched`; the reason starts `Notice mismatch:` unless a year or author
mismatch is reported first. These are title, note and `update-to` patterns, not a full notice
detector. `Correction for attenuation ...`, `Retraction of fibrin clots ...` (no `update-to`) and
`Retraction Watch ...` are ordinary titles, and so is IEEE's `Notice of Retraction: ...`, whose
`update-to` names the paper itself. A correction notice is recognised by its title, plus a
`Corrections` title with a correction `update-to` naming another work; a correction `update-to`
alone does not make a notice (a corrected-and-republished article carries one and is a work).
Known limit: a corrected-and-republished article titled `Corrections to: ...` (10.1177/0748233710386410)
is classed as a notice, though a reference that writes that title still finds it.

### `findDOIFromReferenceDetailed(referenceText, creds?)` — preferred

The same search, with its coverage stated. `null` from `findDOIFromReference` covers four
different facts; this returns `Promise<DoiSearchOutcome>`:

```ts
interface DoiSearchOutcome {
  result: CrossrefResult | null;
  status: 'found' | 'no_match' | 'skipped_unpublishable' | 'lookup_failed';
  rejected: RejectedDoiCandidate[];   // every candidate refused by its record type or by the year/author/title check
  belowScoreThreshold: number;        // search candidates under relevance 50, not checked; one at the cited volume and page is checked like any other (0.12.0)
  errors: string[];                   // per-stage errors, in order
  notComparable: { author: number; year: number; title: number }; // checked candidates (accepted or rejected), per check that was not_comparable
  initialsNotRead: { order: number; noInitials: number; recordGiven: number }; // from 0.10.0: record surnames found whose initials the initial check did not compare, by reason (order: where the initials stand cannot be read; noInitials: none written beside the surname; recordGiven: the record person has no comparable given name)
  citedPreprintNotFlagged?: CitedPreprintNotFlagged; // from 0.12.0: the reference names a preprint and the record accepted is not flagged published_version_of_cited_preprint, counted by reason; present only when one happened
  otherSubEntries?: string[]; // grouped reference "(a) ...; (b) ...": the text of each later sub-entry, not looked up (0.9.0)
  flags?: DoiSearchFlag[];    // issues with the reference to report (0.10.0); present only when there is one; never changes status or result
}

// From 0.12.0: why a reference that names a preprint ("PsyArXiv", "preprint", "SSRN" ...) was not
// flagged published_version_of_cited_preprint for the record accepted.
interface CitedPreprintNotFlagged {
  recordIsPreprint: number;        // the record is itself a preprint: no other version
  recordOnPreprintPrefix: number;  // the record is on a preprint server's DOI prefix (old SSRN records are typed journal-article)
  titleNotRead: number;            // the reference's own title could not be read (no punctuation), so what follows it is not known
  venueNamed: number;              // a journal or other venue is named after the title: the published version is cited, the preprint added
}

interface DoiSearchFlag {
  code: 'author_initial_conflict' | 'ambiguous_author_list' | 'published_version_of_cited_preprint' | 'other_candidate_fits';
  detail: string;                     // a sentence for a report
  doi?: string;                       // author_initial_conflict: the candidate rejected
  author?: { surname: string; citedInitial: string; recordGiven: string }; // author_initial_conflict
}

interface RejectedDoiCandidate {
  doi: string;
  stage: 'search';                    // the only stage since 0.5.0 (Simple Text Query removed)
  reason: string;                     // "Year mismatch: ...", "Author mismatch: ...", "Initial mismatch: ...", "Title mismatch: ...", "Notice mismatch: ...", "Version mismatch: ...", "Record type: ..." (0.12.0)
  authorCheck?: DoiMatchCheck;        // the three checks; absent for "Record type"
  yearCheck?: DoiMatchCheck;
  titleCheck?: DoiMatchCheck;
}
```

`lookup_failed` means the search never got an answer: it is not evidence that no DOI exists.

`flags` (owner decisions 2026-12-18) lists issues a report may show. `author_initial_conflict`: a
candidate that no other check failed (year, title, notice, version; surnames agree; a year or
title check may be `not_comparable`) was rejected only because a cited first initial is no given
initial of the record's author of that surname (`Smith, J. A.` against Karen Smith): a likely
typo in the reference, a name the author also goes by (Kristóf J. C. Nyíri cited as `Nyíri KJC`
for 10.1023/A:1014438529050), a garbled reference, or a wrong Crossref deposit; the flag says the
two differ, not which is right. One flag per
conflicting author per candidate; the candidate is in `rejected` with a reason starting
`Initial mismatch:`; the flag is dropped when a later candidate is accepted, since that record's
authors agree with the reference (the rejection stays). `ambiguous_author_list`: the reference's author section is a comma-only list
of three or more single words with no initials, so the authors were not compared and
title and year decided; set even when the search finds no candidate, but not when the record
found opens the reference with its title (a title-first reference whose title is a comma list:
`News, Notes, and Queries.`, 10.1017/S0025727300064759). `other_candidate_fits` (0.12.0): every candidate is now checked before
one is taken; when several pass, the one at the volume and page the reference cites is taken, else
Crossref's first, and `doi` names each other candidate with the same title that fits as well, or a rejected one that is
at the cited volume and page when the DOI found is not (a retraction notice repeating the article's
title, 10.1007/s00441-005-1081-0). Show it as "may be another work". `published_version_of_cited_preprint`
(0.11.0): the reference cites a preprint (`arXiv preprint`, `Preprint at arXiv`, a `…rXiv` server,
`SSRN`, `Research Square`, `Authorea`, `Qeios`) and names no other venue, and the DOI found is a
journal article, chapter or proceedings paper: the DOI is kept (it is the published version) and
`doi` names it, so the author can decide which version to cite. Not set when the reference also
names the journal (physics references add the arXiv number to a journal citation), or when the
DOI found is itself on a preprint prefix (old SSRN records are typed journal-article).

## Shared input readers

Every function that reads a DOI, an author list or a name/title goes through these, so one
input is read the same way everywhere (bound by `tests/parity/`). Years have one internal reader
(0.8.0) that returns every year a text gives, used by the DOI matcher, `compareYear` and
`scoreMetadataCompleteness` (`isValidReference` only asks whether a year is written, with its own
patterns); it is not exported (`tests/parity/yearSets.test.ts`, `yearRules02.test.ts`).

| Export | Returns |
|---|---|
| `cleanDoiInput(doi)` | the DOI with surrounding whitespace, a resolver URL (`http(s)://`, `dx.`/`www.`, or bare `doi.org/`) or a `doi:` label (also `DOI : `, and `DOI ` with no colon before `10.` or `10/`, as Springer writes it) removed and percent-encoding decoded (unless decoding would add whitespace: `10.1000/a%20b` stays `10.1000/a%20b`, a well-formed DOI); for a DOI or a shortDOI (`10/abc`), also what a citation put after it: anything after a space that is followed by a bracket, `doi`, `PMID`, `PMCID`, `Available`, `Accessed`, `Retrieved`, `Epub`, `Published`, `PDF`, `URL` or a URL (any other space stays, so `10.1371/journal.pone. 0123456` is still malformed), trailing `. , ; :` and quotes, and a closing bracket that closes nothing inside the DOI (`10.1101/x).` → `10.1101/x`; `(20)30183-5` kept); in a resolver link (also inside a `doi:` label), everything from a raw `?` or `#` (the URL's query and fragment; a final `#`, as in Wiley SICI DOIs ending `CO;2-#`, stays, with or without a query after it; an encoded `%23` or `%3F` is decoded and kept); written bare, a raw `key=value` query (`?utm_source=x`), a lone final `?` and trailing slashes (a `?` followed by text with no `=` stays: `10.1000/abc?download` is unchanged, because a registered DOI may hold `?`, e.g. `10.4125/pd00??th`); a shortDOI also loses a `#...` (a bare `#...` and a page ending such as `/pdf` are kept: registered DOIs hold them); case kept; `''` for a non-string; any other input returned trimmed |
| `DOI_SHAPE`, `DOI_START` | the one DOI shape every reader uses (also for relation ids, search candidates and replacement DOIs): `/^10\.\d{3,9}(?:\.\d+)*\/(?!.*\p{Cs})\S+$/u` (a whole DOI; a lone surrogate, half of an emoji, is no DOI) and `/^10\.\d{3,9}(?:\.\d+)*\//` (its start). 3-digit registrant codes exist (10.231, 10.488, 10.978, 10.979), and so do subdivided ones (`10.5555.1/x`; 0.6.0: before, only some readers took one) |
| `SHORT_DOI`, `SHORT_DOI_START` | the one shortDOI shape every reader uses: `/^10\/[A-Za-z0-9][A-Za-z0-9._-]*$/` (a whole shortDOI, `10/gt3vmw`) and `/^10\/[A-Za-z0-9]/` (its start). `10/-` is no shortDOI (doi.org answers 400) |
| `referenceDoiCandidates(reference)` | the DOIs a reference carries, in the order every check reads them: `doi`, the DOI in a doi.org link in `url` (any scheme, `dx.`/`www.`, a root-dot host), then `suggested_doi`; each `{ field, doi }` with `doi` cleaned by `cleanDoiInput`; an empty field, a `url` that is not a doi.org link, or a doi.org link (in any field) whose path leads elsewhere (a `.`/`..` segment, also `%2e`, or a backslash, the rule relation links follow) is left out (0.6.0: before, only the preprint check read the `url`) |
| `referenceDoi(reference)` | the DOI a reference is checked under, as written, with no request (the checks resolve a shortDOI first: `resolveReferenceDoi`): the first of `referenceDoiCandidates` that is a full DOI (`DOI_SHAPE`); else the first short DOI (`10/abc`); else the first written, cleaned; `''` when none is written. When two are full DOIs the earlier wins, even if they differ |
| `referenceDoiRejected(reference)` | `true` when the reference has no DOI to check (`referenceDoi` is `''`) but one was written: a `doi` or `suggested_doi` that is a doi.org link giving no DOI (`parseDoi(v).elsewhere`), or a `url` linking to a DOI that leads elsewhere (`resolverLinkWritesDoiGivingNone`); a doi.org web page in `url` (`/help`, `/./`, the DOI Handbook) is no DOI written. The open-access, replies, expression-of-concern and preprint checks then report `complete: false` with `NO_DOI_READ` instead of "no DOI, nothing to check", and journal screening does not use an attached Crossref record (0.6.0 review round 6) |
| `skippedDoiFields(reference, usedField?)` | `SkippedDoiField[]` (`{ field: 'doi' \| 'url'; written }`, `written` up to 200 characters): the DOI fields written before the one checked (`usedField`; by default the one `referenceDoi` chose) and not read as its DOI, such as a `doi` of `n/a` or a shortDOI doi.org does not expand, passed over for a full DOI in `suggested_doi` or a doi.org `url` (a publisher page in `url` holds no DOI and is not counted). Every per-reference result (`checkReferenceForEOCDetailed`, `checkReferenceForRepliesDetailed`, `checkReferenceForPreprintDetailed`, `checkReferenceForOpenAccessDetailed`, `extractJournalMetadata`) carries it as `doiSkipped` when it is not empty, so an answer about a DOI the author did not write in the `doi` field says so (0.12.0, d-d13463) |
| `doiSkippedNote(reference, usedField?)` | `{ doiSkipped }` when `skippedDoiFields` is not empty, else `{}`: what each per-reference check adds to its result |
| `DOI_REGISTRANTS`, `doiRegistrant(doi)`, type `DoiRegistrant` | the one list of registrants known by name (`src/doi/registrants.ts`): `{ prefix, server?, version? }`. `server` is the preprint server `detectKnownPreprintFromDoi` reports; `version` is the ending of a registrant that mints one DOI per version. Each row was checked on 2026-11-20 against the prefix owner in Crossref and a resolved DOI. `doiRegistrant` returns the first row whose prefix matches, or `undefined` |
| `OSF_PREPRINT_SLUGS` | `{ slug, server }[]`: the `osf.io/preprints/<slug>` address of PsyArXiv and each Center for Open Science server in `DOI_REGISTRANTS` (names and slugs from the OSF preprint-provider API, 2026-11-20; Banglarxiv has no provider record there, so no slug). The preprint URL patterns are built from it |
| `doiWithoutVersion(doi)` | the DOI without its version ending, for a registrant with a `version` rule: bioRxiv/medRxiv/openRxiv `…123v2`, Preprints.org (10.20944) `.v2`, Research Square (10.21203) `/v2`, ChemRxiv (10.26434) `/v2` `.v2` `-v2`, Cambridge Open Engage (10.33774) `-v2`, Authorea (10.22541) `/v2`, TechRxiv (10.36227) `.v2` `/v3`, PsyArXiv and the other Center for Open Science servers `osf.io/x_v2`, figshare `.v1`, PeerJ Preprints (10.7287/peerj.preprints.) `…1097v2`. Case-insensitive; any other DOI is returned unchanged. Zenodo DOIs carry no version ending and F1000 article versions are kept apart |
| `doiForUrl(doi)` | `encodeURIComponent(cleanDoiInput(doi))`, the only form a DOI takes inside a request URL |
| `foldForMatch(text)` | lower-cased, accents removed (`Müller` → `muller`; also ø ł ß đ ı æ œ þ: `Østergaard` → `ostergaard`), letters and digits of every script kept, everything else one space |
| `splitAuthorList(authors)` | one entry per author from a string or an array (every element split the same way); `;`, `&` and "and" always separate, and from 0.12.0 so do a lower-case "y", "und" or "e" with initials on one side (`Lindenthal, J. J. y Tanner, J.` → 2, `Smith J und Lee K` → 2; `Ramón y Cajal, S.` → 1); a trailing `et al.` is dropped; a comma separates, except that initials join the piece before them when that piece has no comma (`Smith, J., Jones, K.` and `LI, X., WU, Y.` → 2 authors), a given part mixing full names and initials joins a bare surname before it after a comma (`Smith, John A.` → 1; `Smith JA, Jones KB` → 2), never across `;`, `&` or "and" (from 0.10.0: `Smith and Jones J` → 2), and a suffix (`Jr`, `Sr`, `II`–`IV`) always joins; a string with one comma and no initials on either side is one name, surname first (`Smith, John` → 1, and so is `Smith, Jones`). From 0.10.0 an organisation's name is kept whole: a head of three or more capitalised words with `of`, `for` or `on` (`Department of Health`, `National Academies of Sciences`) is joined to the capitalised words after it by "and", `&` or a comma, when they name no organisation of their own and are not a surname with initials after it (`Department of Health and Human Services` → 1, `National Academies of Sciences, Engineering, and Medicine` → 1, `Centers for Disease Control and Prevention` → 1, `Department of Education and Early Childhood Development` → 1; `Institute of Medicine and National Research Council` → 2). The words joined are one or two, or up to four after the word "and" unless three or more end in a country and repeat a capitalised word of the organisation before them (`Department of Health and Public Health England` → 2; `Department of Health and Social Services Northern Ireland` and `Division of Mental Health and Mental Retardation Services` → 1); initials alone never join a name across `;`, `&` or "and" (`UNESCO, UNICEF, and WFP` → 3); three words after `&` or a comma are an organisation of their own (`Department of Health and Social Care & Public Health England` → 2, `Department of Health, Public Health England, and NHS England` → 3). From consult round 6: an acronym of an intergovernmental or public body from a closed list (`EC`, `IMF`, `OECD`, `UN`, `WHO`, ...) takes no initials after it when the next piece is also on the list (`EC, IMF, OECD, UN and World Bank` → 5; `UNICEF, WHO` → 2; `UN, K.` → 1, a surname in capitals). From 0.12.0 a closed list of organisations whose name holds "and" after a first word that could stand alone is kept whole (`Food and Drug Administration`, `Food and Agriculture Organization of the United Nations`, `National Oceanic and Atmospheric Administration`, `National Aeronautics and Space Administration`, `Substance Abuse and Mental Health Services Administration`, `Bill & Melinda Gates Foundation`, `Procter & Gamble` → 1 each; `Gallup and Lumina Foundation` → 2). An organisation of that shape not on the list, or an acronym not on the list, can still be split or joined wrongly. A comma list of full names (`Smith, John, Jones, Kate`) is still split at every comma (4) |
| `withoutInvisibleInWord(text)` | the text without the characters `foldForMatch` removes from inside words: every invisible format character (Unicode category Cf: soft hyphen, zero-width joiners, byte-order mark, direction marks, tag characters) except U+200B ZERO WIDTH SPACE, and Arabic tatweel. For a reader that splits text into words before folding it (`Psy<U+00AD>chology` → `Psychology`) |
| `matchLength(word)` | the length of a `word` for the title word-length rules: its letters after full Unicode decomposition (a two-syllable Hangul word counts five, as its romanisation does), with a kana voicing mark (dakuten, handakuten) not counted, so a voiced kana counts as one letter |
| `parseName(name)` | `ParsedName` `{ surname, initials, given?, order, raw }`: the one reading of a name that deduplication uses. `surname` folded with `foldForMatch`, particles kept (`van der berg`); `initials` folded (`Smith, J. A.` = `Smith JA` = `J. A. Smith` → `ja`; `Lee J-H` → `jh`); `given` the full given names when written out; suffixes and `et al.` dropped. A separate `d` or `D` before one word is an initial, not the particle (from 0.10.0: `D Smith`, folded `d smith` → surname `smith`, initials `d`). `order` is `'known'` when the name shows its surname (a comma, Vancouver initials, initials first, a folded `smith j`) and `'unknown'` for full words in no shown order (`John Smith`, `Wang Wei`), where `surname` holds the whole name and deduplication tries every reading |
| `formatDateParts(parts)` | Crossref `date-parts` as ISO at the given precision: `[2019, 3, 5]` → `"2019-03-05"`, `[2019]` → `"2019"`; `undefined` for anything that is not a real calendar date (`[2024, 2, 30]`, `[2024, 13]`) |
| `formatRawDateParts(parts)` | the same padding without the calendar check: what was deposited, shown as is (`[2024, 13]` → `"2024-13"`); digit text reads as its number, as in `formatDateParts` (0.7.0) |
| `noticeDay(field)` | the day of a Crossref notice's `updated` field: its `date-parts` when they form a real date, else the date of its `date-time`, else `undefined`. From 0.7.0, parts giving only the year or month yield to a `date-time` whose day lies inside them |
| `compareNoticeDays(a, b)` | orders two notice days (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`) earliest first at the precision both carry: by the last day of the period each names, the finer first; a year-only `2020` sorts after `2020-03-05`. Missing or unreadable dates sort last. The expression-of-concern and replies checks pick their earliest notice with it (0.7.0) |
| `isCalendarDate(y, m?, d?)` | whether year, month and day form a real date (a month 1-12, a day that month has) |
| `doiIdentityKey(doi)` | the one key two DOIs are compared by: `cleanDoiInput`, ASCII letters lower-cased (DOI Handbook 3.3; `Ä` and `ä` stay different), and a repeated slash right after the prefix folded (`10.1037//x` = `10.1037/x`; `10.1234/a//b` is not `10.1234/a/b`) |
| `normalizeIssn(issn)` | an ISSN as `NNNN-NNNC` with the check digit upper-cased, from any spacing, dash or `ISSN`/`eISSN` label (the reference-text reader in `extractJournalMetadata` reads its own, narrower, set of labels); `null` unless it has eight ISSN characters and a correct mod-11 check digit (`1648-1655` is a page range) |
| `journalKey(name)` | `foldForMatch(name)` with the words "and" and "the" dropped: the key both sides of a journal-name comparison use (`Journal of Personality & Social Psychology` = `Journal of Personality and Social Psychology`) |

## DOI shape and shortDOIs

| Export | Returns |
|---|---|
| `isMalformedDoi(doi)` | `true` unless `cleanDoiInput(doi)` is `10.` + 3–9 digits + `/` + a suffix without spaces, or the shortDOI form `10/<token>` (`SHORT_DOI`: the token starts with a letter or digit, then letters, digits, `.`, `_`, `-`); `true` for a non-string. Shape only: `10.1037/0` returns `false` |
| `isShortFormDoi(doi)` | `true` for `10/<token>` (`SHORT_DOI`, as above), also when written `https://doi.org/10/<token>` or `doi:10/<token>` |
| `expandShortDoi(doi, options?)` | `Promise<ShortDoiExpansion>`: one request to doi.org, reading the redirect. Non-shortDOI input returns `not-short-form` with no request. Cached 24 h |
| `readExpansionTarget(location)` | the pure half: `{ doi }` from a redirect `Location`, or `{ reason }` (`no-redirect`, `off-resolver`, `unexpanded-target`) |
| `clearShortDoiCache()` | empties the expansion cache |
| `doiForLookup(doi, creds?)` | `Promise<DoiForLookup>`: the DOI every lookup asks about. A shortDOI is expanded through `expandShortDoi`. A full DOI ending in a `PAGE_ENDING` or a `#...` fragment (`10.3389/x.01234/full`, copied from a journal page) comes back without it when doi.org's handle API says the DOI as written is not registered and the DOI without it is (two requests, cached; 0.6.0); a page ending before a fragment is dropped too (`/full#sec2`); a registered DOI such as `10.58079/pdf` is kept. When doi.org gave no answer about the DOI as written or without its ending, `unexpanded` is `{ reason: 'network' }` and no source is asked (the retraction check alone still asks OpenRetractions about the spelling as written, and keeps only a "retracted" naming it; 0.12.0, d-74617e). When doi.org says neither is registered, the DOI as written comes back with `registered: false`, and a retraction index's "not in this index" for it is `not_indexed`, not clean. Any other input comes back unchanged, with no request. doi.org is asked once per DOI: concurrent calls share the request, a "no answer" is kept for a minute |
| `parseDoi(input)` | `ParsedDoi`: one reading of a DOI that `isMalformedDoi`, `isShortFormDoi`, deduplication and `doiForLookup` all share (0.6.0): `doi` (`cleanDoiInput`'s reading), `base` (`doi` without its fragment), `fragment` (a `#...` written bare, or `''`), `link` (written as a doi.org link, also inside a `doi:` label), `elsewhere` (a doi.org link that gives no DOI: it leads to another page than the DOI read from it, `resolverLinkLeadsElsewhere`, or to a resolver page such as `/help`; `doi` is then `''` and `shape` `malformed`) and `shape`: `full` (`DOI_SHAPE`), `short` (a shortDOI), `malformed` (anything else written) or `empty` |
| `NO_DOI_READ` | The `Unavailable` (`invalid_doi`, "no DOI read from the input"; `not_indexed` before 0.12.0) that `getCitationCountDetailed`, `getCitingWorksDetailed` and `resolveOpenAlexByDOI` report, with no request, when no DOI can be read from the input: a doi.org link that gives no DOI (0.6.0 review rounds 5-6); the per-reference checks report it for `referenceDoiRejected` |
| `resolverLinkLeadsElsewhere(raw)` | `true` when a doi.org link does not lead to the DOI read from it: a `.` or `..` path segment (also `%2e`) in the link or in the DOI it decodes to, or a raw backslash (an encoded `%5C` is part of the handle). `cleanDoiInput` gives `''` for such a link, so no check asks about it (0.6.0 review round 5) |
| `resolverLinkWritesDoiGivingNone(raw)` | `true` when a doi.org link's path is written as a DOI (`10.` or `10/`) but the link leads elsewhere (`resolverLinkLeadsElsewhere`). In a reference's `url` only this is a DOI written that gives none; a doi.org web page there (`/help`, `/./`) is no DOI written (0.6.0 review round 8) |
| `RESOLVER_HOST_SRC` | Regular-expression source (a string) for the DOI resolver's host as a link writes it: `doi.org`, `dx.`/`www.`, a trailing root dot. Whether a written value is a doi.org link is decided by the WHATWG URL parser after any `doi:` label is removed (`parseDoi(v).link`): an empty port, the scheme's default port (zero-padded too) and a percent-encoded host are the resolver; a link on any other port gives no DOI (`parseDoi(v).elsewhere`) (0.6.0 review rounds 8-10) |
| `splitDoiFragment(doi)` | `{ base, fragment }`: the DOI split at the first `#` that has a character after it (`10.1/a#b#c` → `10.1/a` and `#b#c`); a final `#`, as in Wiley SICI DOIs ending `CO;2-#`, is part of the DOI and gives `fragment: ''` |
| `PAGE_ENDING` | the page endings a copied publisher link leaves after a DOI: `/full`, `/fulltext`, `/pdf`, `/epdf`, `/abstract` and `.pdf`, with an optional final `/`. Never cut from a DOI as written: deduplication ignores it when comparing, and `doiForLookup` drops it only on doi.org's word |
| `resolveReferenceDoi(reference, creds?)`, `doiNotes(reference, field, doi)`, types `ReferenceDoiRead`, `ReferenceDoiNotes` | `Promise<{ doi?; unexpanded?; notes }>`: the one DOI a reference is checked under (0.12.0): the first of `doi`, a doi.org `url` and `suggested_doi` that holds a full DOI, or a shortDOI doi.org expands to one. Before, a shortDOI in `doi` was passed over for a full `suggested_doi` in every check but the preprint one. `notes` is what each per-reference check adds to its result: `doiRead` (`ReferenceDoiRead`: `doi`, the DOI the sources were asked about; `field` it was read from; `written`, up to 200 characters of what the field holds; `derived`, `'short_doi_expanded'` or `'page_ending_removed'` when `doi` is not the DOI written; `conflicts`, the other fields holding a different full DOI, a shortDOI there not being compared) and `doiSkipped`. No `doiRead`: no DOI was checked. `extractJournalMetadata` resolves the DOI only when it asks OpenAlex about it or a shortDOI must be compared with the attached record; otherwise it leaves `doiRead` out for a shortDOI or a DOI with a page ending. `doiNotes` (used by `resolveReferenceDoi`) builds the notes for a DOI already resolved |
| `referenceForLookup(reference, creds?)` | `Promise<{ reference; unexpanded?; unexpandedFields; unexpandedReasons }>`: the same for a reference's `doi`, `suggested_doi`, and a doi.org `url` read as `referenceDoiCandidates` reads it (rewritten with `doiResolverLink`, so a `#`, `?` or `%` in the DOI stays in it); `unexpanded` is the first lookup that failed, `unexpandedFields` every field left as written because of one, `unexpandedReasons` each such field's own reason; a doi.org link that leads elsewhere is left unchanged in every field |
| `doiResolverLink(doi)` | `https://doi.org/` + a DOI already read by `cleanDoiInput`, each `/`-separated part percent-encoded (it is not read again, so `%3F` is not decoded twice). Every doi.org link the library reports is built by it (0.6.0) |

```ts
interface ExpandShortDoiOptions {
  creds?: MetadataCredentials;
  timeoutMs?: number;   // per attempt, default 8000
  noCache?: boolean;    // bypass the cache for this call
}

interface ShortDoiExpansion {
  expanded: boolean;               // true only for reason 'expanded'
  doi?: string;                    // present if and only if expanded
  reason: ShortDoiExpansionReason;
  status?: number;                 // HTTP status from doi.org
  error?: string;                  // cause, for 'network-error'
  unavailable?: Unavailable;       // why doi.org gave no answer ('network-error', a 2xx 'no-redirect')
}
```

`ShortDoiExpansionReason`: `expanded`; `not-short-form` (no request made); `not-registered`
(doi.org 404 confirmed by the handle API); `malformed` (doi.org 400); `no-redirect`; `off-resolver`
(redirect left doi.org: a link, not an alias); `unexpanded-target` (redirect path is not a
canonical DOI); `network-error` (no answer: unreachable, timed out, failing after retries, or a 404
the handle API did not confirm).

```ts
// 0.12.0 (d-9fb101): a union. Only the resolved answer carries `doi`, so a caller must handle
// `unexpanded` before it can look anything up (before, both answers carried `doi`).
type DoiForLookup =
  | { doi: string; unexpanded?: undefined;                 // the DOI to look up: a shortDOI's full DOI, else the input
      registered?: false }                                 // doi.org: not registered, as written or without its page ending (d-74617e)
  | { doi?: undefined; written: string;                    // `written`: the input, for reporting only
      unexpanded: UnexpandedShortDoi };                    // why no DOI is known (an unexpanded shortDOI, or no answer from doi.org)
interface UnexpandedShortDoi {
  reason: UnavailableReason; // doi.org's own reason when it gave no answer (network, timeout, rate_limited,
                             // server_error, http_error for a 404 the handle API did not confirm,
                             // malformed_response for a page in place of a redirect, internal_error for
                             // a fault in this library); not_indexed when no full DOI is behind the shortDOI
  detail: string;            // 'shortDOI not expanded (<ShortDoiExpansionReason>[: cause])'
}
```

A resolver 404 is not taken as "not registered" on its own (0.12.0, d-d882de): it is an HTML page
any proxy can serve. `isRegistered(doi, creds?)` asks doi.org's handle API, which answers 404 with
`responseCode` 100 for an unregistered DOI or shortDOI and 200 with code 1 for a registered DOI
(`true` / `false`, or `undefined` for no answer). A shortDOI expansion and `validateDOI` report
"not registered" only on that answer; a handle API that holds the DOI makes `validateDOI` valid
(`source: 'resolver'`); no answer is "could not check". `ShortDoiExpansion.unavailable` says why
doi.org gave no answer.

Every DOI-keyed check calls `doiForLookup` first (0.6.0): retraction (and the citing paper's
date), expression of concern, open access, replies, preprint, OpenAlex, OpenCitations and the
abstract lookup. A shortDOI that cannot be expanded is never sent to a source; each source
reports `unexpanded` as its reason, so the answer is "could not check", never "clean".
`fetchAbstract` throws for it; `fetchAbstracts` gives `invalid_doi` when no full DOI is behind it,
or `error` when doi.org gave no answer.

## Retraction

### `checkRetractionDetailed(doi, options?)` — preferred

`Promise<{ retraction: RetractionInfo; complete: boolean; sourcesUnavailable: RetractionSourceUnavailable[] }>`.
`complete` is `false` whenever a source did not answer.

### `checkRetraction(doi, options?)`

`Promise<RetractionInfo>` alone.

### `checkMultipleRetractions(dois, options?)`

`Promise<Map<doi, RetractionInfo>>`, 5 at a time with a 1 s pause. Read each `verdict`. All
DOIs share one `options.citing`; its Crossref record is fetched at most once per batch, and only
if something is flagged. From 0.11.0 a transient failure of that lookup (rate limit, timeout,
network, 5xx) is not kept: the next flagged reference asks again.

```ts
interface RetractionCheckOptions {
  creds?: MetadataCredentials;
  sources?: readonly RetractionSourceName[];   // default DEFAULT_RETRACTION_SOURCES = ['crossref']
  citing?: CitingPaperInput;                   // the citing paper, for `timing`
  checkReplacement?: boolean;                  // default true; see `replacement` below. `false` still reads the notices'
                                               // own records, for the verdict (0.12.0). Flagged works only:
                                               // the notices, Crossref Labs, cued note DOIs, and (0.11.0) when no
                                               // replacement DOI is named, one Crossref title search and at most
                                               // two PubMed (NCBI E-utilities) requests
}

interface CitingPaperInput {
  publishedDate?: string;   // YYYY | YYYY-MM | YYYY-MM-DD; wins over `doi`; unreadable -> RangeError
  doi?: string;             // its Crossref `published` (else `issued`) date is used
}

interface RetractionInfo {
  verdict: RetractionVerdict;      // 'clean' | 'flagged' | 'could_not_check' | 'disputed' (0.13.0) -- switch on this
  isRetracted: boolean;            // pulled from the literature (any RetractionUpdateType)
  retractionType?: RetractionUpdateType;
  checked: boolean;                // every consulted source answered, and at least one did
  sourcesChecked: RetractionAnswerSource[];   // 'crossref' | 'openretractions' | 'pubmed' (0.13.0)
  sourcesUnavailable: RetractionSourceUnavailable[];
  retractionDate?: string;         // YYYY[-MM[-DD]], zero-padded (before 0.4.0: "2019-10-8"); an unreadable source date as given
  retractionReason?: string;       // the notice label, or the type in words
  retractionNoticeUrl?: string;    // doi.org link to the notice; absent when the entry names the work itself
  originalPaperDOI?: string;
  source?: RetractionSourceName;   // the source that produced the answer
  timing?: RetractionTimingInfo;            // every flagged result; absent otherwise
  replacement?: RetractionReplacementInfo;  // every flagged result; absent otherwise
  withdrawnCorrections?: WithdrawnCorrection[];  // notices that only say a correction of this work was withdrawn (0.12.0)
  noticesNotRead?: string[];       // notices whose own record could not be read, and why (0.12.0)
  pubmedCheck?: PubmedRetractionCheck;  // what PubMed says, asked only when a withdrawn correction is all Crossref lists (0.13.0)
}

interface PubmedRetractionCheck {
  status: 'marked_retracted' | 'not_marked' | 'no_record' | 'could_not_check';
  pmid?: string;
  noticeDOI?: string;   // the notice PubMed names; often the withdrawn correction itself
  noticePMID?: string;
  detail?: string;      // why PubMed gave no answer
}

interface WithdrawnCorrection { noticeDOI: string; title: string; depositedAs: RetractionUpdateType; sources: string[] }

interface RetractionTimingInfo {
  timing: RetractionTiming;                 // 'before_citing' | 'after_citing' | 'unknown'
  retractionDate?: string;
  citingPublishedDate?: string;
  citingDateSource?: CitingDateSource;      // 'caller' | 'crossref'
  citingDateField?: 'published' | 'issued';
  unknownReason?: RetractionTimingUnknownReason;
  detail?: string;
}

interface RetractionReplacementInfo {
  status: RetractionReplacementStatus;        // 'replaced' | 'not_recorded' | 'unknown'
  replacementDOI?: string;
  evidence: RetractionReplacementEvidence[];  // every signal that said "replaced"
  unknownReason?: RetractionReplacementUnknownReason;
  detail?: string;                            // `unknown`: which lookup failed; `replaced` without a DOI (0.11.0): why none
}

interface CitingPublicationDate {           // from resolveCitingPublicationDate
  date?: string;
  source?: CitingDateSource;
  field?: 'published' | 'issued';
  unavailable?: { reason: RetractionUnavailableReason | 'no_date'; detail?: string };
}

interface RetractionSourceUnavailable {
  source: RetractionAnswerSource;
  reason: RetractionUnavailableReason;
  detail?: string;
}
```

- `RetractionSourceName`: `crossref`, `openretractions` (what a caller may ask for).
  `RetractionAnswerSource` (0.13.0): those, and `pubmed`, which is asked only about a possible dispute.
- `RetractionUpdateType`: `retraction`, `partial_retraction`, `removal`, `withdrawal`. When
  several are deposited the most severe is reported, and among entries of that type the
  earliest usable date. A notice date that is one of the work's own publication dates
  (`published`, `published-online`, `published-print`, `issued`) is not usable: it is the
  publisher stamping the article's date, so `retractionDate` comes from another entry or is
  absent. From 0.11.0 this covers every precision: the same day as a day-precise date; day 1 of a
  month-only date; January 1 of a year-only date; and, when the month is the finest date the work
  has, any day of that month on an entry naming no notice DOI of its own (an issue cover date such
  as 2020-01-15). A real notice on such a day loses its date (absent, never wrong). An
  OpenRetractions `retraction_date` is held to the same rule when Crossref's record is read. When the chosen entry names the work's own DOI, `retractionNoticeUrl` uses the one
  distinct notice DOI another entry of that type carries, else it is absent.
  From 0.11.0 an entry whose type is a recognised non-retraction type (`correction`, `erratum`,
  `corrigendum`, `expression_of_concern`, `addendum`, `clarification`, `new_version`,
  `new_edition`) is never read as a retraction by its label ("Correction to Retraction Policy");
  an unrecognised type is still read by its label (the real `retracion` deposit).
- Title markers (the fallback when no `updated-by` entry is one): `[Retracted]`, `(Retracted)`,
  `[Retracted Article]`; `Retracted:` / `Retracted –` / `Retracted - ` (an ASCII hyphen only
  followed by a space; "Retracted-article ..." is a word); `RETRACTED` in capitals when followed by
  the end, punctuation, a non-Latin script, `ARTICLE`/`CHAPTER`/`PAPER` or a word with a
  lower-case letter (an all-caps title ABOUT retraction, "RETRACTED PUBLICATIONS IN ...", is not a
  marker); the same for Removed and Withdrawn. From 0.11.0 **a retraction notice for another work
  is not flagged by its title**: a record whose `update-to` names another DOI with a
  retraction-like type, and not itself, is the notice (10.3892/ol.2018.7943 "[Retracted]
  Pediatric sarcomas (Review)" retracts 10.3892/ol.2017.7467; Hindawi notices are titled
  "Retracted: <original title>"). A notice that is itself retracted is still flagged by its own
  `updated-by`.
- `RetractionUnavailableReason`: `rate_limited`, `timeout`, `server_error` (a 5xx), `network`,
  `internal_error`, `not_indexed` (Crossref's own 404, `Resource not found.`: the DOI is not a Crossref work, which says
  nothing about retraction; any other 404 is `http_error`, 0.12.0), `http_error` and `malformed_response`. From 0.7.0 these name a
  non-answer as every other check does (before, all were `server_error`): a 200 that is not the
  source's answer is `malformed_response` (a Crossref 200 without a work record, `200 without
  a work record`; a record of another DOI; an OpenRetractions 200 without a JSON boolean
  `retracted`); any other status, and an OpenRetractions 404 that is not the API's own answer
  (`404 without a JSON body`; only the API's own JSON 404 means "not in this index"), is
  `http_error`. Before 0.7.0 a status such as 403 read as `network`. From 0.4.0 a Crossref 200
  whose record has no `DOI` is also no answer.
  `invalid_doi`: the input is not DOI-shaped, so nothing was asked (before 0.4.0 it read as a
  clean).
- `RetractionVerdict`: `flagged` (any source flags it), `clean` (every source asked answered and
  none flags it), `could_not_check` (no flag, and a source did not answer, none was asked, or the
  DOI is not DOI-shaped), `disputed` (0.13.0: every retraction entry Crossref lists only withdraws a
  correction of the work, and PubMed marks the work retracted; `isRetracted` stays `false`). Derived
  from `isRetracted`, `checked` and `pubmedCheck`, so it never disagrees with them.
- `RetractionTiming`: `before_citing` (already retracted when the citing paper was published),
  `after_citing` (retracted after the citing paper was published), `unknown`. Publication order
  only: it does not say what the citing authors knew.
  `RetractionTimingUnknownReason`: `no_citing_date` (no `citing` given), `citing_date_unavailable`
  (the citing DOI's lookup failed or its record has no date; `detail` says which),
  `no_retraction_date` (found only by a title marker, or the only notice date was the work's own
  publication day, which also drops a real same-day withdrawal's date), `unparseable_retraction_date`,
  `same_period` (the dates cannot be ordered at the precision recorded: `2019` vs `2019-10-08`,
  or the same day).
- `RetractionReplacementStatus`: `replaced`, `not_recorded` (every lookup answered and none
  says so) or `unknown` (none says so and a lookup failed or was turned off). **`not_recorded` is
  not "not replaced"**: Crossref Labs serves an empty Retraction Watch block for
  10.1093/carcin/bgs140, whose own title reads "RETRACTED AND REPLACED", and Crossref's
  `updated-by` entry is a plain `retraction` on every retract-and-replace case probed.
  From 0.11.0 Crossref Labs' silence counts only when Labs holds the Retraction Watch record:
  when Crossref's own `updated-by` names a Retraction Watch retraction (`source:
  "retraction-watch"`) and Labs has no Retraction Watch record for the work, the status is
  `unknown` / `source_incomplete` (measured 2026-12-19: 10.1093/carcin/bgs140 and
  10.1093/ecam/neq027, and 3 of 24 sampled Retraction Watch retractions, all recorded in 2026).
  Labs is still read because only it serves the Retraction Watch reason and notes.
- `RetractionReplacementEvidence`, cheapest first: `crossref_is_replaced_by` (Crossref
  `relation['is-replaced-by']` naming another DOI), `title_marker` (the work's own title starts
  "RETRACTED AND REPLACED" (or REPUBLISHED, "&" for "and"), bracketed or followed by a separator
  `:` `：` `–` `—`; from 0.11.0 an ASCII hyphen is no separator here ("Retracted and republished -
  how often?" is a title about retraction) and capitals without a separator are no marker either
  (owner decision 2026-12-19: 0 of 33 real markers used a hyphen; 23 capitals markers in 25,386
  Crossref works all had a separator); a sentence-case title about retraction is not a marker), `notice_title` (a retraction notice's title starts "Notice of
  Retraction and Replacement", "Retraction and Republication" (NEJM), "Retraction and
  Re-publication" or "Retraction and replacement of", the phrase ending there, in capitals too
  (from 0.11.0 a capitals title needs that ending as well); from 0.11.0 every
  distinct notice DOI of a retraction-like `updated-by` entry is read, not only the linked one, and
  a notice whose `update-to` names only other works is not evidence for this one), `retraction_watch_reason` (the Retraction Watch record served by Crossref Labs,
  `api.labs.crossref.org`, gives the reason "Retract and Replace", the whole value, so "Do not
  Retract and Replace" is not it; one unreadable record no longer hides a readable one; Crossref labels that block's
  keys unstable, so any unreadable shape is `unknown`, never `not_recorded`), and from 0.11.0
  `pubmed_reverse_link` (PubMed's own record links the reported `replacementDOI` to this work: the
  new record's `UpdateOf`, `RepublishedFrom` or `RetractedandRepublishedFrom` names it, or its
  `RepublishedIn` / `RetractedandRepublishedIn` names the new one; from 0.12.0 the new record may name the
  retraction notice instead, when Crossref deposits that notice as a retraction of this very work, as for
  10.1016/s0140-6736(17)32752-6). `replacementDOI`
  comes from `is-replaced-by`, or from a DOI in the Retraction Watch notes that Crossref confirms
  is a work, and only when it follows a replacement cue ("see instead", "replaced by",
  "republished", "replacement", also with an article word: "replaced by the article X", "the
  replacement is available at X"; not negated within its clause), is not the work, one of its
  notices (a `new_version` / `new_edition` entry may be named) or the notice Retraction Watch
  names (`target-doi`), is not itself a retraction notice, and is the one such work; a cued DOI
  whose lookup failed, or that is no Crossref work, blocks the choice (from 0.11.0 also a Crossref
  404: a DOI registered elsewhere, not registered, or a typo of the replacement; owner decision
  2026-12-19, no registration-agency call), and a publisher URL's
  article id is cut off only when the full form is answered "not a Crossref work". From 0.11.0 a
  note DOI is first read with the library's DOI cleaner (a `?key=value` query such as
  `?redirectedFrom=fulltext` is dropped), and each shorter form is tried only after a 404 for the
  one before: without a `#...` fragment (`#ref-CR1`), a page ending (`/full`, `/abstract`, `/pdf`),
  a bioRxiv/medRxiv version (`v1`, `v2`; 10.1101 only) and a publisher article id; a DOI that is
  registered as written (`10.82364/144/ssu/ref/meta/full`) is found as written. From 0.11.0, when
  no structured field and no cued note names a replacement (and no cue is left unresolved), the
  replacement is looked for: one Crossref title search proposes a work with the same title (the
  marker removed), in the same journal (an ISSN in common, else the same journal title), dated
  after the original, that is no notice and carries no marker; a single DOI the notes name without
  a cue ("see: <DOI>") is proposed too. A proposal is reported only when PubMed links it to the
  original (`pubmed_reverse_link`; one esearch and one efetch request to NCBI E-utilities). PubMed
  is asked for the original even with no proposal: its own RetractedandRepublishedIn / RepublishedIn
  link naming one DOI that is neither the work nor a notice is the replacement. A
  same-title work alone is never taken (10.1210/endrev/bnaf034 has the title of the retracted
  10.1210/endrev/bnaf001 and is linked to it only as a comment). When none is established and a
  lookup failed, a source was stale (Crossref Labs missing a Retraction Watch record Crossref
  names) or a cued DOI did not resolve, `status` stays `replaced` and `detail` says why
  (`replacement DOI not established: pubmed esearch: timeout`). Several distinct `is-replaced-by` DOIs give no `replacementDOI`. `updated-by` `new_version` is deliberately not read as a replacement:
  F1000Research 10.12688/f1000research.8114 v1 lists v2 and v3 as new versions, and both were
  retracted too.
- `RetractionReplacementUnknownReason`: `not_requested` (`checkReplacement: false`, or from
  0.11.0 Crossref not among `sources`, so no Crossref record was read; before, that read
  `lookup_failed`), `lookup_failed`, `malformed_response`, `source_incomplete` (0.11.0: Crossref
  Labs holds no Retraction Watch record although Crossref names one); `detail` names the lookup.
- OpenRetractions (opt-in): from 0.11.0 its positive answer no longer stops the cascade when
  Crossref is also among `sources`: Crossref is still asked, so `checked` / `complete` say whether
  it answered (before, `true` with Crossref never consulted) and the replacement lookup has a
  record. The verdict and fields stay OpenRetractions'. A `retraction_notice_url` that is the
  work's own DOI is dropped, and a non-string `reason` or URL is not bound.
- Cost: the replacement lookups run for FLAGGED references only: each distinct notice's Crossref record,
  the Crossref Labs record and, each cued DOI the notes name (at most a few requests per
  retracted reference; none for a clean one).

### Timing helpers

- `resolveCitingPublicationDate(citingDOI, creds?)` → `Promise<CitingPublicationDate>`: the citing
  paper's date from Crossref, resolved once and reusable across calls.
- `compareRetractionTiming(retractionDate, citing)` → `RetractionTimingInfo`: recompute timing
  from a stored `retractionDate` without a lookup. `citing` is a `CitingPublicationDate` or `null`.
- `describeRetractionTiming(timing, retractionType?)` → one plain sentence that keeps "already
  retracted when the citing paper was published" apart from "retracted later", using the type's own word
  (withdrawn, removed, partially retracted).

**A withdrawn correction is not a retraction of the article (0.12.0).** Publishers deposit
`WITHDRAWN: Corrigendum to <article>` as a `withdrawal` or `retraction` update naming the article, so
the article read as retracted (10.1016/j.toxrep.2021.04.002). For a work with such an entry the
notice's own record is read (one request per notice); when its title says a correction, erratum,
addendum or concern was withdrawn, that entry is set aside and named in `withdrawnCorrections`
(`{ noticeDOI, title, depositedAs, sources }`), also when Retraction Watch lists the same notice.
Any other notice, an entry naming the work itself, or a marker on the work's own title still
flags the work, and its date and link are then that notice's. A work that is itself a notice is left as deposited. A notice that cannot be
read is listed in `noticesNotRead` and its entry stands. Of the 46 articles this clears (all that
Crossref holds, 2026-12-22), PubMed holds 24: 23 are not marked retracted, and one is marked through
that same withdrawn correction (10.1016/j.jhazmat.2023.133313).

**When PubMed disagrees, the verdict is `disputed` (0.13.0).** For a work cleared this way, PubMed is
asked about it (one esearch request and, when PubMed holds the work, one efetch; no other unflagged work
costs any, and `checkReplacement: false` does not turn this off). `pubmedCheck.status`:
`marked_retracted` when PubMed's record of the work has the type "Retracted Publication" or a
retraction link (verdict `disputed`, `isRetracted: false`, no `timing` or `replacement`); `not_marked`;
`no_record` (PubMed does not hold the work, which says nothing); `could_not_check` (no answer: `pubmed`
is in `sourcesUnavailable`, `checked` is `false`, and the verdict is `could_not_check`). Say "sources
disagree" for `disputed`, not "retracted", and show the notice's title from `withdrawnCorrections`.
Measured on the same 46 articles (2026-12-22): 1 disputed, 23 not marked, 22 without a PubMed record.
Not looked for: a work PubMed marks retracted for which Crossref lists nothing at all, since that would
cost a PubMed request for every reference; it reads `clean`. A Retraction Watch entry naming the same
withdrawn correction is not a dispute: it shows in `withdrawnCorrections[].sources`.

Detection reads Crossref `updated-by`; `update-to` (which a retraction *notice* carries,
pointing at the paper it retracts) is deliberately not read as a retraction of the queried DOI.
A title beginning with a retraction or withdrawal marker is the fallback when `updated-by` is
empty.

## Expression of concern

### `checkReferenceForEOCDetailed(reference, creds?)` — preferred

```ts
interface EocReferenceResult {
  issues: ExpressionOfConcernIssue[];
  sourcesChecked: string[];            // 'CrossRef', 'PubMed'
  sourcesNotCovering: string[];        // answered, but hold no record of this DOI: nothing was checked there (0.12.0)
  sourcesUnavailable: EocSourceReport[];
  complete: boolean;                   // every source answered (one that holds no record did answer)
}

interface EocSourceReport { source: string; reason: EocUnavailableReason; detail?: string }
type EocUnavailableReason = 'rate_limited' | 'timeout' | 'server_error' | 'network' | 'malformed_response' | 'not_indexed'
  | 'http_error' | 'internal_error' | 'invalid_doi';
type EocSourceOutcome =
  | { status: 'clean' }
  | { status: 'not_covered' }          // the source holds no record of this DOI (0.12.0)
  | { status: 'issue'; issue: ExpressionOfConcernIssue }
  | { status: 'unavailable'; reason: EocUnavailableReason; detail?: string };
```

Sources: Crossref `updated-by` entries of type `expression_of_concern`, and Europe PMC's
`commentCorrectionList` (entries of type "Expression of concern in") for the record whose DOI
matches, from a `DOI:"..."` search with `resultType=core` (reported as `PubMed`). A 200 that
carries no work record (Crossref) or no result list (Europe PMC) is `malformed_response`, not
`clean`. A Crossref 404 (the DOI is not registered at Crossref) is `not_indexed` only when it is Crossref's own
`Resource not found.`; a gateway's route miss is `http_error` (0.12.0); a Europe PMC
search with no hit is `not_covered` (0.12.0; `clean` before): it holds the biomedical literature, and had no record of 29 of 48
real cited DOIs (2026-12-22), so `PubMed` is then named in `sourcesNotCovering`, not in `sourcesChecked`, and `complete` is not lowered. One concern found by both sources gives one issue per source. Before 0.3.0 neither
source could fire (see the CHANGELOG). A Crossref record of another DOI, or an `updated-by` that is not
a list, is `malformed_response`. The Europe PMC query escapes `"` and `\` in the DOI. (A third source,
`KnownList`, performed no lookup and always answered `clean`; it was removed in 0.5.0.) A reference with no DOI returns
`complete: true` with no sources. `creds` (0.7.0) sends the caller's contact address with the
Crossref and doi.org requests, as every other check does; before, these two checks always sent
the default address.

### `checkReferenceForEOC(reference, creds?)`

The findings only (`ExpressionOfConcernIssue[]`); cannot say whether any source answered.

### `getEocSeverityCounts(issues)`

`{ errors, warnings }`.

```ts
interface ExpressionOfConcernIssue {
  type: 'expression-of-concern';
  severity: 'warning' | 'error';
  code: string;             // EOC_DETECTED (Crossref), EOC_PUBMED (Europe PMC)
  description: string;
  location: string;
  suggestion?: string;
  affectedText?: string;
  metadata?: { doi?; journalName?; dateIssued?; withdrawn?; details?; source? };
}
```

`metadata.withdrawn` (0.12.0) is `true` when every notice Crossref names is itself titled as withdrawn
(`Withdrawn: Expression of Concern`, 10.1093/ecco-jcc/jjab227): the journal raised the concern and took it
back, and `description` says so. The notice's own Crossref record is read for this, one request per
notice (at most five), only for a work that has a concern; when one cannot be read, `details` says
`notice record not read: <doi>` and the concern stands as deposited.

`metadata.dateIssued` is the date of the expression-of-concern notice (Crossref: the earliest
`updated-by` date, ISO, e.g. `"2023-01-11"`); Europe PMC gives no notice date, so it is absent
for `EOC_PUBMED`. `metadata.details` names the notice (Crossref: `notice: <doi>; recorded by:
publisher, retraction-watch`; Europe PMC: `notice: MED <PMID of the notice>`). The Europe PMC request waits up to 15 s:
its `core` search, the only one carrying the corrections list, measured up to 10.8 s on a
record's first request.

## Replies and errata

### `checkReferenceForReplies(reference, creds?)`

`Promise<CitationRepliesIssue[]>` from one Crossref record: `updated-by` entries of type
`correction`, `erratum` or `corrigendum` (`HAS_ERRATA`; not `addendum`; `replyCount` the distinct notices other than the work's own DOI, none of them meaning no `HAS_ERRATA`, `replyDate` the earliest notice date as ISO
`YYYY-MM-DD`, `YYYY-MM` or `YYYY` (as precise as the notice gives; absent when undated), and `replyDOI` that same notice's DOI (from 0.7.0 both name the earliest notice by
`compareNoticeDays`, undated ones last; before, `replyDOI` was the first listed); a DOI listed
twice counts once, with its earliest date), and the relations `has-reply` (`HAS_AUTHOR_REPLY`), `has-comment`
(`HAS_COMMENTS`) and `is-reply-to` (`IS_RESPONSE`). Before 0.3.0 `HAS_ERRATA` and
`IS_RESPONSE` read relation types Crossref does not serve and never fired. `[]` for no DOI
and on a network failure: an empty list does not distinguish "none" from "could not check".
Prefer `checkReferenceForRepliesDetailed` wherever the result is shown to a user.

### `checkReferenceForRepliesDetailed(reference, creds?)` — preferred

`Promise<RepliesReferenceResult>`: `{ issues: CitationRepliesIssue[]; complete: boolean; unavailable?: { reason: RepliesUnavailableReason; detail? } }`.
`complete: false` means Crossref was not read, so empty `issues` is not an all-clear;
`unavailable.reason` is one of `not_indexed` (Crossref's own 404, `Resource not found.`; any other 404 is `http_error`), `rate_limited`, `server_error`,
`http_error` (any other status, such as 400 or 403), `timeout`, `network`, `malformed_response`, `internal_error` (a fault in this library, 0.7.0). No DOI gives `{ issues: [], complete: true }`.
The DOI checked is the one `resolveReferenceDoi(reference)` gives (above). `creds` (0.7.0) as for the
expression-of-concern check.

### `getRepliesSummary(issues)`

`{ totalIssues, errata, authorReplies, comments, responses }`.

```ts
interface CitationRepliesIssue {
  type: 'citation-replies';
  severity: 'info' | 'warning';
  code: string;
  description: string;
  location: string;
  suggestion?: string;
  metadata?: {
    doi?; replyType?: 'errata' | 'correction' | 'reply' | 'comment' | 'response';
    replyCount?; replyDOI?; replyDate?; source?;
  };
}
```

`replyType` is one of `errata`, `reply`, `comment`, `response` (`correction` was declared and
never produced; removed in 0.5.0). A Crossref record of another DOI, an `updated-by` that is not
a list, or a `relation` (or one of its lists) of the wrong shape is `malformed_response`.

## Preprints

### `checkReferenceForPreprintDetailed(reference)` — preferred

`Promise<PreprintReferenceResult>`: `{ issues, complete, unavailable? }`. `complete: false` when
Crossref gave no answer (429, 5xx, timeout, a 404 for a DOI Crossref does not hold (`not_indexed`; a 404 that is
not Crossref's own `Resource not found.` is `http_error`), a 200 that is not a record of this DOI) and no preprint link decided instead, or when the only DOI is an
unexpanded shortDOI (`10/abc`, `detail: 'shortDOI not expanded'`). A reference with nothing to
look up is `complete: true`.

### `checkReferenceForPreprint(reference)`

`Promise<PreprintIssue[]>`, the findings of the detailed check (`[]` also when it could not check). The DOIs it reads come from `preprintDois` (below). With a full
DOI of the author's: a known preprint server's prefix decides; else Crossref decides, so a
journal article whose citation mentions ssrn.com is not called a preprint; when Crossref
cannot answer (the DOI is not indexed there, as for DataCite and OSF DOIs; the request failed;
or a 200 came back without a work record), the `url` decides; the citation text does not.
Without one: the `url`, then a preprint link written into the `doi` field, then the citation
text, then the suggested DOI (its prefix, then Crossref). A reported `metadata.doi` is always a
full DOI, the one the decision was made on, and absent when a link or the text decided;
`location` is the evidence (the DOI, the link, or the start of the citation text). Known preprint
servers (`DOI_REGISTRANTS` rows with a `server`: SSRN, PsyArXiv and the other Center for Open
Science servers (OSF Preprints, SocArXiv, MetaArXiv, EdArXiv, …), bioRxiv/medRxiv, arXiv,
Preprints.org, Research Square, ChemRxiv, Cambridge Open Engage, Authorea, TechRxiv, engrXiv,
EarthArXiv, EcoEvoRxiv, SAGE's Advance, PeerJ Preprints), which names the server with no request, then reads the preprint's
Crossref record for the published version its `is-preprint-of` names (`metadata.publishedDOI`; a
record Crossref does not hold leaves it out; a failed read leaves the finding with
`complete: false`); otherwise Crossref: subtype `preprint`, or
`posted-content` with no subtype, gives `IS_PREPRINT`, with the published version from
`is-preprint-of` when deposited (other `posted-content` subtypes hold supplementary tables, blog
posts and conference abstracts, and are not preprints); a record of another type (a Copernicus
discussion paper is typed `journal-article`) whose `is-preprint-of` names another DOI gives
`IS_PREPRINT` when that DOI's `has-preprint` names it back (one more request; a self-reference is
nothing, and a published version that cannot be read leaves the answer undecided); and a non-empty `has-preprint` relation gives `HAS_PREPRINT_VERSION`.

| Export | Returns |
|---|---|
| `detectKnownPreprintFromDoi(doi)` | server name for a known preprint DOI prefix, or `null` |
| `preprintDois(reference)` | `{ authorDoi, suggestedDoi }`, each a full DOI (cleaned by `cleanDoiInput`, `DOI_SHAPE`) or `''`. `authorDoi`: `doi`, or, when that is not a full DOI (empty, "n/a", an unexpanded short DOI), the DOI in a resolver link in `url`. `suggestedDoi`: `suggested_doi`; the check reads it only when `authorDoi` is empty |
| `detectKnownPreprintFromText(text)` | server name for a known preprint URL in the text, or `null` |
| `getPreprintSummary(issues)` | `{ preprintCount, activePreprints, hasPreprints }` |

```ts
interface PreprintIssue {
  type: 'preprint-status';
  severity: 'info' | 'warning';
  code: string;
  description: string;
  location: string;
  suggestion?: string;
  metadata?: { doi?; preprintServer?; preprintDate?; publishedDOI?; source? }; // publishedDate removed in 0.12.0: it was never set (d-5214c7)
}
```

## Open access

### `checkReferenceForOpenAccessDetailed(reference, creds?)` — preferred

`Promise<OpenAccessReferenceResult>`: `{ issues, complete, unavailable? }`. `complete: false`
when Unpaywall gave no answer: its own 404 page (it does not know the DOI: `not_indexed`; from 0.7.0 any other 404, such as a proxy's or gateway's, is `http_error`), 429, 5xx,
timeout, or a 200 that is not its record of this DOI (`is_oa` not a boolean, another DOI).
The contact email sent is `getUnpaywallEmail(creds)`: `unpaywallEmail`, else `contactEmail`,
else `DEFAULT_POLITE_EMAIL`.

### `checkReferenceForOpenAccess(reference, creds?)`

`Promise<OpenAccessIssue[]>`: one `OA_AVAILABLE` issue when Unpaywall reports the DOI as open
access, else `[]` (also when it could not check: use the detailed form).

### `getOpenAccessSummary(issues)`

`{ openAccessCount, goldOA, hybridOA, greenOA, bronzeOA, unknownOA }`; `unknownOA` counts open papers
whose type Unpaywall did not report, so the five type counts sum to `openAccessCount`.

```ts
interface OpenAccessIssue {
  type: 'open-access';
  severity: 'info';
  code: string;
  description: string;
  location: string;
  suggestion?: string;
  metadata?: {
    doi?; openAccessStatus?: 'gold' | 'hybrid' | 'bronze' | 'green';
    url?; version?; license?; source?;
  };
}
```

`openAccessStatus` is Unpaywall's own `oa_status` (`gold`, `hybrid`, `bronze`, `green`); when
Unpaywall gives none it is absent and the description says "type not reported" (before v0.3.0
it was guessed: `gold` for an open-access journal, otherwise `green`, so bronze and hybrid papers
were reported as green). A closed paper gives no issue (`closed` was declared and never
produced; removed in 0.5.0).

## Citation counts

| Export | Returns |
|---|---|
| `getCitationCountDetailed(doi, creds?)` | `Promise<{ count, unconfirmed?, complete, unavailable? }>`. `unconfirmed: true` accompanies a count of 0 (0.12.0): OpenCitations answers 0 both for a work nobody cites and for a DOI it does not hold, invented ones included, so show it as "0, not confirmed"; `getCitingWorksDetailed` marks an empty list the same way. An empty list is OpenCitations' "no record" (`count: null, complete: true`); a 404 (its "no such route"), a 429, 5xx, timeout (20 s), a body with no whole-number count, or several records whose counts disagree is `complete: false` |
| `getCitationCount(doi, creds?)` | `Promise<number \| null>`, the count of the detailed lookup (`null` for "no record" and for "could not check" alike) |
| `getCitingWorksDetailed(doi, creds?)` | `Promise<{ works, unconfirmed?, complete, unavailable? }>`; an empty list is "none recorded", marked `unconfirmed: true` (0.12.0); a 404, a failure or a 200 that is not a list of records is `complete: false`. A row is kept when its `cited` names the DOI asked about: the whole field, or any DOI in it after splitting at spaces, `=>`, and a `;` or `,` before another DOI or tagged identifier (`doi:10.1/a,doi:10.1/b`, `omid:br/1,doi:10.1/a`; 0.6.0). Each work's `citing` and `cited` is its first DOI, cleaned (a `coci => ` prefix or `doi:` tag removed; 0.6.0), or the field trimmed when it holds none |
| `getCitingWorks(doi, creds?)` | `Promise<CitingWork[]>`; `[]` when none or when it could not check |
```ts
interface CitationCountLookup { count: number | null; complete: boolean; unavailable?: Unavailable }
interface CitingWorksLookup { works: CitingWork[]; complete: boolean; unavailable?: Unavailable }
```

| Export | Returns |
|---|---|
| `getOpenCitationsUserAgent(creds?)` | `referencecheck (mailto:<contactEmail or default>)`; before 0.5.0 a browser string was sent |

```ts
interface CitingWork {
  oci: string;          // Open Citation Identifier of the citation
  citing: string;       // citing work identifiers
  cited: string;        // cited work identifiers
  creation: string;     // date of the citing work
  timespan?: string;    // ISO 8601 duration between the two publications
  journal_sc?: string;  // journal self-citation flag
  author_sc?: string;   // author self-citation flag
}

interface CitationCountResult {   // declared shape; getCitationCount returns the bare number
  count: number;
  source: 'opencitations';
  updatedAt: string;
}
```

## Predatory-journal screening

A typical pipeline:

```ts
if (isValidReference(reference)) {
  const meta = await extractJournalMetadata(reference, true, creds);   // { journal?, issn?, publisher? }
  const bealls = meta.publisher ? checkBeallsList(meta.publisher) : false;
  const doaj = await checkDOAJ(meta.issn ?? '');   // no ISSN: { found: false, unavailable: true, reason: 'no_issn' }
  const heuristics = checkHeuristics(meta.journal ?? '', { heuristicSensitivity: 'medium' });
  const verdict = determineVerdict(bealls, doaj, heuristics, meta.publisher);
}
```

| Export | Does |
|---|---|
| `isValidReference(reference)` | `false` for text that is not a reference: under 20 characters, main-text openings (`In Study`, `Table 1`, `See`, `e.g.` …), fewer than 2 of {authors, year, title, source}, or over 500 characters with neither year nor source. Authors are read with a capital inside a surname (`McDonald`, `O'Brien`) or a lower-case particle (`van Dijk`, `de la Cruz`), and the year also as `(2019, March 3)`, `(in press)` or `(forthcoming)` (0.7.0), and a Vancouver reference is read too: authors `Smith J,` / `Smith JA.` and the year slot `Lancet. 2019;393:1` or `2019 Mar 3;393`, or a closing `, 2015.`, with a month range (`2019 Jan/Feb;27(1)`), a capitalised particle (`De Marchis GM`), IEEE authors (`A. Smith and B. Jones,`) after a bracketed list number (`[12] `, removed first), and a figure or table label with a letter (`Table A.`, `Figure S2`) as main text (0.8.0); physics authors (`A. Van Proeyen,`, `W.D. van Suijlekom,`, `G. ’t Hooft and`), a named collaboration (`FCC collaboration,`), a plain list number (`16. White H. ...`, removed first), a publisher's year (`(Wiley, New York, 1972)`), and, after an author section only, a written DOI or arXiv id in place of the year (0.12.0) |
| `extractJournalMetadata(reference, useOpenAlex?, creds?)` | `JournalMetadata`: one venue (journal, ISSN, publisher) from ONE source, the strongest that identifies it by a name or an ISSN: `doi_crossref_data` (its valid ISSNs; failing ones go to `issnRejected`), then (when `useOpenAlex`, default `true`, and Crossref did not give all three) the OpenAlex record of the DOI, then the reference text (`parsed_data.source`, or the name `raw_text` writes right before the volume and page, whatever the citation style, and none for a book, a chapter or a proceedings paper (0.12.0); a labelled ISSN; a publisher phrase). Another source adds a missing name or publisher only when it confirms that source (an ISSN in common, or the same name with every word counting, case, accents, punctuation, an opening or closing "The" and a closing "USA" aside) and contradicts neither it nor what was added (ISSNs with none in common, or, with no ISSN in common, a different name: an ISSN in common outweighs an abbreviated name); confirmation is checked against the first source alone. A confirming OpenAlex record adds its ISSNs when it is asked (a deposit may list only the print edition; with a Crossref name, ISSN and publisher it is not asked, so a text ISSN of the other edition is then listed in `issnTextRejected`); the text adds ISSNs only to a venue that has none. A publisher from a Crossref or OpenAlex record that names no journal completes a venue the other one names (both describe this DOI). So the fields returned describe one journal as far as a shared ISSN or an equal name can tell; journals that share a title and give no ISSN or publisher cannot be told apart (0.7.0; before, each field was filled on its own, so one journal's ISSN could sit beside another's name or publisher). The name from the text is compared with Crossref's, never replaced by it. The ISSN is the first the text gives that the venue lists, else the venue's first. With nothing naming a venue, a publisher alone is kept (Crossref's, then OpenAlex's, then the text's). Text ISSNs are read only labelled as one: `ISSN`, `ISSNs`, `eISSN`, `pISSN`, `ISSN-L`, `ISSN (Online):`, `ISSN ( print )`, `ISSN print`, `ISSN: print`, `ISSN No.`, `ISSN number:`, `ISSN =`, `ISSN –`, `ISSN (1932-6203)`, `ISSN19326203`, with or without the hyphen, and a list after the label whose items carry an edition word or follow a plural label (`ISSN 1932-6203 (print), 1932-6211 (online)`, `ISSNs 1932-6203 and 1932-6211`); the label is a word of its own (`préISSN`, `foo_ISSN` are none), a parenthetical after it is only an edition word, and a number running on (`1004-1028-5`, any dash) is not read. An unlabelled number of that shape cannot be told from a page range such as `1004-1028`; it, and every labelled ISSN not among the ISSNs retained for the venue (a deposit may list only the print edition), goes to `issnTextRejected` (one the venue lists does not, wherever it stood, such as inside an old Elsevier DOI). Last, OpenAlex by journal name, only to fill a missing publisher for an ISSN already held (and only when the DOI's record named no venue): the hit must list one of the ISSNs held (of several, the first naming a publisher), and only the top 5 results are read. A text publisher is read from `Published by X`, a `Publisher: X` label or a copyright line; a notice title such as `Publisher Correction: ...` is not read as one. It never supplies an ISSN or a name, since journals share and vary names (0.7.0: a reference with no DOI and no ISSN gets no ISSN, so `checkDOAJ` answers `no_issn` rather than checking a guessed journal). 200 ms pause after each OpenAlex call |
| `loadBeallsList()` | the bundled `BeallsList` (cached after the first read) |
| `checkBeallsList(publisher)` | `true` when the publisher name matches a listed publisher (word-sequence match, not raw substring; a single generic word does not match) |
| `isKnownLegitimate(publisher)` | `true` for a publisher on the bundled legitimate list |
| `checkDOAJ(issn, creds?)` | `Promise<DOAJResult>` from the DOAJ journal search by the hyphenated ISSN (`normalizeIssn`; before 0.3.0 the hyphen was stripped and DOAJ found nothing). `{ found: false }` for no hit; `{ found: false, unavailable: true, reason: 'no_issn' }` for an empty ISSN (0.7.0: DOAJ not asked, so the verdict says it could not be checked); `{ found: false, unavailable: true, reason: 'invalid_issn' }` for a non-ISSN (DOAJ not asked); `{ found: false, unavailable: true, reason }` when DOAJ failed or sent no result list, which means "could not check", not "not listed" |
| `searchOpenAlexByJournalName(journalName, creds?, issns?)` | best OpenAlex journal source by name (names under 3 characters are not searched). With `issns`, the journal among the results listing one of them, whatever its name, else `{ found: false }`. Without, a hit with the very same name (case, accents, punctuation, an opening or closing "The", a closing "USA" and "&amp;" aside) before one a looser key equates, and `{ found: false, ambiguous: true }` when two journals of that name share no ISSN. `{ found: false, unavailable: true, reason }` when OpenAlex failed or sent no result list: "could not check", not "not in OpenAlex"; a 404 from the search route is `http_error`, never `not_indexed` (0.12.0) |
| `resolveOpenAlexByDOI(doi, creds?)` | the OpenAlex venue of the work with this DOI: the primary location's source, else the first location's source that is a venue (type `journal`, `conference`, `book series` or none, with a name, ISSN, id or host to read, so an empty source does not hide a later one; 0.7.0: a repository or ebook platform is where a copy sits, not the journal); `issns` lists every valid ISSN of it. OpenAlex's own 404 for the DOI asked about (JSON, message `Work doi:<doi> not found`, measured again 2026-12-21), or no venue among the locations, is `{ found: false }`; any other 404 (a gateway's, one naming another DOI, an HTML page) is unavailable; a failure or a record of another DOI is `{ found: false, unavailable: true, reason }` |
| `checkHeuristics(journalName, config)` | name keyword indicators from the bundled list, in 5 categories |
| `determineVerdict(beallsResult, doajResult, heuristicsResult, publisher?)` | the combined `VerificationResult` |

`determineVerdict` rules, in order: a known legitimate publisher → `legitimate` (0.95). On
Beall's List → `predatory` (0.9). In DOAJ → `legitimate` (0.85), or `unknown` (0.5) if it is
also on Beall's List. Heuristics flagging → lowers a legitimate verdict's confidence (to at
least 0.6), raises a predatory one (at most 0.95), or on their own give `predatory` with the
heuristic confidence. Otherwise `unknown`.

The confidence numbers are fixed ranks for the kind of evidence, not measured probabilities: no
set of journals with an agreed verdict exists to calibrate them against. A verdict is about the one
venue `extractJournalMetadata` returns. When its `venueSource` is `text`, or `venueConflicts` is
present, the venue itself is unsure: say so, or give no verdict.

`checkHeuristics` sensitivity: `high` flags on any indicator; `medium` (default) on 2+ or
`guaranteed_acceptance`; `low` on 3+ or `guaranteed_acceptance`. Confidence is
`0.25 × indicators` (at most 1), scaled down when not flagged.

```ts
interface BeallsList {
  lastUpdated: string;              // '2017-01-15'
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

type VenueSource = 'crossref' | 'openalex' | 'text';

interface VenueConflict {          // a source that names another venue than the one returned (0.12.0)
  source: VenueSource;
  reason: 'no_issn_in_common' | 'another_name';   // no_issn_in_common can be one journal's print and online editions deposited apart
  journal?: string;                // what that source names
  issns: string[];
}

interface JournalMetadata {
  venueSource?: VenueSource;       // whose journal every field below describes; 'text' = read from the reference alone, no record confirmed it (0.12.0)
  venueConflicts?: VenueConflict[]; // the sources that name another venue; a short form of the same name ("J Exp Psychol Gen") is not one (0.12.0)
  journal?: string; issn?: string; issnRejected?: string[]; publisher?: string;
  issnTextRejected?: string[];     // ISSN-shaped text not taken as its ISSN: an unlabelled number, a failing check digit, a labelled ISSN not among the ISSNs retained for this extraction (a print-only record does not list the online edition)
  venuePassedOver?: string[];      // evidence not used, by name: "text: no ISSN in common" (relative to the ISSNs retained for this extraction, not every ISSN the journal has: a record listing only the print edition), "text: another name", "text: does not confirm the journal", "openalex doi record: ...", "openalex name search: none of the top 5 results lists these ISSNs" (the search reads 5 results), "text: over 20 ISSN labels", "text: over 10 ISSNs in a list" (0.7.0)
  lookupsUnavailable?: string[];   // OpenAlex lookups that could not be answered ("doi: rate_limited: 429")
}

interface DOAJResult { found: boolean; unavailable?: boolean; reason?: string; journalTitle?; publisher?; issn?; eissn?; url? }

interface OpenAlexResult { found: boolean; unavailable?: boolean; reason?: string; journalTitle?; publisher?; issn?; eissn?; issns?; ambiguous?; locationsPassedOver?; url?; openalexId? }   // issns: every valid ISSN, once each; ambiguous: the name search found journals of that name with no ISSN in common and took none; locationsPassedOver: locations of the work skipped before the journal, or all of them when none is one (a repository, an ebook platform, nothing readable), each counted once (0.7.0)

interface OpenAlexSource {        // one raw OpenAlex source record
  id: string; display_name: string; issn_l?; issn?: string[];
  host_organization_name?; homepage_url?; type?; is_oa?; is_in_doaj?;
}

interface HeuristicsResult { isPredatory: boolean; confidence: number; indicators: string[]; details: string[] }

interface VerificationResult {
  status: 'legitimate' | 'predatory' | 'unknown';
  source: 'bealls_list' | 'doaj' | 'heuristics' | 'combined' | 'known_legitimate'; // the allowlist, since 0.5.0
  confidence: number;
  isPredatory: boolean;
  reasoning: string;
  sources: string[];               // 'known_legitimate', 'bealls_list', 'doaj', 'heuristics'
  details: { beallsCheck?: boolean; doajCheck?: DOAJResult; heuristicsCheck?: HeuristicsResult };
}

interface PluginConfig {
  heuristicSensitivity?: 'low' | 'medium' | 'high';   // read by checkHeuristics
  useBeallsList?: boolean;   // declared; not read by any function
  useDOAJ?: boolean;         // declared; not read by any function
  useHeuristics?: boolean;   // declared; not read by any function
  useOpenAlex?: boolean;     // declared; not read (extractJournalMetadata takes its own useOpenAlex argument)
  cacheExpiry?: number;      // declared; not read by any function
}
```

## Deduplication

All local; no network.

| Export | Returns |
|---|---|
| `calculateSimilarity(ref1, ref2, config)` | 1 when both references carry the same well-formed DOI (`doiRelation` is `'same'`); otherwise `authorWeighting × authors + titleWeighting × title + (1 − both) × year`, from `normalized_authors`, `normalized_title`, `normalized_year`, capped just under `config.threshold` (0.85 when not set) when both carry different well-formed DOIs (`'different'`), so the pair alone does not merge a preprint and its published version, or Part I and Part II with their own DOIs. The same cap applies (0.9.0) when the two `normalized_title`s name different parts of a series ("Part I"/"Part II", "Part 1"/"Part 2", "Part A"/"Part B"; "Part XII"/"Part 12" are one part; a letter part and a numbered part are two; the part word may also be German `Teil`, French `Partie`, Spanish/Italian/Portuguese `Parte`, Dutch `Deel`, Norwegian/Swedish/Danish `Del`, Polish `Część` or Russian `Часть`), or when one is a notice and the other is not (`isNoticeTitle`, or, for a title whose punctuation was stripped, a notice word such as `corrigendum`, `erratum to`, `retraction notice to` or `expression of concern`, or one of the non-English notice names below, followed by exactly the other title). A caller that compares with a lower threshold than the config's can still join them. DOIs compare after `cleanDoiInput`, lower-cased, without a query or fragment, a page ending (`PAGE_ENDING`: `/full`, `/fulltext`, `/pdf`, `/epdf`, `/abstract`, `.pdf`; `/fulltext` and `.pdf` from 0.6.0) or a trailing slash, or a version ending under a registrant with a `version` rule in `DOI_REGISTRANTS` (`doiWithoutVersion`; under any other prefix `.v1` and `.v2` are two works). Only `doi` is compared, or, when `doi` is empty, a doi.org or dx.doi.org link in `url` (0.9.0; a publisher page in `url` is not read), never `suggested_doi`: a suggestion is a DOI the tool proposed, and a wrong one must not force two references into one. **Owner decision (round 11): versions of one preprint are one work**; a preprint and its published version (different DOIs) stay two. **Owner decision (round 11): the same DOI on contradicting metadata is not forced to 1** (`'same-contradicted'`, below): the weighted score decides |
| `compareAuthors(authors1, authors2)` | 0–1, symmetric; each argument a string or a string array, split with `splitAuthorList`, each name read by `parseName`; the best-scoring match per author, averaged both ways; 0.5 when both are empty, 0 when one is. Two names score by level: **1** identical after folding, or the same surname with compatible given names (initials agreeing with each other or with full names: `Smith, J. A.` = `J. A. Smith` = `Smith JA` = `Smith, John A.`) or none on either side; **0.75** the same surname with a given name on one side only (`Smith` vs `Smith, K.`), a name in no shown order of which one reading is compatible (`Wang Wei` vs `Wei, W.`; `John Smith` vs `Smith, J.`), or a near surname (both at least five letters, similarity at least 0.85, given names not conflicting: `Papadopoulos`/`Papadopoulou`); **1** also (owner decision 2026-12-18, the DOI matcher's reading) one word of a surname of two words or more with compatible given names on both sides (`García D.` vs `García Dauder, D.`, `Ruiz, M.` vs `Hernández Ruiz, M.`, `López, M.` vs `López de la Torre, M.`; so two different people sharing a first surname and an initial, `García, G.` and `García Márquez, G.`, also score 1; a surname joined by a hyphen or a slash counts the same way, as the DOI matcher reads it (`Andrews, J.` vs `Andrews-Hanna, J.`: 1); a particle is not such a word, and a missing or conflicting given name keeps them apart: `Ruiz, M.` vs `Hernández Ruiz, K.`); **0.5** the same surname with conflicting given names (`Smith, J.` vs `Smith, K.`; `John Smith` vs `Jane Smith`), never merged at the README weights; **0** otherwise (`Li` vs `Lu`). Surnames compare with spaces removed and also without leading particles (`van der Berg` = `Berg`); a Cyrillic or Greek surname and a Latin one compare by loose romanisation, a feminine ending not counted (`Иванов` = `Ivanova`). Two keys that differ only by one letter added at the end (`obrien` / `obrienz`, `wangli` / `wanglin`) are not near surnames, and a reading with equal surnames wins over a near-surname reading, so given names one letter apart (`Maria Garcia` / `Mario Garcia`, `Wang Li` / `Wang Lin`, `John Smith` / `Jon Smith`) are the same surname with conflicting given names, 0.5. Name particles include `d`, so `d angelo n` is surname `d angelo` (an apostrophe folded to a space); a separate `d` before one word alone is an initial (`D Smith` = `Smith, D.`: 1, from 0.10.0), and the folded `d angelo` also has its particle reading, at most 0.75. `Smith John A.` (capitalised given words before period-marked initials) is surname Smith, initials JA; from 0.10.0 such a name (`Garcia Marquez G.`) also has a reading with the two words as surname, scored at most 0.75 (`Garcia Marquez G.` vs `Garcia Marquez, Gabriel`: 0.75, was 0). A known two-word surname with initials and no comma (`Garcia Marquez G`) also has a reading with the first word as surname, scored at most 0.75. From 0.12.0 a name ending in four capitals after a written-out word (`Gioia SMCL`, `Kerr AAFS`) also has a reading with them as initials, scored at most 0.75 (`Gioia SMCL` vs `Gioia, Simone M. C. L.`: 0.75, was 0.5; `Walter van BEEK` keeps its surname reading). The Cyrillic/Greek comparison needs the vowels too from 0.10.0 (`Мартин, А.` vs `Morton, A.`: 0, was 1). **Owner decision (round 11): a list that names only the first author or authors merges with the full list.** When one list is a prefix of the other (after dropping `et al.`) and every positional pair scores at least 0.75, the score is the mean of those pairs, and `compareAuthors` returns the larger of that and the symmetric average (`["Parkevich, E. V.", "et al."]` vs the three-author list: 1; `["Medvedev, M. A."]`, the third author alone: 0.67) |
| `compareTitle(title1, title2)` | `1 − Levenshtein distance / longer length` after `foldForMatch` (non-Latin titles compared, not emptied); 0.5 when both are empty; two titles made only of symbols (`???`) score 1 when identical, else 0 |
| `compareYear(year1, year2)` | every year each value gives (each standalone 4-digit number, plus the number `parseInt` reads: `"(2019)"`, `"c. 1984"` and `"1781/1998"` give their years) compared as sets: 1 when two years are equal, 0.5 one year apart, 0 otherwise; 0.5 when neither gives a year (empty, `"in press"`, `"n.d."`), 0 when only one does. No pair scores lower than under the 0.2.x rule (0.8.0) |
| `normalizeAuthorName(name)` | `foldForMatch(name)`: `"Smith, J."` → `"smith j"`, `"Müller"` → `"muller"` |
| `scoreMetadataCompleteness(ref)` | 0–1 weighted presence of title, authors, year, DOI, source, volume, pages |
| `findDuplicateGroups(pairs, diagnostics?)` | `DuplicateGroup[]` by transitive closure (A=B and B=C gives one group); a pair whose references carry two different well-formed DOIs (`doiRelation` `'different'`) is dropped first, and when a `DuplicateGroupingDiagnostics` object is passed its `droppedDifferentDoi` is set to the number dropped. Pairs are then joined from the highest `similarity` down (ties in the order given); from 0.9.0 a pair is left out when joining it would put two works in one group: two different DOIs, two different parts, or a notice and its paper, as `calculateSimilarity` reads them. A reference without a DOI close to both joins the side it is more similar to. `notJoined` counts the pairs left out. Before 0.9.0 such a reference joined both sides into one group |
| `doiRelation(ref1, ref2)` | `DoiRelation`: `'same'` both carry the same DOI (compared as in `calculateSimilarity`) and their metadata does not contradict it; `'same-contradicted'` the same DOI, both references carry authors and titles in one script, and the author score (`compareAuthors`) and the title-word share (the share of the shorter title's words of three or more letters found in the other title) are both below `SAME_DOI_CONTRADICTION`; `'different'` both carry a DOI and they differ; `null` at least one carries no well-formed DOI, or a shortDOI (`10/abc`) meets anything but the same shortDOI: a shortDOI is an alias of a full DOI not known without asking doi.org, so it is neither the same as nor different from another DOI (two references with one shortDOI are `'same'`, 0.6.0; before, `null`). The title side is the word share, not `compareTitle`: on the labelled set two unrelated titles scored 0.31 and 0.37 by edit distance. A same-DOI pair with another title but matching authors stays `'same'` |
| `SAME_DOI_CONTRADICTION` | 0.3, the cut-off `doiRelation` uses (owner default, round 11) |
| `selectBestReference(refs)` | the most complete reference; throws on an empty array |

```ts
interface DeduplicationConfig {
  threshold: number;        // the caller's merge cut-off; calculateSimilarity also caps different-DOI pairs just under it
  authorWeighting: number;
  titleWeighting: number;
}

interface DuplicatePair { ref1: ReferenceInput; ref2: ReferenceInput; similarity: number }

interface DuplicateGroup { references: ReferenceInput[]; bestReference: ReferenceInput; averageSimilarity: number }

interface DuplicateGroupingDiagnostics { droppedDifferentDoi: number; notJoined?: number } // filled by findDuplicateGroups; notJoined from 0.9.0, always set when passed

type DoiRelation = 'same' | 'same-contradicted' | 'different' | null;

// Report shapes for a caller that builds its own duplicate report; no function returns them.
interface DeduplicationIssue {
  severity: 'warning';
  type: 'duplicate-reference';
  description: string;
  references: { id; title; authors; year: number | null; metadata_completeness: number }[];
  similarity: number;
  suggestion: string;
}

interface DeduplicationResults {
  success: boolean;
  issues: DeduplicationIssue[];
  summary: { totalReferences; duplicatePairs; duplicateGroups; referencesAffected };
  error?: { code: string; message: string };
}
```

## Abstracts

Abstract lookup by DOI, for claim checks that compare a citing sentence with the cited
source's abstract. The library fetches and caches; it never judges.

### `fetchAbstract(doi, options?)`

Tries the sources in `ABSTRACT_SOURCES` order — `crossref` (publisher-deposited JATS),
`openalex` (rebuilt from `abstract_inverted_index` by `invertedIndexToText`),
`semanticscholar`, `europepmc` — and stops at the first that yields at least
`MIN_ABSTRACT_CHARS` (200) characters. Throws only when `doi` is not a DOI after
`normalizeAbstractDoi` (lower-cased, `https://doi.org/` and `doi:` prefixes removed).

`FetchAbstractOptions`:

| Field | Meaning |
|---|---|
| `credentials` | `MetadataCredentials`; `crossrefEmail` / `openAlexEmail` for the polite pools, `semanticScholarApiKey` sent as `x-api-key` |
| `cache` | an `AbstractCache` (`get(doi)`, `set(doi, result)`), keyed by normalised DOI; `MemoryAbstractCache` is the in-process default |
| `sources` | the sources to try, in order (default `ABSTRACT_SOURCES`, with `semanticscholar` skipped unless `semanticScholarApiKey` is set: its keyless pool answers HTTP 429 so often that a miss would read as `error`) |
| `httpGet` | a `JsonGet` — `(url, headers) => Promise<json \| null>`, `null` meaning 404; default `axiosJsonGet` |
| `now` | clock for `retrievedAt` and cache age |
| `notFoundMaxAgeDays` | a cached `not_found` older than this is looked up again (default 30); a cached `found` does not expire |

Returns an `AbstractResult`:

```ts
interface AbstractResult {
  doi: string;                 // normalised
  status: AbstractStatus;      // 'found' | 'not_found' | 'error'
  abstract: string | null;     // markup removed by cleanAbstractMarkup
  source: AbstractSource | null;
  title: string | null;
  year: number | null;
  attempts: AbstractAttempt[]; // one per source tried: { source, outcome, detail? }
  sourcesTried: AbstractSource[]; // the sources this lookup consulted
  shortAbstract: string | null;   // longest text under MIN_ABSTRACT_CHARS seen, when nothing longer was found
  retrievedAt: string;         // ISO timestamp
}
```

`AbstractAttempt.outcome` is `found`, `absent` (the source answered without an abstract;
`detail: 'no record'` when it has no record of the DOI at all), `too_short` (under
`MIN_ABSTRACT_CHARS`; the text is kept as `shortAbstract`) or `error` (the request failed, or the
source answered 200 with an empty body or a body of an unexpected shape, such as an HTML block
page, or a record for ANOTHER DOI). A record is accepted only when it is the requested DOI: Crossref
`message.DOI`, OpenAlex `doi`, Semantic Scholar `externalIds.DOI` and Europe PMC `doi` are each
checked with `sameDoi`. An OpenAlex index with a gap or a reused position is an `error`, never a
reconstructed text. When a field holds several abstracts (translations), the English one, else the
first, is used.

**`not_found` and `error` are different facts.** `not_found` means every source answered and
none had a usable abstract. `error` means none had one *and* at least one source failed, so the
abstract may exist. Only `found` and `not_found` are written to the cache; an `error` is retried
on the next lookup. A cached `not_found` answers only a lookup that asks no more sources than
its `sourcesTried` (a `crossref`-only miss is not reused by a full cascade) and only while it is
younger than `notFoundMaxAgeDays`; a cached `found` answers a lookup that allows its `source`.
`MemoryAbstractCache` copies results in and out, so mutating a returned result changes nothing
cached. An empty `sources` list is refused.

### `fetchAbstracts(dois, options?)`

Sequential lookup of many DOIs (polite to free APIs); each distinct normalised DOI is fetched
once. Returns a `Map` from normalised DOI to `AbstractResult`; an input that is not a DOI is kept
under its original text with status `invalid_doi` (never dropped).

### Helpers

- `cleanAbstractMarkup(raw)` — strips JATS/HTML tags (and a JATS title), decodes entities, drops
  a leading "Abstract"/"Summary" heading.
- `invertedIndexToText(index)` — rebuilds text from an OpenAlex inverted `index`.
- `normalizeAbstractDoi(doi)` — the DOI key used by the cache (`cleanDoiInput`, lower-cased), or `null` when it is not `DOI_SHAPE` (`10.` + 3–9 digits + `/` + suffix).
- `sameDoi(a, b)` — whether two DOI strings name the same work, by `doiIdentityKey`: ASCII case is ignored, and a repeated slash right after the prefix is equivalent (`10.1037//0882-…` is `10.1037/0882-…`); a doubled slash inside the suffix is another DOI. Every source's record must pass it against the requested DOI, or the attempt is an `error`.
- `axiosJsonGet` — the default `JsonGet`.

## Issue codes

| Code | Severity | From | Meaning |
|---|---|---|---|
| `IS_PREPRINT` | warning | `checkReferenceForPreprint` | the cited work is a preprint (known server, or a Crossref record of subtype `preprint`, or `posted-content` with no subtype) |
| `HAS_PREPRINT_VERSION` | info | `checkReferenceForPreprint` | the cited work has a preprint version |
| `OA_AVAILABLE` | info | `checkReferenceForOpenAccess` | Unpaywall lists an open-access copy |
| `EOC_DETECTED` | warning | expression-of-concern checks | Crossref records an expression of concern |
| `EOC_PUBMED` | warning | expression-of-concern checks | Europe PMC lists an expression of concern |
| `HAS_ERRATA` | warning | `checkReferenceForReplies` | an erratum or correction exists |
| `HAS_AUTHOR_REPLY` | info | `checkReferenceForReplies` | an author reply exists |
| `HAS_COMMENTS` | info | `checkReferenceForReplies` | published comments exist |
| `IS_RESPONSE` | info | `checkReferenceForReplies` | the cited work is itself a response to another |
