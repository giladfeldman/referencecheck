# referencecheck

Reference-integrity checks for academic papers, in TypeScript. Given the references of a
manuscript, referencecheck asks public scholarly databases what is known about each one:

| Check | Question | Source |
|---|---|---|
| DOI validation | Does this DOI exist? Which DOI does this reference text belong to? | Crossref, doi.org |
| Retraction | Has the work been retracted, partially retracted, removed or withdrawn? | Crossref `updated-by` (which relays Retraction Watch data); OpenRetractions opt-in |
| Expression of concern | Has a journal published an expression of concern about it? | Crossref, Europe PMC |
| Replies and errata | Is there an erratum, an author reply, a comment, or is this itself a response? | Crossref relations |
| Preprint status | Is this a preprint rather than the published version, or does it have one? | DOI prefixes, URLs, Crossref |
| Open access | Is there a free, legal copy? | Unpaywall |
| Citation count | How often has it been cited, and by what? | OpenCitations |
| Predatory journal screening | Is the journal or publisher on Beall's List, in DOAJ, or does its name show predatory markers? | bundled Beall's List snapshot, DOAJ, OpenAlex, name heuristics |
| Duplicate references | Does the list cite the same work twice? | local fuzzy matching (no network) |
| DOI shape | Is this string shaped like a DOI or a shortDOI, and what does a shortDOI expand to? | local; doi.org for expansion |

Everything is plain functions: no database, no framework, no plugin lifecycle. Contact
addresses for the services' polite pools are passed in as parameters (`MetadataCredentials`).

referencecheck was extracted from the Scimeto manuscript-checking platform so that the
community can inspect, validate and reuse it. Accuracy work is ongoing and every release is
described, with its measurement, in [CHANGELOG.md](./CHANGELOG.md).

**Contents:** [Method](#method) · [Install](#install) · [Quickstart](#quickstart) ·
[API overview](#api-overview) · [Reading the results](#reading-the-results) ·
[Configuration](#configuration) · [Limitations](#limitations-and-failure-modes) ·
[Maintainer scripts](#maintainer-scripts) · [How to cite](#how-to-cite) ·
[Contributing](#contributing) · [License](#license) · full reference in
[docs/API.md](./docs/API.md)

## Method

referencecheck does not judge papers itself; it reports what authoritative registries have
recorded, and says when it could not find out.

- **Retractions** come from Crossref's `updated-by` relations. Publishers deposit retraction,
  partial-retraction, removal and withdrawal notices there, and Crossref relays the Retraction
  Watch database into the same field (entries carry `source: "retraction-watch"`). A title
  marker such as `RETRACTED:` is a fallback for works whose `updated-by` is empty. OpenRetractions
  is implemented but off by default because its host stopped resolving (see
  [CHANGELOG 0.1.4](./CHANGELOG.md)).
- **Open access** status comes from Unpaywall, described in Piwowar et al. (2018),
  https://doi.org/10.7717/peerj.4375.
- **Citation counts and citing works** come from the OpenCitations Index, described in
  Peroni & Shotton (2020), https://doi.org/10.1162/qss_a_00023.
- **Journal metadata** falls back to OpenAlex, described in Priem, Piwowar & Orr (2022),
  https://doi.org/10.48550/arXiv.2205.01833.
- **Predatory-journal screening** combines four signals: the bundled snapshot of Beall's List
  (102 publishers, last maintained January 2017), a list of 30 known legitimate publishers,
  the Directory of Open Access Journals (DOAJ), and keyword heuristics on the journal name.
  The list is a historical snapshot; treat a hit as a prompt to look, not a verdict.
- **Duplicate detection** is a weighted similarity of normalised authors, title (Levenshtein
  distance) and year, grouped by transitive closure that never puts two works in one group.

Every network check distinguishes **"checked, nothing found"** from **"could not check"** where
its return type allows it: `checkRetractionDetailed` and `checkReferenceForEOCDetailed` return
`complete: false` and name the sources that did not answer. Use those in anything a person
reads.

## Install

referencecheck is distributed as a **git-tag dependency**, not through the npm registry. Pin a
tag:

```jsonc
// package.json
"dependencies": {
  "referencecheck": "github:giladfeldman/referencecheck#v0.13.0"
}
```

or from the command line:

```bash
npm install github:giladfeldman/referencecheck#v0.13.0
```

npm clones the repository and runs the `prepare` script, which compiles `dist/` and copies the
bundled Beall's List data into it, so a tag pin installs a working build with no registry
involved. Always pin an explicit tag: a bare `github:giladfeldman/referencecheck` floats on the
default branch. The `files` field in `package.json` is kept ready for a possible future
registry publish and has no effect on the git-tag install.

Requirements: Node.js 18 or later; ES modules only (`"type": "module"`). Runtime dependencies:
`axios` and `fastest-levenshtein`. The package root and the files under `referencecheck/dist/*`
are exported; import from the root.

## Quickstart

Save a block as `quickstart.mjs` in a project where referencecheck is installed and run
`node quickstart.mjs`. The first block needs no network:

```js
import {
  isMalformedDoi, isShortFormDoi, detectKnownPreprintFromDoi,
  calculateSimilarity, findDuplicateGroups,
  checkBeallsList, checkHeuristics, determineVerdict, loadBeallsList,
} from 'referencecheck';

// DOI shape (local)
console.log(isMalformedDoi('10.1037/'), isMalformedDoi('10.1037/xge0000123'), isShortFormDoi('10/gt3vmw'));
console.log(detectKnownPreprintFromDoi('10.31234/osf.io/abcde'));

// Duplicate references (invented records)
const a = { id: 'a', raw_text: 'Alder, J. (2019). Example effects. Journal of Examples.',
  normalized_authors: ['alder j'], normalized_title: 'example effects', normalized_year: '2019' };
const b = { id: 'b', raw_text: 'Alder J. 2019. Example effect. J Examples.',
  normalized_authors: ['alder j'], normalized_title: 'example effect', normalized_year: '2019' };
const similarity = calculateSimilarity(a, b, { threshold: 0.85, authorWeighting: 0.4, titleWeighting: 0.4 });
console.log(similarity.toFixed(3));
console.log(findDuplicateGroups([{ ref1: a, ref2: b, similarity }]).map((g) => [g.references.length, g.bestReference.id]));

// Predatory-journal screening from the bundled list and name heuristics
const publisher = loadBeallsList().publishers[0];
const heuristics = checkHeuristics('International Journal of Rapid Publication', { heuristicSensitivity: 'medium' });
const verdict = determineVerdict(checkBeallsList(publisher), { found: false }, heuristics, publisher);
console.log(verdict.status, verdict.source, verdict.confidence);
```

Output (v0.1.8):

```text
true false true
PsyArXiv
0.973
[ [ 2, 'a' ] ]
predatory bealls_list 0.9
```

The second block calls Crossref, doi.org and OpenCitations. Set `CROSSREF_EMAIL` to your own
contact address so the requests are attributed to you:

```js
// requires network
import { checkRetractionDetailed, describeRetractionTiming, validateDOI, expandShortDoi, getCitationCountDetailed } from 'referencecheck';

const creds = { crossrefEmail: process.env.CROSSREF_EMAIL };
const doi = '10.1016/S0140-6736(97)11096-0';

// The citing paper's date (or `citing: { doi }`) gives each flagged result a `timing`.
const { retraction, complete, sourcesUnavailable } =
  await checkRetractionDetailed(doi, { creds, citing: { publishedDate: '2012-05' } });
if (!complete) console.log('could not check:', sourcesUnavailable);
console.log(retraction.verdict, retraction.retractionType, retraction.retractionDate, retraction.sourcesChecked);
console.log(retraction.timing.timing, retraction.replacement.status);
console.log(describeRetractionTiming(retraction.timing, retraction.retractionType));

const v = await validateDOI(doi, creds);
console.log(v.valid, v.source, v.data?.journal);
console.log(await expandShortDoi('10/gt3vmw', { creds }));
console.log(await getCitationCountDetailed(doi)); // a count of 0 carries `unconfirmed: true`
```

Output when run on 2026-11-18 (live data; the citation count changes over time):

```text
flagged retraction 2010-02-06 [ 'crossref' ]
before_citing not_recorded
This work was retracted on 2010-02-06, before the citing paper was published (2012-05): it was already retracted when the citing paper was published.
true crossref The Lancet
{
  expanded: true,
  doi: '10.1111/ECIN.13244',
  reason: 'expanded',
  status: 301
}
{ count: 2356, complete: true }
```

`npm run docs:check` executes the first block against a fresh build on every run;
`npm run docs:check -- --online` runs both.

## API overview

Every name below is exported from the package root. Signatures, every field and every code
are in **[docs/API.md](./docs/API.md)**.

| Area | Functions |
|---|---|
| DOI validation and lookup | `validateDOI(doi, creds?)`, `validateMultipleDOIs(dois, creds?)`, `findDOIFromReference(referenceText, creds?)` |
| DOI shape and shortDOIs | `isMalformedDoi(doi)`, `isShortFormDoi(doi)`, `expandShortDoi(doi, options?)`, `readExpansionTarget(location)`, `clearShortDoiCache()`, `doiForLookup(doi, creds?)`, `referenceForLookup(reference, creds?)`, `resolveReferenceDoi(reference, creds?)` |
| Retraction | `checkRetractionDetailed(doi, options?)` (preferred), `checkRetraction(doi, options?)`, `checkMultipleRetractions(dois, options?)`, `DEFAULT_RETRACTION_SOURCES`, `resolveCitingPublicationDate(citingDOI, creds?)`, `compareRetractionTiming(retractionDate, citing)`, `describeRetractionTiming(timing, retractionType?)` |
| Expression of concern | `checkReferenceForEOCDetailed(reference, creds?)` (preferred), `checkReferenceForEOC(reference, creds?)`, `getEocSeverityCounts(issues)` |
| Replies and errata | `checkReferenceForRepliesDetailed(reference, creds?)` (preferred), `checkReferenceForReplies(reference, creds?)`, `getRepliesSummary(issues)` |
| Preprints | `checkReferenceForPreprintDetailed(reference)`, `checkReferenceForPreprint(reference)`, `detectKnownPreprintFromDoi(doi)`, `detectKnownPreprintFromText(text)`, `getPreprintSummary(issues)` |
| Open access | `checkReferenceForOpenAccessDetailed(reference, creds?)`, `checkReferenceForOpenAccess(reference, creds?)`, `getUnpaywallEmail(creds?)`, `getOpenAccessSummary(issues)` |
| Citations | `getCitationCountDetailed(doi, creds?)` (preferred), `getCitationCount(doi, creds?)`, `getCitingWorksDetailed(doi, creds?)`, `getCitingWorks(doi, creds?)`, `getOpenCitationsUserAgent(creds?)` |
| Predatory journals | `extractJournalMetadata(reference, useOpenAlex?, creds?)`, `isValidReference(reference)`, `loadBeallsList()`, `checkBeallsList(publisher)`, `isKnownLegitimate(publisher)`, `checkDOAJ(issn, creds?)`, `searchOpenAlexByJournalName(journalName, creds?, issns?)`, `resolveOpenAlexByDOI(doi, creds?)`, `getOpenAlexEmail(creds?)`, `checkHeuristics(journalName, config)`, `determineVerdict(beallsResult, doajResult, heuristicsResult, publisher?)` |
| Deduplication | `calculateSimilarity(ref1, ref2, config)`, `compareAuthors(authors1, authors2)`, `compareTitle(title1, title2)`, `compareYear(year1, year2)`, `normalizeAuthorName(name)`, `scoreMetadataCompleteness(ref)`, `findDuplicateGroups(pairs)`, `selectBestReference(refs)` |
| Abstracts | `fetchAbstract(doi, options?)`, `fetchAbstracts(dois, options?)`, `MemoryAbstractCache`, `ABSTRACT_SOURCES`, `MIN_ABSTRACT_CHARS`, `cleanAbstractMarkup(raw)`, `invertedIndexToText(index)`, `normalizeAbstractDoi(doi)`, `axiosJsonGet` |
| HTTP helpers | `crossrefGet(url, config?, creds?)`, `getCrossrefUserAgent(creds?)`, `formatError(error, context?)`, `DEFAULT_POLITE_EMAIL`, `setLogger(logger)` |

The per-reference checks take a `ReferenceInput`: `{ id, raw_text, doi?, suggested_doi?,
doi_crossref_data?, parsed_data?, normalized_authors?, normalized_title?, normalized_year?,
url? }`. Only `id` and `raw_text` are required; each check reads the fields it needs (most
use `doi`, then a doi.org `url`, then `suggested_doi`). A reference with no DOI is skipped by the DOI-based
checks.

## Reading the results

- **Retraction:** `isRetracted: true` means "pulled from the literature, do not cite it as an
  ordinary reference" and covers `retraction`, `partial_retraction`, `removal` and
  `withdrawal`. **Read `retractionType` before using the word "retracted"** in anything a
  person reads: a withdrawn preprint is not a retracted paper. `isRetracted: false` is only a
  clean answer when `checked` is `true`; `verdict` (`clean`, `flagged`, `could_not_check`,
  `disputed`) says which in one field. An article whose only entry is a withdrawn *correction* of it
  (`WITHDRAWN: Corrigendum to ...`) is not flagged; the notice is named in `withdrawnCorrections`.
  When PubMed nevertheless marks that article retracted, the verdict is `disputed` (0.13.0): show it as
  "sources disagree", neither clean nor retracted (`pubmedCheck` says what PubMed holds).
- **Retraction timing:** pass `{ citing: { publishedDate } }` or `{ citing: { doi } }` and every
  flagged result carries `timing.timing`: `before_citing` (the work was already retracted when
  the citing paper was published), `after_citing` (retracted after the citing paper was
  published) or `unknown` with `unknownReason`. `describeRetractionTiming` turns it into one
  sentence that keeps the two apart. This is publication order only, not what the citing
  authors knew: a citation can be written before a retraction and published after it.
- **Retracted and replaced:** every flagged result carries `replacement.status`: `replaced`
  (with the `evidence` and, when a source names it, `replacementDOI`), `not_recorded`, or
  `unknown` when a lookup failed. `not_recorded` does not mean "not replaced": the sources often
  omit it (see [docs/API.md](./docs/API.md#retraction)). The lookups (the notice's Crossref
  record and the Retraction Watch record via Crossref Labs; from 0.11.0, when no replacement DOI
  is named, one Crossref title search and up to two PubMed requests, and a candidate is reported
  only when PubMed links it to the original: evidence `pubmed_reverse_link`) run for flagged
  references only; `checkReplacement: false` turns them off.
- **Coverage:** `checkRetractionDetailed` and `checkReferenceForEOCDetailed` return
  `complete` and `sourcesUnavailable` (`reason`: `rate_limited`, `timeout`, `server_error`,
  `network`, and for retractions `not_indexed` and `invalid_doi`). An empty result with `complete: false` means
  "we did not find out". `sourcesNotCovering` names a source that holds no record of the DOI
  (Europe PMC, for most work outside biomedicine), and a citation count of 0 carries
  `unconfirmed: true`: OpenCitations also answers 0 for a DOI it does not hold.
- **Which DOI was checked:** every per-reference check returns `doiRead`: the DOI it asked about, the
  field it came from, how it was derived (a shortDOI expanded, a page ending dropped) and
  `conflicts`, the other fields that hold another DOI.
- **DOI search flags:** `findDOIFromReferenceDetailed` returns `flags` when the reference itself
  may have an issue to report: `author_initial_conflict` (a candidate that failed no other check but a
  cited first initial: a likely typo in the reference, a name the author also goes by, or a wrong record; with the candidate `doi` and `author`
  `{ surname, citedInitial, recordGiven }`; dropped when a later candidate is accepted), `ambiguous_author_list` (a comma-only author list
  such as `Smith, Jones, Brown, Lee` that cannot be read one way; the authors were not compared),
  `other_candidate_fits` (another record with the same title fits as well as the DOI found, or is at the cited volume and
  page while the DOI found is not),
  and `published_version_of_cited_preprint` (the reference cites only a preprint and the DOI found
  is the published version; the DOI is kept and named in `doi`).
  A flag never changes `status` or `result` ([details](./docs/API.md)).
- **Issues:** the per-reference checks return issue objects with `type`, `severity`, `code`,
  `description`, `location`, `suggestion` and `metadata`. The codes are `IS_PREPRINT`,
  `HAS_PREPRINT_VERSION`, `OA_AVAILABLE`, `EOC_DETECTED`, `EOC_PUBMED`,
  `HAS_ERRATA`, `HAS_AUTHOR_REPLY`, `HAS_COMMENTS` and `IS_RESPONSE`
  ([what each means](./docs/API.md#issue-codes)).
- **Predatory verdict:** `determineVerdict` returns `status` (`legitimate`, `predatory`,
  `unknown`), the deciding `source` (`bealls_list`, `doaj`, `heuristics`, `combined`), a
  `confidence`, a plain-language `reasoning`, and the `sources` that contributed.
- **Abstracts:** `fetchAbstract` returns `status` `found`, `not_found` or `error`, the
  `source` that supplied the text, and one `attempts` entry per source tried (`outcome`:
  `found`, `absent`, `too_short`, `error`). `not_found` means every source answered without
  an abstract; `error` means a source failed, so absence is not established. Only `found` and
  `not_found` are cached.
- **shortDOI expansion:** `expandShortDoi` never returns a bare failure; `reason` is one of
  `expanded`, `not-short-form`, `not-registered`, `malformed`, `no-redirect`, `off-resolver`,
  `unexpanded-target`, `network-error`. Every DOI-keyed check expands a shortDOI first
  (`doiForLookup`, `referenceForLookup`); one that cannot be expanded gives "could not check"
  with an `UnexpandedShortDoi` reason (`network` or `not_indexed`), never a clean answer.

## Configuration

**Credentials.** Crossref and OpenAlex give better service to requests that carry a contact
address (their "polite pool"). Pass yours:

```ts
const creds: MetadataCredentials = { crossrefEmail: myContactAddress, openAlexEmail: myContactAddress };
await validateDOI(doi, creds);
await checkRetractionDetailed(doi, { creds, sources: ['crossref'] });
await extractJournalMetadata(reference, true, creds);
```

Without them the requests use the library's default contact address, `DEFAULT_POLITE_EMAIL`.
Every check takes them but the preprint check, which uses the default Crossref identity. The library needs no API keys; `fetchAbstract` sends an optional
`semanticScholarApiKey` from the credentials when you pass one.

**Environment variables.** The library itself reads one: `NODE_ENV`. When it is
`development`, `formatError` appends the first lines of an error's stack trace to the message.
Credentials are never read from the environment by the library; read them in your own code
and pass them in, as the quickstart does with `CROSSREF_EMAIL`. The
[maintainer scripts](#maintainer-scripts) read `CROSSREF_EMAIL`, `PROBE_HOST` and
`PROBE_CONTROL`.

**Retraction sources.** `DEFAULT_RETRACTION_SOURCES` is `['crossref']`. Pass
`{ sources: ['openretractions', 'crossref'] }` to consult OpenRetractions as well.

**Deduplication weights.** `calculateSimilarity` takes a `DeduplicationConfig`
`{ threshold, authorWeighting, titleWeighting }`; the year weight is
`1 - authorWeighting - titleWeighting`. The library does not merge by `threshold` itself: compare
the returned similarity with it and pass the pairs above it to `findDuplicateGroups`. It does use
`threshold` for one rule: two references with different well-formed DOIs score just under it, so
the pair alone does not merge a preprint and its published version (a caller comparing with a
lower threshold can still join them). Titles that name different parts of a series ("Part I" and
"Part II", "Part 1" and "Part 2", "Part A" and "Part B") or a notice and its paper
("Corrigendum: <title>" and "<title>", also with the punctuation stripped) score the same way.
`findDuplicateGroups` joins pairs from the most similar down and leaves out any pair that would
put two such works in one group through a third reference; pass a `DuplicateGroupingDiagnostics`
to count them (`notJoined`). The same DOI scores 1 unless the two references' authors and titles
both contradict it (`doiRelation`).

**Heuristic sensitivity.** `checkHeuristics(journalName, { heuristicSensitivity })` with
`low`, `medium` (default) or `high`.

## Limitations and failure modes

- **Registries only know what was deposited.** A retraction whose publisher never deposited a
  notice, and whose title carries no marker, is not detected. Coverage is good, not total.
- **Side effects:** the library writes warnings and errors through one logger; `setLogger(null)`
  silences it, `setLogger({ warn, error, debug })` redirects it (debug messages are off by
  default). `validateDOI` (30 minutes) and `expandShortDoi` (24 hours) keep in-memory caches;
  `clearShortDoiCache()` empties the second.
- **Use the `...Detailed` checks where a result is shown to someone.** `checkReferenceForOpenAccess`,
  `checkReferenceForPreprint`, `checkReferenceForReplies`, `checkReferenceForEOC`,
  `getCitationCount` and `getCitingWorks` keep their original return types, which cannot say
  "could not check". Their `...Detailed` forms return `complete: false` with a reason when the
  source gave no answer; `checkDOAJ`, `searchOpenAlexByJournalName` and `resolveOpenAlexByDOI`
  return `unavailable: true`.
- **Beall's List is a 2017 snapshot.** If the bundled file cannot be read, `loadBeallsList`
  throws (before 0.5.0 it returned an empty list, so every publisher read as "not listed").
- **`PluginConfig.use*` are the caller's switches.** The library reads only
  `heuristicSensitivity`; `useBeallsList`, `useDOAJ`, `useHeuristics` and `useOpenAlex` say which
  library functions a caller runs. `DeduplicationIssue` and `DeduplicationResults` are result
  shapes for a caller's own report; no function returns them.
- **`isMalformedDoi` checks shape only.** `10.1037/0` is well-shaped and returns `false` even
  though it is truncated.
- **Rate limits.** `crossrefGet` retries 429, 502, 503 and 504 responses (3 attempts in all;
  a 429 honours `Retry-After`, at most 30 s per wait); the batch helpers work in groups of 5
  with a 1 s pause between groups. Only Crossref requests are retried.

## Maintainer scripts

Not part of the installed package; run them from a clone.

| Command | Purpose |
|---|---|
| `npm run build` | compile `dist/` and copy the bundled data (`scripts/copy-data.mjs`) |
| `npm test` | the offline Jest suite (every transport is mocked) |
| `npm run docs:check` | the documentation-drift gate (see [CONTRIBUTING.md](./CONTRIBUTING.md)) |
| `node scripts/live-check.mjs [--verbose]` | the compiled library against the live APIs on recorded DOIs. Exit 0 = all matched, 1 = a mismatch (a real defect), 2 = could not verify. Reads `CROSSREF_EMAIL` |
| `node scripts/openretractions-probe.mjs` | is the OpenRetractions host back? A successful probe is the signal to revisit `DEFAULT_RETRACTION_SOURCES`. Reads `PROBE_HOST` and `PROBE_CONTROL` (default `api.crossref.org`, the control host) |

## How to cite

If you use referencecheck in research, please cite the software (see
[CITATION.cff](./CITATION.cff)):

> Feldman, G. (2026). *referencecheck: Reference-integrity checks for academic papers*
> (Version 0.13.0) [Computer software]. https://github.com/giladfeldman/referencecheck

Please also cite the data sources your results depend on (see [Method](#method)).

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](./CONTRIBUTING.md) for the
development setup and the checks a change must pass.

<!-- license-citation:start -->
## License and citation

Copyright (C) 2026 Gilad Feldman.

This software is licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only). You may use, study, modify and share it, including for commercial purposes, provided that the complete source code of any modified version is published under the same licence - including when the modified version is offered as a hosted online service.

**Commercial licences** without these conditions are available from the author: Gilad Feldman (https://orcid.org/0000-0003-2812-6599).

Versions released before 2026-11-06 were licensed under MIT and remain available under those terms.

**How to cite.** If you use this software in research, please cite it. GitHub's *Cite this repository* button (from [CITATION.cff](CITATION.cff)) gives APA and BibTeX. In APA style:

> Feldman, G. (2026). *referencecheck: Reference-integrity checks for academic papers* (Version 0.13.0) [Computer software]. https://github.com/giladfeldman/referencecheck#readme

<!-- license-citation:end -->
