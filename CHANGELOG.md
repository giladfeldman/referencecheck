# Changelog

## 0.13.0 — 2026-12-22

A retraction the sources disagree about has its own verdict.

### What a consumer must do
- Handle the new verdict `disputed` wherever `verdict` is read, as "sources disagree": neither clean nor retracted.
  `isRetracted` is `false` on it, so a consumer that reads only `isRetracted` still shows the article as not retracted.
- A TypeScript caller: `sourcesChecked` and `sourcesUnavailable[].source` may now be `pubmed` (type `RetractionAnswerSource`).

### Retractions
- **`disputed`** (d-968010): when a withdrawn correction is the only retraction entry Crossref lists for an article
  (0.12.0 reports such an article as not retracted), PubMed is now asked about the article. If PubMed marks it
  retracted, the verdict is `disputed` instead of `clean`. Real case: 10.1016/j.jhazmat.2023.133313, marked in PubMed
  (PMID 38147745) through the withdrawn corrigendum itself. Of the 46 such articles found: 1 disputed, 23 not marked,
  22 not in PubMed.
- New `pubmedCheck` says what PubMed answered. If it gives no answer, the result is `could_not_check`, not `clean`.
- Cost: at most two more PubMed requests for such an article; nothing changes for any other.
- Corrected here: PubMed holds 24 of the 46 articles, not 23 as 0.12.0 says below.

## 0.12.0 — 2026-12-22

Retraction false alarms, journal names, and results that say what they checked. An article whose only
retraction entry is a withdrawn correction of it is no longer reported retracted; a journal name read
from a reference's text comes from where styles write it; the DOI search checks every candidate before
taking one; and every per-reference check names the DOI it asked about. Cases marked "constructed" have
no real example known.

### What a consumer must do
- Accept the reason `invalid_doi` ("no DOI could be read from the input") where `not_indexed` was given (d-7b5636).
- A TypeScript caller of `doiForLookup` checks `unexpanded` before reading `doi`: the answer is now a union (d-9fb101).
- Show `withdrawnCorrections` as "a correction was withdrawn", `unconfirmed: true` as "0, not confirmed",
  `sourcesNotCovering` as "holds no record of this DOI", and `other_candidate_fits` as "may be another work".
- Expect new keys in results (`doiRead`, `doiSkipped`, `venueSource`, `venueConflicts`), and journal names that
  change or are absent where a guess stood before.
- `PreprintIssue.metadata.publishedDate` is gone: it was documented and never set (d-5214c7).

### Retractions and notices
- **A withdrawn correction is no retraction of the article** (d-d92542). Publishers deposit "WITHDRAWN: Corrigendum
  to <article>" as a withdrawal or retraction naming the article (10.1016/j.toxrep.2021.04.002). The notice's own
  record is now read (one request per notice, flagged works only). New: `withdrawnCorrections`, `noticesNotRead`.
  On the 100 works that 164 such notices name, 46 articles are cleared and 54 stay flagged; PubMed holds 23 of the
  46: 22 are not marked retracted, and one (10.1016/j.jhazmat.2023.133313) is marked through that same withdrawn
  correction. A work with such a notice and a real one gets the real one's date and link (10.1016/j.lfs.2007.11.006:
  2016-07-15 -> 2019-08-19).
- A withdrawn expression of concern is reported as withdrawn (`metadata.withdrawn`; 10.1093/ecco-jcc/jjab227).
- **A republished article PubMed links to the retraction notice is accepted as the replacement** (d-c9290d) when Crossref
  deposits that notice as a retraction of this work and the titles are the same: 10.1016/s0140-6736(17)32752-6 ->
  10.1016/s0140-6736(17)32908-2. On 14 real pairs one more is found, none wrongly.
- French "Erratum à ..." and "Erratum au ..." titles are notices (16 of 16 in Crossref).
- Real physics references are no longer read as notices because of an erratum's locator, archive tag or link after them
  (7 -> 0 of 24,247). A publisher's erratum cited year first keeps its own citation (10.1038/381562b0; d-b7ae3e).
- A SICI DOI in a Retraction Watch note is read whole (d-a97dd9); a notice given by its shortDOI is read (d-990b6e); an
  unreadable `is-replaced-by` entry gives `unknown`, not `not_recorded` (d-e6bbd6). Constructed.
- When doi.org gives no answer about a DOI copied with a page ending, OpenRetractions is still asked about that
  spelling; a DOI doi.org says is not registered never reads as clean there (d-74617e). Constructed.

### Which DOI was checked
- **Every per-reference check returns `doiRead`** (d-7a322a; the journal check only when it knows it without a request or
  has asked OpenAlex): the DOI asked about, the field it came from, how it was
  derived (`short_doi_expanded`, `page_ending_removed`), and `conflicts`, the other fields holding another DOI.
  `doiSkipped` names a field written earlier and not read as the DOI (d-d13463).
- **All checks read one DOI** (`resolveReferenceDoi`): a shortDOI in `doi` is resolved and checked. Before, every
  check but the preprint one passed it over for a full `suggested_doi`, so two checks of one reference could be about
  two works. `extractJournalMetadata` asks OpenAlex about that DOI too, and names it.
- A doi.org 404 means "not registered" only when doi.org's handle API confirms it; one extra request, only after a
  resolver 404 (d-d882de, d-e26f15). New export `isRegistered`.
- A Crossref relation that names a work by its shortDOI is read (d-ccd7b2). Constructed.

### DOI search
- **Every candidate is checked before one is taken** (d-0999e2). When several pass (an erratum repeating the article's
  title, 10.1093/humrep/deh480; the two parts of Shannon 1948), the one at the cited volume and page is taken, not
  Crossref's first. New flag `other_candidate_fits`. `rejected` and `notComparable` also cover candidates ranked after
  the DOI found.
- **A candidate under the relevance threshold of 50 is taken when it is at the cited volume and page and passes every
  check**: 10.1056/nejmoa1406011 was passed over for a letter repeating its title (10.1056/nejmc1504302).
- **A data set, review, figure, grant or report (working paper) record with no volume is not taken for a reference that
  gives a journal, volume and page**, the record's own series and number aside: the Protein Data Bank entry
  10.2210/pdb4ci1/pdb was returned for "Nature 512, 49-53", the NBER paper 10.3386/w4509 for "American Economic Review,
  84(4), 772–793". All 98 of 111 real citations of reports that were found before still are.
- **"(Erratum: Phys. Rev. D 11, 703 (1975))" after a reference is a note**, as "[Erratum: ...]" was; so are the same with
  Addendum or Corrigendum, and "[Erratum ibid. ...]": the erratum 10.1103/physrevd.11.703.2 was returned for
  10.1103/physrevd.10.275.
- **With no author to compare, every distinctive word of the record's title must be in the reference**, unless
  the record is at the cited volume and page (10.1136/bmj.l94 passed for another Global Burden of Disease study).
  These four together: right DOIs 447 -> 453 of 473 real searches, and 291 -> 300 of 326 others read after all but the
  report and erratum-note rules were written. No right DOI was lost.
- **Real references whose own record was rejected now match** (d-b2deae): a year with a letter and no brackets ("Autophagy.
  2021a;17:2082"), a title followed by ", in Proceedings of" or ", In:", a subtitle repeating a title word, surnames with
  particles ("Mar da Costa NY") or run on to initials ("Vitre RDe"), "vol, issue:article", an article about a doctoral
  thesis (10.1145/2591796.2591854). Found on 4,027 real references with their own records. A translated or wrong title, a
  misspelt surname, or a given name written as the surname is still rejected.
- A Chinese reference with a quoted word in its title finds its record (10.12677/ml.2026.14111137; d-084afc).
- Initials are compared before "et al." and "and" (d-4bf584), and for four capitals after a comma ("Kerr, AAFS") unless
  they spell the record's journal ("NEJM"; d-1f0c75). `author_initial_conflict` is dropped when a later candidate is
  accepted (d-125539).
- Author lists joined by "y", "und" or "e" are read like "and" (d-3b6eb7); every author of an APA "Surname, I." list is
  read (d-1c228c); a title opening with the group author's name is no author section (d-03797d); organisations such as
  "Food and Drug Administration" stay whole (d-d4489f); `compareAuthors` reads "Gioia SMCL" as initials too (d-514a9a).
- A reference holding two works is split when the first label is missing (10.1039/C5OB00322A ref. 16; d-21251d) or when
  physics works follow each other unlabelled (arXiv:0802.2266 refs. 2-3; d-209987).
- A two or three word record title passes as "not comparable" only when the reference's own title can be read (d-c5133a).
- `citedPreprintNotFlagged` counts why a cited preprint was not flagged (d-b583a3).

### Journals
- **The journal is read right before the volume and page** (d-86f4ca, d-56fec6), not from a word such as "Review" or
  "Science" anywhere. On 849 real references right names 670 -> 820 and wrong 93 -> 24; on 553 never used to write the
  rules, right 187 -> 405 and wrong 190 -> 17. A name in dotted abbreviations is read whole ("Atmos. Environ").
  A book, chapter or proceedings paper gives none, also one written "in 2016 IEEE Conference on ..."; IEEE's "in IEEE Transactions on ..., vol. 39" is a journal. A Harvard title in
  single quotes ends before the name, and a name with commas stays whole ("Brain, Behavior, and Immunity").
- `venueSource` says whose venue is returned; `venueConflicts` names the sources that give another one, a short form of
  the same name not counted (d-c984f9).
- Real names in Title Case are no longer dropped ("The Lancet"; d-dc22fd), nor names of up to 200 characters (d-9721b7); the
  journal is read after an APA full date (d-e80e93).
- Names Crossref serves escaped are decoded ("Oral Health &amp; Cosmesis"), also for the Beall's list match.
- `isValidReference` takes 120 more of 967 real references (now all) and physics references (not taken: 3,287 -> 546 of
  24,247), and no longer takes prose opening with "However, ..." (d-519e24).

### Preprints
- A preprint Crossref types as a journal article (Copernicus discussion papers, 10.5194/bg-2018-291) is reported as one when
  its record and the published article name each other; a known-server preprint names its published version
  (10.2139/ssrn.4259790 -> 10.7554/eLife.90943), at one Crossref request each (d-0d6bea).
- SAGE Advance and PeerJ Preprints are recognised (d-6daa91).
- A doi.org link broken by a tab or line break is judged whole in citation text (d-f299d6). Constructed.

### "Could not check" is never "clean"
- A citation count of 0 and an empty list of citing works carry `unconfirmed: true`: OpenCitations answers 0 for a DOI it
  does not hold too (d-1c3e17). The expression-of-concern check names a source with no record of the DOI in
  `sourcesNotCovering`.
- A Crossref 404 is "not indexed" only when it is Crossref's own answer; a gateway's 404 is `http_error` (d-7f4447).
- An explicit null `updated-by` or relation is unreadable, not empty: a retracted work came back clean (d-322f26).
  Constructed by damaging recorded records.
- A Europe PMC page that holds fewer hits than it counts gives no clean answer (d-03e018). Constructed.
- Gate: 15 public lookups against 15 answers that are no answer; none may read as clean (d-94c809).

### Other
- Requests name `referencecheck` in the User-Agent, not one consumer or a browser (d-1724d0).
- An answer no longer depends on the order of entries in a record (d-825ee9); one publication-date rule for every reader (d-5214c7).
- A reference with thousands of "Erratum:" is read in 8 ms, not 5.7 s; a 128,000-character word no longer takes 47 s (d-9bc42b).
- Development: Jest 30 (npm audit: 0 vulnerabilities); no unit test reaches the network; 486 labelled journal rows gate the
  journal reader (d-9bf300). The labelled journal gate counts wrong names and wrong-or-missing names; neither may rise.

## 0.11.0 — 2026-12-20

Preprints, retractions and notice dates. Posted content that is not a preprint was reported as one;
more OSF servers are named; a reference citing only a preprint now says when the DOI found is the
published version. Retraction notices for other works read clean, a stale Crossref Labs answer is no
longer read as "no record", replacement DOIs are reported only when a source links them to the
original, and notice dates that are the paper's own date stamp are no longer reported. Measured over
15,664 real DOIs (identical verdicts to 0.10.0) and against the Retraction Watch dataset (25/25).

### Changed
- **Preprint addresses are read as a link's host** (d-6668a6, d-e03228): `example.org/page?ref=arxiv.org` and `osf.io/preprints/osf-x` no longer name a preprint server. Constructed shapes; 22,364 real reference texts read identically before and after. A link written with its scheme is still read after a word or a full stop, as deposited references glue it ("Retrieved fromhttps://papers.ssrn.com/…", 10.1111/mila.12226; "…effect.http://ssrn.com/…", 10.1111/pops.12093), and an address followed by more of a host name (`arxiv.org.example.org`) is no link.

- **Posted content that is not a preprint is no longer flagged IS_PREPRINT** (d-7142ec). Crossref's
  "posted content" type also holds supplementary tables, blog posts, news and conference abstracts
  (subtype other/blog: 16 of 60 sampled records). Now only subtype `preprint`, or posted content with no
  subtype, is a preprint. Real case: the AACR supplementary table 10.1158/0008-5472.22364627 was
  reported as a preprint. And a preprint record that names no institution (28 of 44 sampled) no longer
  says `preprintServer: 'Unknown'`: the field is left out (Beilstein Archives 10.3762/bxiv.2025.33.v1;
  a DOI on a known server's prefix is named by its registrant before Crossref is asked). Consumer action: treat a missing
  `preprintServer` as "server not named", never print "Unknown".

- **More OSF preprint servers are recognised** (d-e503ee). OSF's own provider list (read 2026-12-19)
  named servers missing here: ECSarXiv (10.1149/osf.io/…), AgriXiv (10.31220), IndiaRxiv (10.35543),
  and the osf.io/preprints addresses of Law Archive, Accounting Research & Thought, CoP, NewAddictionsX
  and EcoEvoRxiv. Their preprints name no institution on Crossref, so the server was not named at all.
  Own web addresses now read: ecsarxiv.org, frenxiv.org, marxiv.org, arabixiv.org (each probed), and
  indiarxiv.org (Crossref's IndiaRxiv records point there, e.g. 10.35543/indiarxiv14). AgriXiv and
  IndiaRxiv preprints registered off OSF are named too: DOIs 10.31220/agriRxiv.<year>.<n> and
  10.35543/indiarxiv.<n> (half of a 100-record AgriXiv sample; no other OSF prefix had such DOIs) and
  their addresses on cabidigitallibrary.org and ops.iihr.res.in/index.php/IndiaRxiv; agriRxiv's earlier
  agrirxiv.org/search-details page and its agrixiv.agrijournal.com.cn mirror; SportRxiv's own DOIs
  (10.51224/srxiv.<n>, 10.51224/sportrxiv.<n>; STORK journals share the prefix and stay unnamed) and
  sportrxiv.org. A reference with a 10.31219 DOI and a link naming an OSF server that carries that
  prefix (Law Archive, Accounting Research & Thought, CoP, NewAddictionsX) names that server, not OSF
  Preprints (10.31219/osf.io/4r3nf_v1). Not
  read, though OSF still lists them: agrixiv.org and mediarxiv.org (now unrelated sites), lawarxiv.org
  (no answer), mindrxiv.org (404).

- **A retraction notice for another work is no longer flagged as retracted** (d-314226). The title
  fallback read the notice's own title: 10.3892/ol.2018.7943 "[Retracted] Pediatric sarcomas
  (Review)" is the notice retracting 10.3892/ol.2017.7467 (its `update-to` says so), and Hindawi
  notices are titled "Retracted: <original title>" (10.1155/2014/942352); both were `flagged`, now
  `clean`. A record whose `update-to` names another DOI with a retraction-like type (and not
  itself) is the notice. A corrigendum stamped "RETRACTED:" (erratum update-to, 10.1113/ep091585)
  stays flagged. Consumer action: none; a reference citing a notice now reads clean.
- **Title markers read more precisely** (d-314226). Now flagged: "(Retracted) x", "[Retracted
  Article] x", "(Withdrawn) x" (constructed; no real case in a 3,000-title sample). No longer
  flagged: an all-caps title ABOUT retraction ("RETRACTED PUBLICATIONS IN ...", "REMOVED FRACTION
  OF ...") and a hyphen-joined word ("Retracted-article prevalence ..."). Real stamps kept: "RETRACTED
  Warped Product ..." (10.46793/kgjmat2105.721m), "Retracted - not presented"
  (10.1016/j.ijrobp.2026.04.040), "WITHDRAWN", "RETRACTED CHAPTER: ...". Consumer action: none.
- **A correction whose label mentions retraction is not a retraction** (d-8fafc2). An `updated-by`
  entry of a recognised non-retraction type (correction, erratum, corrigendum, expression_of_concern,
  addendum, clarification, new_version, new_edition) is never flagged by its label ("Correction to
  Retraction Policy" was). 3,000 real correction/erratum/EoC notices sampled 2026-12-19: no label
  mentioned retraction, so no real verdict is known to change. Consumer action: none.
- **An empty Crossref Labs block no longer reads as "no Retract-and-Replace"** (d-695b1a). Labs is
  out of date: Crossref's own `updated-by` names Retraction Watch record 75722 for
  10.1093/ecam/neq027 and 71247 for 10.1093/carcin/bgs140, while Labs serves `{}` for both (3 of 24
  sampled Retraction Watch retractions, all recorded in 2026). Such a result's `replacement` is now
  `unknown` with the new `unknownReason: 'source_incomplete'` (before: `not_recorded`). Consumer
  action: handle the new `RetractionReplacementUnknownReason` value (an exhaustive switch will not
  compile without it); render it as "replacement could not be checked".
- **PubMed's record of the original names the replacement, and a stale source stays in `detail`**
  (consult 2026-12-20). When no candidate was proposed, PubMed was never asked, so Retraction Watch
  73875 (10.7326/annals-25-03959, Labs `{}`, replacement retitled) gave `replaced` with no DOI and no
  reason. PubMed is now asked for the original alone, and its own RetractedandRepublishedIn /
  RepublishedIn link (never one naming the work or a notice) gives the replacement, here
  10.7326/ANNALS-26-02144. With no replacement DOI, a failed or stale source is now listed in
  `detail`. Cost: one PubMed search on a replaced work with no DOI found. Consumer action: none.
- **Replacement lookup reads every notice, and only notices about this work** (d-e79f6a, d-166980
  Sol 10/11/14). Every distinct notice DOI of a retraction-like `updated-by` entry is read (a
  "Retraction and replacement" notice that was not the linked one was missed); a notice whose
  `update-to` names only other works is no evidence; "Retraction and Re-publication" is read;
  "Retraction and replacement policy" and the Labs reason "Do not Retract and Replace" are no
  evidence; one unreadable Labs record no longer hides a readable one (d-39f164). All constructed
  shapes. Cost: one extra Crossref request per additional notice DOI on flagged references only.
  Consumer action: none.
- **`replacementDOI` from Retraction Watch notes is stricter and reads more forms** (d-42399a,
  d-5e5724, d-e79f6a, d-166980 Sol 15/16, Sonnet 6). Read now: "replaced by the article X", "the
  replacement is available at X", a DOI followed by ":" "!" "?", a cue after an earlier negated
  clause, and a `new_version` DOI the note names. No longer taken: a DOI after "not fully replaced
  by", one of two quoted DOIs ("A" and "B"), a shorter form guessed after the full DOI failed,
  and a DOI whose record is itself a retraction notice. All constructed shapes; the real OUP case (10.1093/infdis/jiae178 ->
  jiae357) is unchanged. Consumer action: none.
- **OpenRetractions (opt-in) no longer reports Crossref covered when it was not asked** (d-166980
  Sol 19, d-e539ba, d-42399a). With `sources: ['openretractions', 'crossref']` an OpenRetractions
  "retracted" used to stop the cascade with `checked: true`; Crossref is now still asked, so
  `checked`/`complete` are false when it fails and the replacement lookup gets its record. With
  OpenRetractions alone, `replacement.unknownReason` is `not_requested` (was `lookup_failed`, though
  no lookup was made). A `retraction_notice_url` naming the work itself is dropped. Constructed
  shapes (the host is parked). Consumer action: none unless you opt in to OpenRetractions; then
  expect one more Crossref request per positive.
- **A transient citing-date failure is retried in a batch** (d-166980 Sonnet 7). One 429 on the
  citing DOI used to give every flagged result in `checkMultipleRetractions` `unknown /
  citing_date_unavailable`; the next flagged reference now asks again. Consumer action: none.

- **New DOI search flag `published_version_of_cited_preprint`** (d-05eb50; owner decision
  2026-12-19: keep the DOI, flag it). A reference that cites only a preprint ("arXiv preprint
  arXiv:1903.10676", "Preprint at arXiv") matched to the journal or proceedings version keeps the DOI
  and now carries this flag, naming the DOI. Over 4,027 real reference/record pairs it fires on 3, each
  a real preprint-only citation (e.g. SciBERT, cited as an arXiv preprint, matched to its EMNLP paper
  10.18653/v1/D19-1371); the 61 physics references that cite the journal and add the arXiv number are
  not flagged. A journal named in the title's own sentence counts as the venue
  ("Higher spin black holes, JHEP 05 (2011) 022 [arXiv:1103.4304]", references 4-5 of
  10.1007/JHEP12(2013)027, were flagged), while an old-style arXiv number ("arXiv:hep-th/9711200"),
  "arXiv e-prints" (with "page", SwissText 2024's "arXiv e-prints, page arXiv:1903.10676"; or
  BibTeX labels "Article", "art.", "eid") and "Research Square" are no venue; the 4,027 pairs still give exactly the 3. Consumer action: show the flag to the author as "you cite the preprint; this DOI is the
  published version". `status` and `result` are unchanged.

- **A title that is only "Retracted" or "Withdrawn" is a marker** (owner decision 2026-12-19). Real
  records with no update relation: 10.52783/cienceng.v11i1.164 ("Retracted"), Elsevier withdrawn meeting
  abstracts such as 10.1016/j.ijrobp.2018.07.1143 ("Withdrawn"; all 40 sampled had no relation). Before,
  a reference to one read clean. Consumer action: none; these now come back flagged with
  `retractionType` retraction or withdrawal.

- **Retract-and-replace title markers need a real separator** (owner decision 2026-12-19). "Retracted
  and republished - how often?" (an ASCII hyphen) and "RETRACTED AND REPLACED microRNA ..." (capitals,
  no separator) no longer flag a work or count as `title_marker`; nor does a notice titled in capitals
  without "of" or a separator count as `notice_title`. Measured: 0 of 33 real markers used a hyphen;
  23 capitals markers in 25,386 Crossref works all had a separator; 0 capitals notice titles among
  4,414 notices. The spaced-hyphen marker "Retracted - not presented" is unchanged. Consumer action: none.
- **A cued replacement DOI that does not resolve now blocks `replacementDOI`** (owner decision
  2026-12-19). Before, a cued note DOI that Crossref 404s was skipped and another cued work was reported;
  now no `replacementDOI` is given, `status` stays `replaced`, and `replacement.detail` says why. Note
  DOIs copied from links lose their tails before that verdict (`?redirectedFrom=fulltext`, `#ref-CR1`,
  `/full`, bioRxiv `v2`; each shorter form tried only after a 404, so a DOI registered as written is
  kept): Retraction Watch record 60623 now reaches 10.1210/clinem/dgae847 (d-9921d7). Consumer action:
  read `replacement.detail` when `replaced` has no DOI.
- **`replacementDOI` found by a PubMed-confirmed search** (owner decision 2026-12-19). When no
  structured field or cued note names the replacement, one Crossref title search (same title, same
  journal, later, not a notice) and a single uncued note DOI propose candidates, and one is reported only
  when PubMed links it to the original (`UpdateOf`, `RepublishedFrom`, `RetractedandRepublishedFrom`, or
  the original's `RepublishedIn` / `RetractedandRepublishedIn`). New evidence value
  `pubmed_reverse_link`. Real case: 10.1093/carcin/bgs140 now names 10.1093/carcin/bgaf066. Cost: one
  Crossref search and at most two NCBI E-utilities requests per flagged retract-and-replace work with
  no DOI named. Those requests carry `creds.crossrefEmail` (else the default contact) as NCBI's
  `email=` parameter. Consumer action: accept the new evidence value in exhaustive switches.
- **A work's own date is no longer reported as its retraction date, at any precision** (d-1b1787).
  Publishers that retract in place deposit the article's date on the entry. Before, only an entry on
  the same day as a day-precise work date was set aside; now also day 1 of a month-only date
  (10.1016/j.jobcr.2020.10.013: 2020-10-01 -> 2021-09-20), January 1 of a year-only date
  (10.1016/j.mspro.2014.07.133: 2014-01-01 -> 2018-03-01) and, when the month is the work's finest
  date, any day of it on an entry naming no notice DOI of its own, an issue cover date
  (10.1016/j.scitotenv.2019.134867: 2020-01-15 -> 2024-12-16). Applies to retraction, removal,
  partial retraction and withdrawal, and to an OpenRetractions date when Crossref's record is read.
  A Crossref scan (2026-12-20) found in-place entries matching these stamps on about 7,600 (day 1),
  300 (Jan 1) and up to 9,100 (other days) retracted works, plus 700 withdrawn and 680 removed. With
  no other dated entry, `retractionDate` is now absent (a real same-month notice loses its date too).
  Consumer action: none; expect fewer, later `retractionDate` values.

- **Notice dates that are the paper's own date stamp are no longer reported** (d-1b1787; owner decisions
  2026-12-20). Publishers deposit in-place entries dated with the paper's issue stamp (day 1 of its
  month, 1 January of its year, its cover day, or its publication day). Retraction, withdrawal, removal,
  OpenRetractions, correction (`replyDate`) and expression-of-concern (`dateIssued`) dates now skip
  them and take the real notice's date, or are left out. Real: 10.1016/j.jobcr.2020.10.013 was dated
  2020-10-01, now 2021-09-20 (PubMed); 10.3390/cells11111822 correction 2022-06-02, now no date (the notice
  10.3390/cells13080714 is still named); 10.2166/ws.2023.293 concern 2023-11-03, now 2026-06-20. Measured on 240 sampled stamps:
  wrong in every checkable retraction (102/102); 2 of 15 withdrawal/removal stamps were within 5 days.
  Consumer action: a missing date means "not known", not "same day".

## 0.10.0 — 2026-12-18

Names and author comparison. A reference's author list was read short or not at all in several
written shapes, so the author check was skipped (`not_comparable`) and a record with the same title
by other people was accepted, or the right record was rejected; and one surname in common accepted a
record whatever the rest of the cited list said.

### Changed
- **Compare back (DOI matcher).** A reference listing three or more persons in a Vancouver list or
  `Surname, I.` pairs, of whom at most one is among the record's two or more persons, now gets
  `authorCheck: 'mismatched'` (before: `matched` on that one shared surname). A name two letters
  off (`Jonse`/`Jones`), a person deposited with given and family swapped, and a name in a script
  that cannot be compared count as present. Two-author references and records listing one person are
  not compared back. Each record person confirms at most one cited person, and a name two letters
  off counts only on a record person no cited name matches exactly (d-67c771: `Sinha` counted on
  the record's one Singh, so `Singh S, Roy D, Sinha K, Parveen S, Sharma G, Joshi G (2020)` was
  given 10.1177/0973134220200311, by Nitika Singh, Gupta and Kar, instead of
  10.1016/j.psychres.2020.113429; the one wrong accept among 47 real same-surname candidates).
  Conflicting initials: see "Owner decisions" below. **What a consumer may see:** fewer DOIs where
  Crossref's same-title record is by a different team that shares one surname.
- **Group authors are compared (DOI matcher).** A reference whose author is a group (`Open Science
  Collaboration.`, `World Health Organization.`, `CMS Collaboration, A. M. Sirunyan et. al.`,
  `A. M. Sirunyan et al. [CMS]`) against a record listing that group as `author.name` now gets
  `authorCheck: 'matched'` (before: `not_comparable`, or `mismatched` for the CMS list, which
  rejected the right JHEP record). Compared folded, a leading `The` and a closing `Collaboration` set
  aside. Another group name (`OSC`) stays `not_comparable`. In the labelled set, the 19 `right:corporate-author` rows
  change their `authorCheck` from `not_comparable` to `matched` (no decision changes).
- **One-letter surnames (DOI matcher).** A name written `Shakthi Kiran R` (Crossref family `R`,
  given `Shakthi Kiran`) cited as Vancouver `R SK`, `R S.K.`, APA `R, S. K.` or IEEE `S. K. R` is
  read and matches a record person of that family whose given name starts with the cited initial.
  Before, the APA and IEEE forms read no author and any same-title record was accepted, and the
  Vancouver form read `SK` and rejected the right record. Real record: 10.1109/icaccs60874.2024.10717184;
  the labelled set's 3 wrong accepts and 1 right reject (all this record) are now right, and 10 more
  accepted rows of it report `matched` instead of `not_comparable`.
  Deduplication of these names is unchanged (see Known).
- **Vancouver lists in capitals (DOI matcher).** `IWAMOTO J, TAKEDA T`, `VAN DER BERG JH`,
  `GARCIA MARQUEZ G`, `MÜLLER K` are read as a list. Before, only the first word was read
  (`VAN DER BERG JH` gave `JH`), so a record listing the second author, or van der Berg himself,
  was rejected. A group author in capitals (`WORLD HEALTH ORGANIZATION.`) is not read as a person.
- **Authors after "et al." and list numbers (DOI matcher).** `A. M. Sirunyan et al., JHEP 03 (2019)
  082` reads Sirunyan (before: no author, so the title-less JHEP reference was not identified by its
  volume and page). A list number is set aside also as `[1]Smith`, `1.Smith`, before a particle
  (`[1] van der Berg JH`, which read `JH`) and bare before an author entry (`1 Smith J,`); a title
  opening with a number (`10 Simple Rules`) is not a list number.
- **Cross-script surnames need the vowels (matcher and deduplication).** The loose romanisation
  compared a Cyrillic or Greek surname with a Latin one by consonant skeleton only, so `Мартин`
  matched `Morton` (`compareAuthors(['Мартин, А.'], ['Morton, A.'])` was 1, now 0). The vowels must
  now agree within one edit per four letters, final vowels set aside: `Dostoevsky`/`Dostoyevsky`,
  `Иванова`/`Ivanov`, `Петровская`/`Petrovsky`, `Горбачёв`/`Gorbachov` still match.
- **`splitAuthorList` keeps an organisation whole.** `Department of Health and Human Services`,
  `National Academies of Sciences, Engineering, and Medicine` and `Centers for Disease Control and
  Prevention` are one author (before: 2, 3 and 2). A given part with initials no longer joins a
  name before `;`, `&` or "and": `Smith and Jones J` and `Department of Health and Smith J` are two
  authors (before: one, `Smith, Jones J`).
- **`parseName`: a separate `d` is an initial.** `D Smith` and folded `d smith` are surname `smith`,
  initials `d` (before: surname `d smith`), so `compareAuthors(['D Smith'], ['Smith, D.'])` is 1
  (was 0.75). `D'Angelo` (one token) and `d angelo m` keep the particle; a folded `d angelo` alone
  also has its particle reading in deduplication (0.75 against `D'Angelo, M.`, as before).
- **`Garcia Marquez G.` in deduplication.** `parseName` still reads it like `Smith John A.`
  (surname `garcia`, round 11); deduplication now also tries the two-word surname, at most 0.75:
  against `Garcia Marquez, Gabriel` or `Gabriel Garcia Marquez` 0.75 (was 0).

### Owner decisions (2026-12-18)
- **A conflicting first initial rejects (DOI matcher, d-84296a; owner: "Reject any conflict").**
  Before, a shared surname matched whatever the cited initial (`Smith, J. A.`, `Smith JA` and
  `J. A. Smith` were accepted for a record by Karen Smith, while `John Smith` was rejected). Now a
  cited first initial that is not the first letter of any given name of the record person(s) of
  that surname gets `authorCheck: 'mismatched'` and a reason starting `Initial mismatch:`. A middle
  name counts (`Sinclair J` vs I. J. Sinclair matches), each part of a hyphenated given name counts,
  letters are folded (`Novak, S.` = Šárka) and compared across scripts by loose romanisation; a record
  person with no given name decides nothing; written-out given names (`Smith, John`) are not read by
  this rule. Evidence: in 3,836 real reference/record pairs, 11 had a different first initial, 7 of
  them the right paper (0.18%); under this rule 5 of those 7 are now rejected (Tsvetkov, Yang, Kato,
  Nyíri, Reichenbach; Sinclair keeps its match on his second initial, Ott was already rejected for
  the year). Those were first authors; the rule reads co-authors too. Replaying all 4,027 real
  reference/record pairs (review round 2), it rejects 14 pairs accepted before (0.35%): the 5 above,
  and 9 where a co-author's initial differs: typos (`Prosser, P.` for Michael Prosser,
  `Rodríguez-Pacheco, R.` for J.), author lists garbled so the initials shifted to the next name
  (`Haupenthal DPDS, ... de Haupenthal B`, `Camp D, Martinez-Gomez HJMO`), and lists naming an
  author the record does not (`Cheng, S. Z.` against Xianghong Cheng). Each is rejected with
  `Initial mismatch:`. Of 47 real same-surname, other-initial wrong candidates, the 1 accepted (Singh) is now
  rejected. **What a consumer sees:** for a likely typo ("if it's a typo, should be flagged"), when
  the initial is the only failing check, `findDOIFromReferenceDetailed` returns a new optional
  `flags` entry `{ code: 'author_initial_conflict', detail, doi, author: { surname, citedInitial,
  recordGiven } }`; the candidate is in `rejected`. Three tests that accepted a conflicting initial
  only as a side check now give the stand-in record the cited initial (rounds 11 and 17, the 0.2.x
  year parity set), and the test helper that gives a synthetic record its cited author's given name
  now finds that author when the record writes the family another way (`VanDyke`/`Van Dyke`,
  `Mueller`/`Müller`, `Иванов`/`Ivanov`, `Smith-Jones` for `Smith`); before it gave such a record
  the placeholder `Q.`. The labelled report is unchanged (0 rows differ).
- **Comma-only author lists are flagged (DOI matcher, d-8b663f; owner: "should be flagged as an
  issue").** An author section of three or more comma-separated single capitalised words with no
  initial (`Smith, John, Jones, Kate`, `Smith, Jones, Brown, Lee`) cannot tell surnames from given
  names: the author check is now `not_comparable` (title and year decide) and the outcome carries
  `flags: [{ code: 'ambiguous_author_list', ... }]`. Before, it matched on one shared surname
  (`Smith, John, Jones, Kate` accepted a record by Zoe Smith and Liam Brown) or rejected the right
  record (`Smith, Jones, Brown, Lee` read as two persons). Evidence: none of 10 style-guide entries
  across 8 styles produces either shape, and none of 4,122 real references has it. MLA `Smith, John,
  and Kate Jones` (9 real references) and `Smith, J., Jones, K.` are unchanged.
- **`S. R.`, a one-letter surname or two initials (d-9cb5d6): no change** (owner decision).
- **Deduplication follows the matcher on two-word surnames (d-86f43a; owner: "Dedup follows the
  matcher").** One word of a surname of two words or more (Spanish, Portuguese: `López de la Torre`) with given names or initials
  that agree on both sides is the same author: `compareAuthors(['García D.'], ['García Dauder,
  D.'])`, `Vedor J. E.` / `Ereiras Vedor, J. E.`, `Ruiz, M.` / `Hernández Ruiz, M.` are 1 and such
  pairs merge at the README weights (before, they were kept apart; `Ruiz` / `Hernández Ruiz` was
  measured at similarity 0.600). A particle is not such a word; a missing or
  conflicting given name keeps them apart, so the owner-labelled `Maria Garcia` / `Mario Garcia`,
  `Wang Li` / `Wang Lin`, `John Smith` / `Jon Smith`, `Anna Mueller` / `Anne Mueller` stay different.
  Evidence: 15 of 37 real space-separated double surnames (41%) were cited with one of the two
  words; the matcher accepted 14 of them. The labelled report is unchanged (0 rows differ).
  The other side of this decision: two different people sharing a first surname and an initial
  score 1 too (`García, G.` for Gabriel García, 10.1039/c2dt12187e, and `García Márquez, G.`,
  10.22201/fpsi.20074778e.3.2.6.46095); title and year still decide whether two references merge.

### Review fixes (consult round 6, real references)
- **A surname that is a particle alone is read for the initial check.** `Le, T. T.` (Thanh Thao Le,
  10.54517/esp.v9i3.2261) against Hao Van Le (10.52296/vje.2023.283) was `author: matched`; the
  initial conflict is now seen when the record's family name is exactly that word (`Le`, `De`).
- **Organisation acronyms take no initials.** `EC, IMF, OECD, UN and World Bank` was three authors
  (`EC, IMF`, `OECD, UN`, `World Bank`); now five. `IMF, OECD, UN, and World Bank` is four. Two
  acronyms from a closed list of intergovernmental and public bodies (`EC`, `IMF`, `OECD`, `UN`,
  `WHO`, ...) after a comma are two organisations; one alone still takes initials (`UN, K.` is
  Kheang Un, 10.1177/0192512111417120; consult round 7).
- **Round 4 regression fixed:** four-capital words were read as initials everywhere, so in `VAN DER
  BERG KH` the word `BERG` was taken for initials; four initials are now read only after a surname.

### Release review fixes
- **A skipped initial check is counted.** `DoiSearchOutcome.initialsNotRead` (`order`, `noInitials`,
  `recordGiven`) counts the record surnames found in a reference whose initials the check did not
  compare, so a skipped check is not read as a passed one.
- **A record group no longer overwrites an initial conflict** (d-f55e34): `Smith, J. et al. [Open
  Science Collaboration]` against Karen Smith and the group was rejected with `Initial mismatch:` but
  showed `author: matched`; it now shows `mismatched`. The one-letter-surname rule is guarded the same way.
- One definition each: the initials patterns (`src/util/initials.ts`, pinned by a parity test),
  `editDistance` and the organisation acronym list (`src/util/surnames.ts`).

### Review fixes (consult round 8, real references)
- **The surname `Al` is read.** `Taşkın, Z. & Al, U.` (Umut Al, 10.1108/OIR-07-2018-0217) against
  Arzu Al (10.14782/ipsus.623254) was `author: matched`, because `al` was taken for "et al.".
- **`UNICEF, WHO` is two authors** (a 2019 UNICEF-WHO estimate cited that way); it was one name.

### Withdrawn in consult round 9 (real counter-example)
- A round-8 rule read four capitals after a surname's comma as initials (`Kerr, AAFS`). It also read
  the journal in `Bibbins-Domingo, NEJM 2010;362:590` as initials and rejected the right paper
  (10.1056/NEJMoa0907355). Withdrawn; `Kerr, AAFS` is listed under Known.

### Withdrawn in consult round 7 (real counter-examples)
- Two round-6 rules were taken out because each broke another real reference: four undotted
  capitals read as initials in deduplication (`Gioia SMCL`) also read `Walter van BEEK` (a surname
  in capitals, UQAM citation style) as initials, and `<Word> and <Organisation>` read as one
  organisation (`Food and Agriculture Organization of the United Nations`) also joined `Gallup and
  Lumina Foundation`. Both shapes behave as in round 5 and are listed under Known.

### Review fixes (consult round 5, real references)
- **The Cyrillic initial rule reads abbreviated given names only.** Round 3 let `Smith, J.` agree with
  Ian Smith (10.1111/fcre.12553); now only a two-letter `Ia.`/`Ya.`/`Iu.` agrees with `Y`/`I`/`J`.
- **Organisations that repeat a word stay whole.** Round 4 split `Division of Mental Health and Mental
  Retardation Services` and `Commission for Mental Health and Mental Retardation Services`; a tail
  is now its own body only when it also ends in a country.
- **Initials alone do not join across "and".** `UNESCO, UNICEF, and WFP` was two authors (`UNICEF,
  WFP`); now three.
- **The words of an opening group name are no person.** `Cholesterol Treatment Trialists,
  Collaboration.` still read `Trialists` as a surname after round 4 and the right record
  (10.1016/S0140-6736(18)31942-1) was rejected; now accepted, author `not_comparable`.
- Not a defect: `Wigner, J. (1960)` (Jenő Wigner) for Eugene P. Wigner (10.1002/cpa.3160130102) is
  rejected with `Initial mismatch:` (owner's rule); no flag, because the title check fails too.

### Review fixes (consult round 4, real references)
- **Collective bylines are group authors.** `GBD 2019 Diseases and Injuries Collaborators`
  (10.1016/S0140-6736(20)30925-9), `GBD 2016 Neurology Collaborators` (10.1016/S1474-4422(18)30499-X)
  and `Cholesterol Treatment Trialists, Collaboration` (10.1016/S0140-6736(18)31942-1) were read as
  persons (`GBD`) and the right records, which list the members, rejected; `Collaborators`,
  `Trialists` and `Investigators` are now group words.
- **Compare-back counts two cited persons with one surname (d-126965).** `Chen L, Chen P, Lin Z`
  (10.1109/ACCESS.2020.2988510) was read as two names, so the three-person compare-back did not run;
  13 references in the real-pair replay had this shape.
- **Initial conflicts are read for four initials.** `Martinez-Gomez HJMO` against N. Cecilia
  Martinez-Gomez (10.1007/s00775-020-01752-9) is now named in the `Initial mismatch:` reason.
- **Organisations after "and".** Round 3's country rule split `Department of Health and Social
  Services Northern Ireland`; now three words or more that repeat a word of the organisation before
  them name a body of their own (`Department of Health and Public Health England` → 2), others join
  (narrowed in round 5).
- Refuted: `Tian Xia, S. C. & Tao, S.` (10.1080/09500340.2019.1609614, by Tian Xia, Shubo Cheng and
  Shaohua Tao) is rejected with `Initial mismatch:`; the citation as published gives Tian Xia the
  initials S. C. and drops Cheng, so it is a wrong citation, which the owner's rule rejects.

### Review fixes (consult round 3, real references)
- **A romanised Cyrillic `Ya`/`Ia`/`Ja` is one initial.** `Sinai, Y.G.` for 10.1016/0021-8928(62)90149-1
  (deposited `Sinai, Ia.G.`) was rejected with `Initial mismatch:`; now accepted.
- **Vancouver entries with four initials, or a particle and an initial after them.** `Gioia SMCL,
  Babinski M, Weiss DJ, Kerr AAFS` (10.1016/j.atmosres.2010.08.016) and `Gomes LE de O, Correa LB,
  ...` (10.1016/j.marpolbul.2017.04.056) were read wrong and the right records rejected; now matched
  (d-0b4ecd). In the replay of 4,027 real reference/record pairs, 9 right records rejected since
  before 0.10.0 are now accepted (`Aguiar VM de C`, `Richard E da C`, `Khyrul WAKM`, ...); with
  the group fix the replay rejects 119 (115 at 0.9.x's reading, plus the 14 initial differences,
  minus these 10).
- **`Department of Health and Public Health England` is two authors** (one after round 2).
- **Hyphen- and slash-joined surnames in deduplication follow the matcher.** Round 2 kept
  `Andrews, J.` and `Andrews-Hanna, J.` apart; the DOI matcher accepts `Andrews J` for a record by
  Andrews-Hanna, and `normalizeAuthorName` removes the hyphen before deduplication sees it, so the
  round-2 rule is withdrawn (owner decision: deduplication follows the matcher). Different people
  sharing one word of such a surname and an initial score 1, as with `García` / `García Márquez`.

### Review fixes (consult round 2, real references)
- **A word Crossref filed in the family field counts as a given name (initials rule).** Records
  with family `Leslie Dutton` / given `P.` (10.1016/S0076-6879(78)54026-3, cited `Dutton L`), family
  `Malvern Karidozo` / given `Ferrel V. Osborn` (10.4172/2332-2543.1000144, cited `Karidozo M`),
  `Santos Silva` / `A.` (10.1111/arcm.12020, cited `Santos SA`), `García Dauder` / `Silvia`
  (cited `García D.`), `Latif Anas` / `Abdul` (cited `Anas LA`) and `Dubuc Messier` / `Gabrielle`
  were rejected by the first version of the rule; now accepted. Of the 21 extra rejections that
  version gave in the real-pair replay, 7 are accepted again: these 6, and `Schlemm, I., Charles, E.`
  for Charles E. Schlemm II (family `Schlemm II`).
- **A record group the author section opens with is matched.** `DDD study et al.` against
  10.1038/s41431-018-0281-5 (author `DDD study` and 44 persons) was rejected (`Study` is no group
  word); `UNESCO, World Bank, United Nations Children's Fund` against 10.54675/JLUG7649 was
  `not_comparable`. Both now `matched`.
- **Up to four words of an organisation after "and".** Round 1 split `Department of Education and
  Early Childhood Development` in two; after the word "and" up to four words join again, after `&`
  or a comma two.
- **Compare-back and wrong author lists.** A reference whose author list is wrong for the paper it
  cites (`Bhuiyan SA, Croft BJ, Burgess LW, ...` for 10.1094/PHYTO-05-21-0221-RVW, by Bhuiyan,
  Magarey, McNeil and Aitken) is rejected (`Author mismatch`) although title, year and pages agree:
  the reference is wrong, as the owner's rule wants it reported. Unchanged.

### Review fixes (consult round 1, real references)
- **An organisation of three words after `&` or a comma is its own author (`splitAuthorList`).**
  `Department of Health and Social Care & Public Health England` was one author and `Department of
  Health, Public Health England, and NHS England` two; now two and three. The rest of an
  organisation's name joined to the one before is one or two words (`Human Services`, `Social Care`,
  `Engineering`).
- **A title-first reference whose title is a comma list is not flagged.** `News, Notes, and Queries.
  Medical History, 43(1), 111–113 (1999).` (10.1017/S0025727300064759, no author) was flagged
  `ambiguous_author_list` and its title read as authors; the flag and the `not_comparable` author
  reading now skip a reference that opens with the found record's title.
- **A group author followed by `et al.` is compared.** `International HapMap Consortium et al.`
  against 10.1038/nature02168 (group `†The International HapMap Consortium`) was `not_comparable`;
  now `matched`, as `International HapMap Consortium, et al.` already was.
- **The `author_initial_conflict` flag says the initials differ, not that the reference is wrong.**
  The cited initial can be a name the author also uses (Kristóf J. C. Nyíri cited as `Nyíri KJC`);
  the docs no longer call it a typo for certain, and say the year or title check may be
  `not_comparable` on a flagged candidate.

### Measured, not changed
- **Title word stems on long titles (d-1721e0).** Turning the stems off changes one labelled verdict
  of 1093 DOI rows, a right accept of a nine-word title written `hepatiti` for `hepatitis`, which it
  turns into a wrong reject; no labelled verdict is wrong because of a stem. Stems stay on for every
  title length.
- **`sameSurname` vs the DOI matcher (d-86f43a).** Giving `sameSurname` itself the matcher's
  whole-word rule made 4 owner-labelled deduplication pairs merge (`Maria Garcia` / `Mario Garcia`:
  the whole name read as a surname held `Garcia`), so `sameSurname` is unchanged; deduplication
  applies the rule only with agreeing given names on both sides (see Owner decisions).

### Known
- A four-capital word right after a surname with no comma is read as initials (`Gioia SMCL`), so a
  journal written that way (`Smith NEJM 2010`) can give an initial conflict; no real reference of
  that shape was found (consult round 9, constructed).
- The DOI matcher reads an organisation acronym as a group only when it opens the author section and
  names the record's group (`UNICEF` against author `UNICEF`); elsewhere it is read like a surname.
- Four undotted initials (`Gioia SMCL`) score 0.5 against `Gioia, Simone M.C.L.` in deduplication,
  because `Walter van BEEK` is the same shape with a surname in capitals; whole references still merge
  on title and year. `Food and Agriculture Organization of the United Nations` and `Food and Drug
  Administration` are split in two, because `Gallup and Lumina Foundation` is two organisations.
- Four capitals after a surname's comma are not read as initials, so `Kerr, AAFS` against Norbert L.
  Kerr (10.1207/s15327957pspr0203_4) gives no initial conflict: `Bibbins-Domingo, NEJM` is the same
  shape with a journal abbreviation.
- One-letter surnames in deduplication (`R SK` vs `R Shakthi Kiran` vs `r s k`; 4 labelled missed
  merges) are unchanged: `parseName` cannot tell `R Shakthi Kiran` from `J Smith`.
- A comma list of full names (`Smith, John, Jones, Kate`) is still split at every comma in
  deduplication: it cannot be told from a list of four surnames (`Smith, Jones, Brown, Lee`). The DOI
  matcher flags it (see Owner decisions).
- A word of the record's family beside the cited surname counts as a given name (round 2), so
  `Ruiz, J.` agrees with a record by Ismael Jiménez Ruiz; title and year still decide (real records
  10.1038/srep04338 and 10.1080/07399332.2017.1289211 differ in both).
- `Smith, John` and `John Smith` against Karen Smith still differ (accepted and rejected): the
  initials rule reads initials only, and a written-out given name after a comma cannot be told from
  a second surname.

## 0.9.0 — 2026-12-17

Matching: which record is the same work. A preprint and its published version, Part I and Part II,
a correction notice and its article, and a one-word title were each accepted as one work, or
merged as duplicates, because every word of one appeared in the other.

### Changed
- **A preprint record is not the DOI of a reference to the published version.** A Crossref
  `posted-content` record of subtype `preprint` (or none) is rejected for a reference that cites it
  in a journal the preprint record does not name (its institution, publisher, group title or
  container title). The rejection reason is `Version mismatch: the record is a preprint and the
  reference cites it in "..."`. Real records: the PsyArXiv preprint of Many Labs 2
  (10.31234/osf.io/9654g) for a reference to the AMPPS article (10.1177/2515245918810225), and the
  bioRxiv preprint 10.1101/2020.03.22.002386 for the Nature article; both were accepted in 0.8.0.
  A reference to the preprint still gets the preprint; a record of another posted-content subtype
  (a report, a reply) is not judged. **What a consumer may see:** fewer DOIs for references that
  cite a journal version that Crossref returns only as a preprint. Not changed: a journal record
  for a reference that cites a preprint server is still accepted (an open owner decision; Crossref
  holds no arXiv records).
- **One part reader for matching and deduplication.** "Part I", "Part 12", "Part XII" and
  "Part B" are read the same way by the DOI matcher and by `calculateSimilarity`; "Part XII" and
  "Part 12" are one part, a letter part and a numbered part are two.
- **Deduplication keeps two works apart.** `calculateSimilarity` scores just under the threshold,
  as for two different DOIs, when the two titles name different parts of a series, or when one is
  a notice (`Corrigendum: <title>`, `Erratum to: ...`, `Retraction notice to "..."`) and the other
  is not. The consumer passes titles lowercased with the punctuation removed, so the notice is also
  read in that form, when the notice word is followed by exactly the other title
  (`corrigendum <title>`); a title that only opens with the word (`correction for attenuation ...`)
  is not a notice. In the labelled set this fixes 21 false merges (19 Part I/Part II pairs, 2
  notice pairs).
- **`findDuplicateGroups` never puts two works in one group through a third reference.** Pairs are
  joined from the most similar down; a pair is left out when joining it would put two references
  with different DOIs, different parts, or a notice and its paper in one group. A reference without
  a DOI that is close to both joins the side it is closer to. Before, transitive closure joined
  both into one group. **New:** `DuplicateGroupingDiagnostics.notJoined` counts the pairs left out
  (optional in the type, always set when a diagnostics object is passed).
- **A DOI written only as a doi.org link is a DOI for deduplication.** When `doi` is empty, a
  doi.org link in `url` (read by the shared link reader: `www.`, `dx.`, default ports) is compared;
  a publisher page in `url` is not. It also counts toward `scoreMetadataCompleteness`.
- **A one-word record title is compared back.** A record titled "Data" was never compared, so any
  reference by the same authors in the same year took its DOI ("Data trends now"). The reference's
  own title must now be mostly the record's (the 60% allowance used for longer titles), and that
  mismatch is not softened by the short-title allowance.
- **The author check is `not_comparable` only when no record author could be compared.** A record
  listing two Han-script authors and "Jones", against a reference by Smith, was `not_comparable`
  (the other-script authors were the majority) and accepted on its title alone; it is now
  `mismatched`.
- **A journal name is not read as title words.** The reference's journal name (the record's
  container title, written after the title) no longer supplies words to the title check, so a
  record whose title shares words only with the journal name ("Journal of Neural Networks") is not
  accepted; a reference whose own title has two or more words the record lacks is rejected, and the
  short-title allowance no longer softens that.
- **Invisible format characters inside a word.** Every invisible format character (Unicode
  category Cf: soft hyphen, zero-width joiner and non-joiner, byte-order mark, direction marks,
  tag characters and the rest, 170 in all) is removed inside words before matching, on the
  reference and the record side; before, 18 were and the other 152 split the word in two (a PDF
  extraction leaves them). U+200B ZERO WIDTH SPACE is still a word boundary. **New export:**
  `withoutInvisibleInWord(text)`.
- **Syriac and Arabic optional marks.** Syriac vowel points and other optional Syriac marks
  (U+0730–074A) and the Arabic marks U+08CA–08D2 fold away, as Hebrew points and Arabic harakat
  already did.
- **Kana voicing marks are not letters of their own.** The title word-length rules count a voiced
  kana (が, パ, halfwidth ｶﾞ) as one letter, as its unvoiced kana. Hangul is still counted by its
  letters (a two-syllable word is five), so one-syllable Korean words (및, 수) are not distinctive
  title words; Korean references still match their own records. **New export:** `matchLength(word)`.
- **A reference written without a title.** A reference that gives authors, year, volume and page
  but no title (physics, chemistry: "Perdew JP, Burke K, Ernzerhof M (1996) Phys Rev Lett 77: 3865")
  is matched when its authors and year match, the record's volume and first page are written
  together (also "77 (1996) 3865", "B45, 13244", issue first "JHEP 03 (2019) 082", "JCAP 04, 003
  (2019)", leading zeros),
  an issue written with them is the record's, and the reference has no sentence-case title of its
  own; the title check is then `not_comparable`. The journal need not be written. Before, no DOI
  was returned. JHEP reuses article numbers across issues (10.1007/JHEP03(2019)082 and
  10.1007/JHEP11(2019)082): the issue decides.
- **Grouped references "(a) ...; (b) ...".** A new reader, `subEntries(text)`, splits a grouped
  reference after any list number ("21. (a)", ACS "(12) (a)", Wiley "a) ... b)"). The lookup
  searches for and matches sub-entry (a), so its label is no longer read as an author; the text of
  every later sub-entry (labels (b) to (z); a bare list number "4 (a)", a lead-in ending in "see" or a colon
  ("For selected reviews, see: (a)", "See, for example: (a)", ". See also: (b)"; one without "see"
  only when (b) follows), a "[PubMed: ...]" note between labels, a short bracket in a lead-in
  ("cyclopenta[b]indoles, see:"), spaces inside a label ("( j)"), and a first sub-entry opening
  with a digit or a web address are read too) is returned in the new `DoiSearchOutcome.otherSubEntries`,
  not looked up.
  A later sub-entry may be another article (ACS "(a) Becke ... (b) Lee ...") or a notice about (a):
  **a consumer that wants every cited work checked must look each one up**. Real cases: Fournier and
  Boroukhovskaia (2004), refs. 11, 13 and 21, which returned no DOI in 0.8.0.
- **Part words in other languages.** German Teil, French Partie, Spanish/Italian/Portuguese Parte,
  Dutch Deel, Norwegian/Swedish/Danish Del, Polish Część and Russian Часть are read as "Part" by matching and deduplication: "Teil 1" and "Teil
  2" (10.1002/cite.201100002, 10.1002/cite.201100003) were one work.
- **Notice names in other languages.** APS's "Publisher's Note: ..." and "Corrección en el artículo
  de ...", "Fe de erratas", "Berichtigung", "Korrigendum", "Rectificatif", "Errata corrige",
  "Retractación", "Rétractation", "Retratação" and "Retratação pública", Rettelse, Rättelse, Helyesbítés, Sprostowanie, Rettifica, Correctie,
  Исправление, Поправка and 勘误 (and German "... zu:", Russian "... к статье", and the Chinese
  full-width colon, brackets and full stop, "勘误：") are notices, and so is "Addenda" (the plural
  of Addendum: a citation of Springer's 10.1134/S0005117916010070 returned the original paper). A
  notice sentence appended after a complete citation ("... 57 (1975) 291-323. Addenda to our paper
  ...", a dissertation's entry for 10.1007/BF00261375) is a note, and the entry cites the paper. A
  notice titled in another language matches its English citation (PubMed's
  "[Correction in article by ...]"), in matching and in deduplication
  (also with punctuation and accented letters stripped). Real cases: 10.1103/PhysRevE.88.039904 was
  accepted for a reference to the article it corrects; 10.1016/j.recesp.2020.09.041 was not read as
  a notice.
- **One year range.** `isValidReference` reads years in the same 1500–2099 range as the year
  readers.

### Tests
- The labelled set's DOI candidates are now coherent records: a swapped-in candidate's URL is its
  own DOI's (520 of 1,093 candidates had pointed at another work), and a preprint candidate is a
  full PsyArXiv record. A new test fails if any candidate's DOI and URL disagree. Wrong accepts in
  the labelled set: 44 → 3 (the 3 left are one-letter surnames, "R SK").
- Held-out check of notice/work matching on 22 published references (10 retraction-notice
  references, 12 retracted works, live Crossref): 21 correct DOIs, 0 wrong, 1 no DOI (a notice
  cited with no year, author or title).
- Each change has a test that failed on the code before it, except the Korean title check and the
  year-range parity test (the latter shown failing when only one copy of the range was narrowed).

## 0.8.0 — 2026-12-11

Years, read as a set. Every earlier attempt read ONE year from a reference, and a reference holds
other year-like numbers (a year in the title, an access date, a page number, an erratum's date);
whichever single number a rule picked, some real shape picked the wrong one, and a wrong year
rejects the right DOI. The 0.3.0 attempt failed review six times and was withdrawn.

### Changed
- **The DOI matcher's year check compares sets.** A candidate passes when any year the reference
  gives is within one year of any of the record's dates: `published`, `published-online`,
  `published-print` and now `issued`. Before, the reference's first year-like number was compared
  with the record's first date only, so "Smith J. The 2008 financial crisis. J Things. 2015;3:1-2."
  rejected the right 2015 record (the title's 2008 was read), and an online-first date rejected
  the print year a reference cites. A year after `Accessed`, `cited`, `Retrieved`, `viewed`,
  `updated`, `modified` or `downloaded` (or `Consulté`, `Consultado`, `Abgerufen`, `Zugriff`,
  `Geraadpleegd` and the like) within about 30 characters in the same clause is not counted, nor a
  year in a linked-notice note (`Erratum in: JAMA. 2005;...`), unless it is the year the 0.2.x rule reads.
  Standalone years from 1500 are read (a bare `1859` was not a year), and a number glued to letters
  (`HiSeq2000`, `NCI-H1975`) or a decade (`1990s`) is not. A record dated only by `issued` is now
  compared rather than passed as `not_comparable`. The rejection reason names every year compared:
  `Year mismatch: reference has 2008, 2015, but DOI result has 2011, 2012`.
  **Every candidate 0.2.x accepted on a year it read is still accepted**, except on a year it read in a
  linked erratum note (the 0.2.x pick, read without that note, is always in the set;
  `tests/parity/yearRules02.test.ts` checks it over the shapes six review rounds raised). **What a
  consumer may see:** a candidate is now accepted where a dated parenthetical in a title gives its
  year ("Aftershocks of the Tohoku earthquake (2011, March 11). Nature 521 (2015)" admits a 2011
  record), if its authors and title also match; and a reference with only a pre-1900 bare year, or
  a record dated only by `issued`, can now be rejected on the year. A page or article number from
  1500 to 2099 (`2019;393:1789-1858`) also enters the set; it can only admit a record whose
  authors and title match too.
- **A notice is matched only to a reference to a notice, and a work only to a reference to a
  work.** A correction, erratum or retraction notice shares the authors, the title and often a year
  within one of the work it is about, and the search returned whichever came first: reading years
  as sets let "Mokdad AH, ... Actual causes of death in the United States, 2000. JAMA. 2004 ...
  Erratum in: JAMA. 2005 ..." (the NLM example) be matched to the 2005 correction, and a reference
  to the 2025 ApJ erratum of a 2019 article be matched to the article. A record titled as a notice
  (`Correction: ...`, `Erratum: "..."`, `Editorial retraction`, `Withdrawal notice to ...`, `...—Correction`) now needs the
  notice word in the reference, and a reference whose title opens as a notice no longer matches an
  ordinary record. The rejection is a title `mismatched` with the reason `Notice mismatch: ...`.
  Withdrawal notices count too (`Withdrawal notice to '...'`). This also fixes two known errors of
  the labelled set (a `Corrigendum: <title>` notice and an Elsevier withdrawal notice accepted for
  their articles).
  A record is also a notice when its Crossref `update-to` names another work as retracted,
  withdrawn, removed or of concern: this finds the ACS `Withdrawal of <title>` notice, IUCr's
  `Retraction of articles`, and retractions that repeat the article's title (Springer, Wolters
  Kluwer), each of which had been returned for the article. IEEE's `Notice of Retraction: ...`
  record names itself and stays the paper; `Retraction of fibrin clots ...` has no `update-to` and
  stays a work. A Spandidos retraction notice titled `[Retracted] <title>` (10.3892/ol.2018.7943)
  matches a reference writing `Retracted` just before that title, bracketed or not. Consult round 4: the notice word must be a
  whole word, written in the reference more often than in the record's title apart from its notice
  mark, so `(retracted)` after an article's title (the NEJM 2020 notice 10.1056/nejmc2021225 had
  passed for a Turabian citation of the article) and `retractor` (10.1111/pan.13304 against its
  article) no longer match a notice; `Erratum for <authors>, <title>` (mBio 10.1128/mbio.00694-16)
  is a notice; bracketed translated titles such as `[Retraction of processes ...]` (PubMed
  3390581) and `[Correction in article by Bonanad et al. ...]` (10.1016/j.recesp.2020.09.041) are
  neither a notice nor a linked note and are no longer cut. Consult round 5: the word is bounded on
  both sides (`Journal of Correctional Health Care` had counted as `correction`, so the 2023
  correction 10.1089/jchc.2022.29022.correx passed the notice check for the 2020 article);
  `[Erratum: Phys. Rev. Lett. ... (2014)]` and `[errata in West J Med ...]` are linked notes, so
  their year no longer joins the reference's years; ICMJE's `[retraction of Garey CE, ...]` marks a
  reference to the notice again. Consult round 6: IEEE's plural `Corrections to "..."` is a notice
  (10.1109/access.2024.3430149 had passed for the article 10.1109/access.2024.3376441), and a
  closing physics `. Erratum: Phys. Rev. Lett. 113, 119901 (2014)` is a linked note, so the 2010
  article's reference is no longer read as a reference to its erratum. Consult round 7: the plural
  counts only before a quoted title, so Wegner's article `Corrections to Scaling Laws`
  (10.1103/PhysRevB.5.4529) is not a notice; the closing erratum note may also give the year before
  the page (`Phys. Rev. Lett. 113 (2014) 119901`) or cite `ibid.` (`Erratum- ibid. 71:129901(2005)`).
  Consult round 8: the plural also counts as `Corrections to:` (Springer, 10.1007/s10295-018-2036-2,
  had passed for its article), but not as `Corrections:` (round 9: the journal `Corrections: Policy,
  Practice and Research` and a textbook of that name are works); an erratum titled just
  `Erratum` keeps its own citation (`WYSESSION, M. Erratum. Nature 381, 562 (1996).` had been cut
  to the author); an erratum note may also follow the page with no period, in brackets, with an
  issue `no.` (EPJ C 2018: `105 (2010) 011101 Erratum: [Phys. Rev. Lett. 113 (2014) no.11, 119901]`);
  Consult round 10: a record titled `Corrections`, `Corrections: ...` or `Corrections to ...` is a
  notice when Crossref links it as a correction of another work (Wiley 10.1002/rnc.4799 had been
  returned for its article 10.1002/rnc.4067; Nature 10.1038/525439a, Hepatology 10.1002/hep.31021,
  CHEST 10.1378/chest.141.6.1645), and `Corrections to <Surname> et al.` is a notice title; a
  sub-entry `(b) Erratum (1997) ...` keeps its citation, and (round 11) does not make the grouped
  reference a reference to a notice, so its `(a)` article passes the notice check (the lookup of
  such a grouped entry still fails on its author list, as before 0.8.0); a reference that is only a
  labelled notice, `(a) Erratum: Phys. Rev. Lett. 78, 1396 (1997)`, still reads as citing a notice
  (release review; red run on 3db90dc: 1 of 2 failed);
  and the 0.2.x year pick no longer reads an erratum note, so a 2014 erratum
  candidate no longer passes the year check for a 2010 reference that carries the note.
  A reference saying it is the notice (`Retraction of: ...`, `(Retraction of 351,
  637, 1998)`) no longer matches the article, and AMA `Published correction appears in ...` notes,
  trailing or in brackets after the title, are not part of the reference (consult rounds 2-3). The
  reason is `Notice mismatch: ...` unless a year or author mismatch is reported first.
- **A quoted title ends at its closing quote.** `"Faux Reality Detector", 10th International
  Conference ...` read the venue as title words and rejected the right record (a real publication
  list entry); the opening quote also ended the title at its first word.
- **`compareYear` compares every year each value gives.** `"(2019)"` and `"2019"`, `"c. 1984"` and
  `"1984"`, `"1781/1998"` and `"1998"` now score 1 (they scored 0); any two values giving no year
  (`"in press"` against `"in press"`, or `"n.d."`) score 0.5 like two empty years (they scored 0). No pair scores lower than before.
  `scoreMetadataCompleteness` counts a year by the same reading.
- **`isValidReference` reads a Vancouver reference.** Authors written `Smith J,` or `Smith JA.` and
  a year in the Vancouver slot (`Lancet. 2019;393:1`, `2019 Mar 3;393`) or a closing IEEE `, 2015.`
  now count; "Smith J, Jones K. Trial outcomes. Lancet. 2019;393:1" was rejected as not a
  reference (as in 0.2.x). Month ranges (`2019 Jan/Feb;27(1)`), capitalised particles (`De Marchis
  GM`), IEEE authors (`A. Smith and B. Jones,`) and a bracketed list number (`[12] `) are read
  too, and a figure or table label with a letter (`Table A.`, `Figure S2`) is main text: the CDC
  caption "Table A. Life expectancy at birth ...: United States, 2019" had passed as a reference.

### Evidence
- Red run on v0.7.0: the new `tests/parity/yearSets.test.ts` failed 13 tests (every year, `compareYear` and Vancouver case) and passed its 14 controls (an access year, a year two away, main-text sentences, the 0.2.x scores).
- Red run on the consult round 10 commit (187b2d1): the consult round 11 test failed (the grouped `(a) ...; (b) Erratum ...` reference read as a reference to a notice).
- Red run on the consult round 9 commit (1fdbbeb): the three consult round 10 tests failed (the Wiley `Corrections:` notice returned for its article, the `update-to` plural titles not notices, the `(b) Erratum` sub-entry cut).
- Red run on the consult round 8 commit (d895088): the two consult round 9 tests failed (`Corrections:` opening a journal and a textbook title read as a notice, the EPJ C `011101 Erratum: [... no.11, 119901]` note kept).
- Red run on the consult round 7 commit (656b61d): the three consult round 8 tests failed (the Nature `Erratum` citation cut, `Corrections to:` not a notice, the erratum note's `(2014)` in the year set).
- Red run on the consult round 6 commit (dd9dfd6): the two consult round 7 tests failed (Wegner's `Corrections to Scaling Laws` read as a notice, the PNAS `Erratum- ibid.` note kept).
- Red run on the consult round 5 commit (2c70de4): the two consult round 6 tests failed (IEEE `Corrections to`, the closing physics `Erratum:` note).
- Red run on the consult round 4 commit (1b3b47b): the three consult round 5 tests failed (the `Correctional` journal name, the ICMJE `[retraction of Garey CE, ...]` entry, the physics `[Erratum: ...]` note).
- Red run on the consult round 3 commit (3bf3d44): the five consult round 4 tests in `tests/parity/noticeMatch.test.ts` failed (PubMed's bracketed `[Retraction of processes ...]`, the Bonanad bracketed title, the mBio `Erratum for` erratum, the NEJM `(retracted)` citation, the `retractor` article).
- Red run without the root comparison: the Spandidos test (`[Retracted] Pediatric sarcomas (Review)`, 10.3892/ol.2018.7943, against its own reference) failed; 18 right-DOI rows of the labelled set had been rejected the same way.
- Red run on the consult round 2 fix commit (d5f9890): the six new round-3 tests in `tests/parity/noticeMatch.test.ts` failed (the ACS withdrawal, the Schulz retraction and its own NLM reference, the Medicine retraction with no authors, the update-to test (an ACS withdrawal whose update-to names the article was not read as a notice), the bracketed AMA note); the records are the real Crossref metadata of the cited DOIs.
- Red run on the consult round 2 commit (99122a0): the three new round-2 tests in `tests/parity/noticeMatch.test.ts` failed (the AMA correction note, IEEE `Notice of Retraction:`, `Retraction of` / `Withdrawal of` titles); the withdrawal-notice test failed on 95b535f.
- Red run on the first 0.8.0 commit (8c63554): the new `tests/parity/noticeMatch.test.ts` failed 13
  tests (the JAMA correction and ApJ erratum pairs, the quoted title, three non-English access
  dates, month ranges, IEEE entries, the table caption) and passed its 6 controls. The records in
  it are the real Crossref metadata of the cited DOIs.
- The labelled release set (1,658 rows built from real Crossref records): 21 false merges, 4 missed
  merges, 23 wrong accepts (27 in 0.7.0: the notice rule fixed four, among them Science's
  `Editorial retraction` accepted for references titled `Editorial` and `Introduction`), 1 right
  reject. The set's rows that give a record another DOI now rename an `update-to` that named the
  record itself, so such a copy is not mistaken for a notice.

## 0.7.0 — 2026-12-10

Answers that are not whole answers, and the shared readers. A partial web answer, a fault in this
library, another site's "not found" page, or a reply in the wrong shape each read as a source's
answer somewhere; a few readers kept private copies that disagreed with the shared ones.

### Changed
- Only a 200 is a whole answer. Every source (Crossref, Unpaywall, Europe PMC, DOAJ, OpenAlex,
  OpenRetractions, the abstract sources) now reports any other success status (a 206 partial
  answer, 203, 204) as `http_error` with the status as `detail`. Before, a 206 carrying part of a
  body was read as the complete answer, so a cut-off reply could read as "not open access" or "no
  notices".
- A fault in this library or its setup (a `TypeError`, `ReferenceError`, `RangeError` or
  `SyntaxError` that is not a request error) is the new reason `internal_error`, in `Unavailable`,
  the expression-of-concern and the retraction reasons, and DOAJ. Before, it read as `network`,
  so a bug looked like "source unreachable". A `TypeError` with a `cause` (how `fetch` reports a
  network failure) stays `network`.
- Unpaywall: only Unpaywall's own 404 page means "no record" (`not_indexed`). Measured
  2026-12-10, Unpaywall answers every unknown DOI with its web framework's default "Not Found"
  HTML page; its title, heading and full sentence are all required (tags in any case, not
  inside a comment), served as `text/html`. A gateway serving that exact page cannot be told apart; both outcomes carry
  `complete: false`. Any other 404 (a proxy's page, a
  gateway's JSON) is `http_error`. Before, every 404 was `not_indexed`.
- Retraction: a reply that is not the source's answer is named as every other check names it.
  A 200 that is not the answer (no work record, a record of another DOI, an `updated-by` that is
  not a list, an OpenRetractions 200 without a JSON `retracted`) is `malformed_response`; a 404
  that is not the source answering, and any other status, is `http_error`. Before, all were
  `server_error`, and a status such as 403 read as `network`. `RetractionUnavailableReason` gains
  `http_error`, `malformed_response` and `internal_error`. **Consumers that switch on
  `server_error` to mean "the reply was unreadable" should also handle the two new reasons.**
- `validateDOI` (and `validateMultipleDOIs`) results carry `unavailable` when `valid` is false
  because no source answered: a 200 without a record, a record of another DOI, a 429, doi.org
  giving no answer, a link giving no DOI. A definitive "not registered" (Crossref 404 and doi.org
  404) carries none. Before, both read `valid: false`, told apart only by the error text.
- `checkReferenceForEOC(Detailed)` and `checkReferenceForReplies(Detailed)` take an optional
  `creds`, so their Crossref and doi.org requests send the caller's contact address. Before, they
  always sent the default address.
- Abstracts: Europe PMC takes the hit whose abstract is long enough to use, else the longest.
  Before, a short first hit ("Erratum.") hid a usable second record of the same DOI.
- Notice dates: `noticeDay` takes the `date-time`'s day when the `date-parts` give only its year
  or month (`[[2020]]` with `2020-03-05T...` is `2020-03-05`); the retraction date reads the same
  way. The expression-of-concern and replies checks pick their earliest notice with the new
  `compareNoticeDays`, which orders by the last day of the period each date names, then the
  finer date first. Before, a text sort put a year-only `2020` before `2020-03-05`, though it
  may be later. Neither order can tell which of two overlapping dates came first; the new one
  is stable; a date not on the calendar sorts last. The replies check's `replyDOI` and
  `replyDate` now name the same notice, the earliest; before, the first listed DOI was paired
  with the earliest date. A correction DOI listed twice keeps its dated copy.
- `formatDateParts` and `formatRawDateParts` read a date part written as digit text
  (`["2019", "3", "5"]`) as the number; any other text stays no date. The retraction date
  reader now uses them (it kept its own copy).
- Journal metadata:
  - One venue from one source. The journal name, ISSN and publisher now come from the
    strongest source that identifies the journal by a name or an ISSN: the attached Crossref
    record, then the DOI's OpenAlex record, then the reference text. Another source adds a
    missing field only when it confirms that source (an ISSN in common, or the same name, every
    word counting) and contradicts neither it nor what was added (ISSNs with none in common,
    or, with no ISSN in common, a different name: "Proc Natl Acad Sci U S A" and the full title
    share an ISSN); confirmation is checked against that first source alone, so a chain of
    partial matches cannot bring in a third journal. The DOI's OpenAlex record, when asked,
    adds its other ISSNs (a deposit may list only the print edition; with Crossref's name, ISSN
    and publisher it is not asked); the text adds ISSNs only to a venue with none. A Crossref or OpenAlex publisher with no journal completes the journal the
    other names. Before, each field was filled on its
    own, so one journal's ISSN sat beside another journal's name or publisher, and DOAJ and
    Beall's list screened different journals. Found over five review rounds as separate cases
    (a guessed, parsed or Crossref name beside the record's or the text's ISSN and publisher;
    a publisher-only record; a name-search hit; a chain through a shared ISSN; "Law and
    Medicine" taken for "Law Medicine"); fixed as one rule, and a test over every combination
    of three journals across the three sources checks it. **A text ISSN, name or publisher no
    longer fills a Crossref or OpenAlex venue it does not confirm, a DOI-bound publisher with
    no journal is not attached to the text's journal, and a Crossref venue the OpenAlex
    record contradicts takes nothing from it.** The name read from the text is kept apart
    from Crossref's, so a text publisher of the same journal is kept.
  - The DOI's OpenAlex record is asked whenever Crossref did not give all three fields.
    **The OpenAlex search by journal name no longer supplies an ISSN or a name.** It is asked
    only when the venue has a name and an ISSN but no publisher (and the DOI's record named no venue), and
    its hit must list one of the ISSNs held; it then gives the publisher. Journals share and
    vary names (OpenAlex lists "Annals of Internal Medicine", American College of Physicians,
    and another publisher's "The Annals of Internal Medicine"; one journal can sit in two
    records; citations write "PNAS, USA" or drop a "The"), so a name alone cannot say which
    journal was meant, and a look-alike's ISSN would reach the DOAJ and Beall's checks.
    **Consumer impact: a reference with no DOI and no ISSN now gets no ISSN** (v0.6.0 took one
    from the best name match), so `checkDOAJ` answers `no_issn` for it instead of checking a
    guessed journal. Before, a hit whose name merely contained the journal's could supply its
    ISSN and publisher.
  - Only an ISSN labelled as one (`ISSN`, `ISSNs`, `eISSN`, `ISSN-L`, `ISSN (Online):`,
    `ISSN: print`, `ISSN No.`, `ISSN =`, `ISSN19326203`, with or without the hyphen, and a
    list after the label whose items are marked as ISSNs) is read from the reference text,
    now also when Crossref lists ISSNs (it picks among them; one not among them is listed). A
    parenthetical after the label is only an edition word (`ISSN (see pages) 1004-1028` is no
    label), `préISSN` and `foo_ISSN` are no label, a page range after an ISSN is no second
    ISSN (`ISSN 1932-6203, 1004-1028`), and a number running on (`1004-1028-5`, any dash) is
    no ISSN, labelled or not. Spacing from PDF text (`ISSN:   0028-0836`, `ISSN (  Online )`)
    is read. An ISSN the venue lists is not listed as passed over wherever it stood (an old
    Elsevier DOI such as `10.1016/0140-6736(91)...` holds its journal's ISSN). Reading is
    linear in the text (a long run of spaces after a
    label made it quadratic). About 1 in 11 page ranges
    (`1004-1028`) passes the ISSN check digit and was read as the journal's ISSN; no rule
    tells an unlabelled ISSN from a page range or an article number (two were tried in
    review, and each rejected real ISSNs and accepted page ranges). Unlabelled candidates, and
    labelled ISSNs not among those retained for the venue, are listed in the new `issnTextRejected`. **A consumer that
    relied on an unlabelled ISSN in the text now gets none from it.**
  - `resolveOpenAlexByDOI` takes the venue among the work's locations: a repository or an
    ebook platform is where a copy sits, not the journal (before, their name and host were
    screened), and an empty source does not hide a later one; the result gains `issns`, every valid ISSN of the source (a third was lost).
  - `checkDOAJ('')` is `{ found: false, unavailable: true, reason: 'no_issn' }`: DOAJ was not
    asked, so `determineVerdict` says it could not be checked. Before, `{ found: false }` read
    as "Not found in ... DOAJ".
  - The copyright pattern (`© 2019 Elsevier Ltd.`) gives the publisher, not the year.
  - OpenAlex ISSNs go through `normalizeIssn`: the first valid ISSN of `issn_l` and the `issn`
    list, in the one form. Before, `issn_l` or the first listed ISSN was returned as written.
- `isValidReference` accepts surnames with a capital inside (McDonald, O'Brien) or a lower-case
  particle (van Dijk), and years written `(2019, March 3)`, `(in press)` or `(forthcoming)`.
  Before, these references were skipped as "not a reference".
- `scoreMetadataCompleteness` counts a year only when one can be read: `in press` is no year.

### Added
- `compareNoticeDays(a, b)` (see above).
- `JournalMetadata.venuePassedOver` names every piece of journal evidence not used (a source naming
  another journal or not confirming the one held, a name search that found no journal with the
  ISSNs held, a reading cap reached; relative to the ISSNs retained for this extraction), and `OpenAlexResult.locationsPassedOver` counts the locations skipped before the
  journal. Before, these were dropped without a trace, so a missing ISSN could not be told from
  one that was found and refused.
- `searchOpenAlexByJournalName(journalName, creds?, issns?)`: given ISSNs, the hit is the journal
  among the results that lists one of them, whatever its name, or none. Without them, a hit with
  the very same name is taken before one the looser key equates ("Law Medicine" listed before
  "Law and Medicine"); a "The" that opens or closes a name, a closing "USA" and an escaped
  "&amp;" do not count; and two journals of that name with no ISSN in common give no hit
  (`OpenAlexResult.ambiguous`).

## 0.6.0 — 2026-12-10

DOI handling: every check now reads a reference's DOI the same way, and looks up the DOI the
author meant. Before, a shortDOI, a DOI copied with a page ending, a DOI given only as a doi.org
link, or a DOI written `DOI 10.x/y` was looked up as written (or not at all) and answered "no
record", which several checks reported as clean.

### Added
- `doiForLookup(doi, creds?)` and `referenceForLookup(reference, creds?)`: the DOI every lookup
  asks about. Every DOI-keyed check calls one first: retraction (and the citing paper's date),
  expression of concern, open access, replies, preprint, OpenAlex, OpenCitations and the abstract
  lookup.
  - A shortDOI (`10/abc`) is expanded through doi.org. Before, only `validateDOI` expanded one;
    every other check answered "shortDOI not expanded" and looked nothing up. One that cannot be
    expanded is never sent to a source: each source reports an `UnexpandedShortDoi` reason
    (`network` when doi.org was unreachable, `not_indexed` when no full DOI is behind it, with the
    doi.org reason in `detail`), so the answer is "could not check", never "clean".
    `fetchAbstract` throws for it; `fetchAbstracts` gives `invalid_doi`, or `error` when doi.org
    was unreachable.
  - A full DOI ending in a page ending or a `#...` fragment (`10.3389/x.01234/full`, copied from a
    journal page) is looked up without it when doi.org's handle API says the DOI as written is not
    registered and the DOI without it is. A registered DOI that ends in one (`10.58079/pdf`) is
    kept. Before, every source was asked for the DOI as written and answered "no record".
- `referenceDoiCandidates(reference)`: the DOIs a reference carries, in the order every check
  reads them: `doi`, the DOI in a doi.org link in `url`, `suggested_doi`.
- `parseDoi(input)` (`ParsedDoi`: `doi`, `base`, `fragment`, `link`, `shape`) and
  `splitDoiFragment(doi)`: one parse that `isMalformedDoi`, `isShortFormDoi`, deduplication and
  `doiForLookup` all read.
- `PAGE_ENDING`: the page endings a copied publisher link leaves after a DOI (`/full`,
  `/fulltext`, `/pdf`, `/epdf`, `/abstract`, `.pdf`).

### Changed
- `referenceDoi` reads a doi.org link in `url` between `doi` and `suggested_doi`. Before, the
  replies, expression-of-concern, open-access and journal checks ignored it, so a reference whose
  only DOI was in its link read as "no DOI" (checked, clean) in four checks of five; the preprint
  check already read it.
- `cleanDoiInput` removes a `DOI` label written without its colon before `10.` or `10/`
  (`DOI 10.1007/...`, Springer's reference style) and `DOI : `. Before, the label stayed and every
  lookup asked for "DOI 10.1007/...".
- Deduplication: two references with the same shortDOI are `same` (before: no DOI relation); a
  shortDOI beside a full DOI, or two different shortDOIs, still give `null`. `/fulltext` and `.pdf`
  endings are ignored like `/full` and `/pdf`.
- 10.64898 (openRxiv) is read as bioRxiv/medRxiv only in its dated suffix form
  (`2026.10.07.757331`), like 10.1101. Before, any suffix matched, so `10.64898/abc1.def` and
  `10.64898/abc1.ghi` read as versions of one preprint. All 90 10.64898 DOIs in four Crossref
  samples have the dated form.
- A DOI's `#...` is split at the first `#` followed by a character, by every reader (before,
  deduplication and the lookups could split `10.1/a#b#c` differently).
- `DOI_SHAPE` (and `DOI_START`) accept a subdivided registrant code (`10.5555.1/x`; 10.5555.1 is
  a registered prefix). Before, `isMalformedDoi`, `referenceDoi` and deduplication rejected one
  while the relation, search and replacement readers each accepted it by a pattern of their own,
  which also took a 1- or 2-digit registrant (`10.1/x`); those readers now use `DOI_SHAPE`.
- A DOI a source reports comes back cleaned (`cleanDoiInput`): a search result and a rejected
  candidate (`findDOIFromReference*`), `validateDOI`'s `data.doi`, a replacement confirmed from
  Retraction Watch notes, and OpenCitations' `citing` and `cited` (a `coci => ` prefix or a
  `doi:` tag is no part of the DOI).
- OpenCitations reads identifiers joined by a comma or semicolon (`doi:10.1/a,doi:10.1/b`,
  `omid:br/1,doi:10.1/a`). Before, such a field was one token, so the row did not name the DOI
  asked about and the citing work was dropped as unreadable.
- A record of another DOI is no answer for any input, DOI-shaped or not (expression of concern,
  replies, OpenAlex, `validateDOI`). Before, an input that was not DOI-shaped accepted any record.
  `validateDOI` reads a record's DOI only when it is a string: a DOI held in a list was read
  through `String()` and returned in `data.doi`.
- `validateDOI` on a shortDOI that doi.org registers but whose full DOI is not found says both:
  `shortDOI 10/abc is registered at doi.org as 10.x/y, but that DOI: ...`.

### Changed after the release review (consult round 1, 2026-12-10)
- A DOI with a page ending or fragment that doi.org gave no answer about (an outage, a 5xx) is
  "could not check" (`unavailable.reason: 'network'`) in every check. Before, the DOI as written
  was looked up, so the sources' "no record" for a spelling the author did not mean read as clean
  (OpenCitations reported 0 citations, complete).
- A page ending before a fragment is dropped too: `10.3389/x.01234/full#sec2` is looked up as
  `10.3389/x.01234` when doi.org registers only that.
- doi.org's registration answers are keyed by the DOI with ASCII case folded only, like every
  other DOI key. Before, `10.1000/PÄ/full` took the answer cached for `10.1000/pä/full`.
- A shortDOI whose full DOI holds `#`, `?` or `%` keeps it: the redirect target is read whole
  (before, a raw `#` in the target was cut), and a reference `url` rewritten to the full DOI is
  percent-encoded (before, the next reader cut it at the `#`).
- doi.org is asked once per DOI per run: concurrent checks share the request, and "no answer" is
  kept for one minute (before, every check of a reference asked again, and a failed shortDOI
  expansion was retried with its back-off by each check).
- A reference `url` is read by one rule: a doi.org link whose path leads elsewhere
  (`https://doi.org/10.5555.1/%2e%2e/help`) gives no DOI, so it no longer hides `suggested_doi`; a
  link without a scheme (`doi.org/10/abc`) is expanded like one with it; a root-dot host
  (`https://doi.org./10.x/y`) is read by `cleanDoiInput` as the resolver.
- OpenAlex's 404 is compared with the DOI actually asked about (a shortDOI's expansion), so it
  is the answer "not in OpenAlex", not "could not check".
- OpenCitations: a tagged list (`doi:10.1/a,doi:10.1/b`) is never reported as one DOI; `citing`
  is its first DOI and `cited` the DOI asked about.
- Journal screening ignores an attached `doi_crossref_data` record whose DOI is another work's
  (before, its journal, ISSN and publisher were used).
- Retraction: the Crossref Labs request is keyed by the cleaned DOI when a record writes its DOI
  as a link.

### Changed after the release review (consult round 2, 2026-12-10)
- OpenCitations: a DOI holding `=>` or `,letters:` (`10.1000/a=>b`, `10.1234/a,b:c`) is one DOI.
  A field is a list only at whitespace or at a `;`/`,` before an OpenCitations scheme (`doi:`,
  `omid:`, `pmid:`, ...). Before, the citing work was reported as `10.1000/a`, and a row citing
  `10.1000/a=>b` was matched to `10.1000/a` instead.
- A shortDOI expansion that failed (a forced `noCache` refresh, a request started before
  `clearShortDoiCache()`) no longer replaces a fresh answer in the cache.
- `doiForLookup` does not pass over a closer candidate doi.org gave no answer about: for
  `10.1000/paper/full#s`, no answer about `10.1000/paper/full` is "could not check", even when
  `10.1000/paper` is registered. Before, the shorter DOI was looked up.
- doi.org registration answers keep `10.1037//x` and `10.1037/x` apart: doi.org holds them as two
  handles (measured). Crossref's answers still treat them as one record.
- A doi.org link whose path leads elsewhere gives no DOI in `doi` and `suggested_doi` too, not
  only in `url`.
- Journal screening keeps an attached Crossref record of the DOI without its page ending or
  fragment (the DOI the lookup uses): the round-1 guard dropped it.
- Preprint check: when doi.org gave no answer about the author's DOI, the result is
  `complete: false` with `unavailable.reason: 'network'`; a preprint server read from the DOI's
  prefix is still reported, and Crossref is not asked about the spelling as written.
- Every doi.org link the library reports is built by the new `doiResolverLink`: a
  published-version suggestion for a DOI holding `#` linked to the DOI before the `#`.
- `referenceForLookup` also returns `unexpandedFields`, the fields left as written.

### Changed after the release review (consult round 3, 2026-12-10)
- Retraction check: OpenRetractions is not asked about a DOI doi.org gave no answer about (a page
  ending or fragment); it is reported unavailable, as Crossref already was. Before, its answer
  about the spelling as written could make the result `checked`.
- OpenCitations reads a field one way: an untagged `;` list (`10.1/a;10.1/b`) is a list when
  reporting the citing DOI too. Before, the whole field was reported as one DOI.
- Journal screening uses an attached Crossref record of the shorter DOI (without a page ending or
  fragment) only when doi.org says the DOI as written is not registered and the shorter one is.
  When the written DOI is registered, or doi.org gives no answer, the record is another work's
  and is ignored. This asks doi.org once in that case.
- A DOI holding a lone surrogate (half of an emoji, from a broken record) is not DOI-shaped
  (`DOI_SHAPE`). Before, a preprint whose published-version relation held one lost its
  `IS_PREPRINT` finding to a "URI malformed" error reported as a network failure.
- Preprint check: each DOI field keeps its own "could not check" reason
  (`referenceForLookup` returns `unexpandedReasons`), and a `suggested_doi` doi.org could not
  resolve is not looked up on Crossref (`complete: false`). Before, its answer about the
  spelling as written read as clean.
- `referenceForLookup` leaves a doi.org link that leads elsewhere unchanged in every field. Before,
  one in `doi` or `suggested_doi` was rewritten to the DOI read from it.
- An encoded backslash (`%5C`) in a doi.org link stays in the DOI (`https://doi.org/10.1000/a%5Cb`
  reads `10.1000/a\b`). Measured 2026-12-10: a browser keeps `%5C`, and doi.org's handle API
  names the handle with the backslash. A raw backslash still gives no DOI. Rows 28 and 30 of
  docs/relation-links.md changed.
- shortDOI cache: a finished request removes only its own in-flight entry, so a third caller
  joins the newer request instead of asking again. A definite doi.org registration answer is
  renewed after 24 hours, as a shortDOI expansion is.

### Changed after the release review (consult round 4, 2026-12-10)
- Journal screening compares an attached Crossref record with a malformed DOI too (one holding a
  lone surrogate): a record of another DOI is ignored. When doi.org gives no answer about whether
  the record is this work's, it is not used and `lookupsUnavailable` says so.
- Preprint check: a published-version relation declared a DOI whose id is no DOI keeps the
  `IS_PREPRINT` finding but is `complete: false` (`malformed_response`).
- A doi.org link that leads elsewhere gives no DOI when it is written inside a `doi:` label, in
  deduplication's DOI comparison, and in a relation entry declared `id-type: doi`.
- A shortDOI redirect target holding a lone surrogate is not an expansion
  (`unexpanded-target`): the URL parser replaced it, and another DOI was looked up.

### Changed after the release review (consult round 5, 2026-12-10)
- One reader decides whether a doi.org link leads elsewhere: `cleanDoiInput` gives `''` for one
  (`parseDoi` says `elsewhere: true`, shape `malformed`). Before, each reader had its own check:
  a relation entry declared `doi` read the link inside a `doi:` label, a retraction's
  `is-replaced-by` link was reported as the replacement, and `getCitationCountDetailed`,
  `getCitingWorksDetailed`, `resolveOpenAlexByDOI` and `validateDOI` asked about the DOI read.
  Those lookups now ask nothing and report `NO_DOI_READ`; a replacement link that leads
  elsewhere makes the replacement `unknown` (`malformed_response`).
- Journal screening does not trust an attached Crossref record when the reference's DOI was a
  doi.org link that leads elsewhere: a rejected DOI is not an absent one.
- A doi.org link in `url` to a page that is no DOI (`https://doi.org/help`) gives no DOI.
- Preprint check: a `has-preprint` entry declared `doi` that is no DOI makes the answer
  `complete: false`, as an `is-preprint-of` entry does; a shortDOI link in either is not called
  malformed (it is not expanded).

### Changed after the release review (consult round 6, 2026-12-10)
- A DOI that was written but gives none is no longer "no DOI, nothing to check". New
  `referenceDoiRejected(reference)`: the open-access, replies, expression-of-concern and preprint
  checks report `complete: false` (`NO_DOI_READ`) for such a reference, where they reported
  `complete: true`, and journal screening does not use its attached Crossref record.
- A doi.org link to a resolver page that is no DOI (`https://doi.org/help`, the bare resolver)
  gives no DOI in every reader (`parseDoi(v).elsewhere`), not only in a reference's `url`.
- A retraction notice DOI that reads as none gives no `retractionNoticeUrl` (it gave the bare
  resolver, `https://doi.org/`).
- OpenCitations citing works: a row whose citing id is a doi.org link that gives no DOI is
  not kept, and the list is `complete: false`.
- Preprint check: a relation entry of any id-type holding such a link is unreadable (a `uri`
  entry was suggested as the preprint's address), the answer with no finding keeps every
  unreadable entry, and no preprint server is read from such a link's path.
- `validateDOI` with a non-string input reports it invalid instead of a TypeError.

### Changed after the release review (consult round 7, 2026-12-10)
- A doi.org web page in `url` (`https://doi.org/help`, the DOI Handbook, the bare resolver) is
  no DOI written: the checks are complete, as before round 6, which read it as rejected.
- A doi.org link with an explicit default port (`https://doi.org:443/10...`) is read as the
  resolver; before, its DOI was not read and the reference had no DOI.
- OpenCitations citing works: read per identifier. A `coci =>` prefix no longer hides a link that
  gives no DOI, and an unreadable `url:` identifier beside a readable DOI keeps the row.
- Preprint check: no server is read from a doi.org link in the citation text that gives no DOI.
- Retraction: a readable notice DOI is used when the earliest entry's notice DOI reads as none.

### Changed after the release review (consult round 8, 2026-12-10)
- Every reader takes the DOI resolver from one place (round 10: the WHATWG URL parser). A zero-padded
  default port (`https://doi.org:0443/10...`) is read as the resolver; a port that does not match
  the scheme (`http://doi.org:443/...`) is not, as at doi.org (measured: no answer).
- The bare resolver without its final slash (`https://doi.org` in `doi`) gives no DOI and is not
  checked; before, it was sent to Unpaywall as a DOI.
- A doi.org web page in `url` with a dot segment (`https://doi.org/./`) is no DOI written, like
  `/help`; only a link written as a DOI that leads elsewhere is a DOI written that gives none
  (`resolverLinkWritesDoiGivingNone`).
- An empty final `#` on a resolver link is cut (`https://doi.org/10.48550/arXiv.1706.03762#`
  was looked up with its `#`), except after a SICI check slot (`CO;2-#`).
- Preprint check: a doi.org link in the citation text is read from its own start to its own end,
  so a bracket before it no longer hides it and a separate arXiv link after it is still read (a
  round-7 regression). A bare shortDOI in `url` is no DOI written, as in the other checks.
- OpenCitations citing works: a tagged identifier (`url:https://doi.org/...`) is read without its
  tag when deciding whether the field names a DOI that gives none.

### Changed after the release review (consult round 9, 2026-12-10)
- A doi.org link on a port that reaches no resolver (`http://doi.org:443/10...`) gives no DOI and
  is not checked; round 8 had stopped reading it as a link, so the whole URL was looked up as the
  DOI. An empty port (`doi.org:/10...`) and a percent-encoded host (`%64oi.org`) are the
  resolver (measured: both reach the record).
- The bare resolver with a query or fragment (`https://doi.org?utm_source=x`) gives no DOI.
- A test fails if a source file outside the shared reader writes its own `doi.org` pattern.

### Changed after the release review (consult round 10, 2026-12-10)
- Whether a written value is a doi.org link is decided by the WHATWG URL parser (as a browser
  reads it), after any `doi:` label is removed. A label no longer hides a link on a port that
  reaches nothing (`doi: https://doi.org:8080/10...` was looked up as a whole URL) or a
  percent-encoded host. An escaped colon in the host (`doi.org%3A443`) is no resolver.
- A raw backslash right after the resolver host (`https://doi.org\10...`) gives no DOI, in `doi`
  and in `url`, like a raw backslash later in the path.
- A Crossref `uri` relation reads every resolver spelling a `doi` relation reads.
- `resolverLinkLeadsElsewhere` is true for a link that reaches no resolver, as `parseDoi` is.
- Preprint check: a doi.org link on another port in the citation text gives no server.
- `RESOLVER_ORIGIN_SRC` and `RESOLVER_PREFIX_SRC` (added in round 8, never released) are removed;
  `RESOLVER_HOST_SRC` stays.

### Changed after the release review (consult round 11, 2026-12-10)
- A doi.org link the URL parser refuses (a port above 65535) is a link that reaches nothing: not
  checked, `NO_DOI_READ`. Round 10 read it as no link, so a DOI written in `url` that way read as
  no DOI written and the checks reported complete.
- A tab or line break in a link's scheme or host is dropped, as a browser drops it; inside the DOI
  it stays and the DOI is reported malformed, as before.
- Preprint check: each word of the citation text is judged by the shared DOI reader, so a doi.org
  link with an encoded host or a `user@` prefix that gives no DOI no longer yields a server.

### Changed after the release review (consult round 12, 2026-12-10)
- Preprint check: a doi.org link that gives no DOI is cut from the citation text wherever it starts
  in a word, so text glued before it ("Available:https://...") no longer lets its path name a
  server. Round 11 judged whole words only.
- A tab or line break inside the scheme ("ht<TAB>tps://") is dropped too, as a browser drops it.
- A link whose port the URL parser refuses is recognised for every host spelling the parser reads
  as doi.org (an ideographic full stop, fullwidth letters, a second port), not the plain ASCII host
  alone.

### Changed after the release review (consult round 13, 2026-12-10)
- Preprint check: cutting a rejected doi.org link from the citation text no longer cuts a separate
  link glued after it behind a closing bracket, quote or separator ("(https://doi.org/help)https://arxiv.org/...");
  round 12 cut the rest of the word. A link inside the rejected link's own query is still cut with it.

### Changed after the release review (consult round 14, 2026-12-10)
- Preprint check: where a rejected doi.org link ends in citation text is now one pinned rule
  (docs/relation-links.md): it runs to the end of the word, as the URL parser reads it, so a comma,
  semicolon or unmatched bracket in its query no longer ends it early (round 13 did, so the rest of
  its query named a server); it ends at the bracket closing one opened before it.

### Changed after the release review (consult round 15, 2026-12-10)
- Preprint check: a bracket opened before an earlier rejected link still ends a later one in the same
  word, so an arXiv link after nested brackets is read.
- `detectKnownPreprintFromText` cuts doi.org links that give no DOI before it reads a server, as the
  detailed check does; before, it read a server from such a link's query.

### Changed after the release review (consult round 16, 2026-12-10)
- Preprint check: a bracket inside a rejected link that was cut no longer ends the next rejected link
  (round 15 counted it, so the rest of that link named a server).

### Decided (documented, behaviour unchanged)
- `validateDOI` answers about the DOI as written: `10.3389/x.01234/full` is not a registered DOI
  and is `valid: false`, while the lookups ask about `10.3389/x.01234`.
- A DOI written bare keeps a `?` followed by text with no `=` (`10.1000/abc?download`): a
  registered DOI may hold `?`. A `key=value` query and a lone final `?` are cut.
- An encoded `%23` in a doi.org link reads like a bare `#`: one fragment beside the plain DOI is
  one work in deduplication.
- Case beyond ASCII is kept: `10.20364/2015_THES_PÄDIATRIE` and `10.20364/2015_thes_pädiatrie`
  are two DOIs, as at doi.org (measured: the upper-case form is not registered there). DataCite
  and OpenAlex fold them; their record is then reported as a record of another DOI ("could not
  check"), never as the work. Crossref and OpenRetractions answer 404 for either.

### Consumer action
- No call changes. A check that answered "shortDOI not expanded" now looks the work up, or says
  why it could not (`unavailable.reason` `network` or `not_indexed`). Expect a few more
  references checked where the DOI was a shortDOI, a page link or a doi.org `url`.
- A shortDOI or a DOI with a page ending costs one or two extra requests to doi.org, cached.

## 0.5.0 — 2026-12-09

"Could not check" is its own answer in every lookup. Before, a rate limit, a server error, a
timeout, a 200 that was not the source's answer, a record of ANOTHER work, or a field of the
wrong shape came back as the clean answer ("not open access", "not a preprint", "no citations",
"journal not in OpenAlex", "no notices").

### Added
- `checkReferenceForPreprintDetailed`, `checkReferenceForOpenAccessDetailed`,
  `getCitationCountDetailed` and `getCitingWorksDetailed` return `complete: false` with an
  `unavailable: { reason, detail }` (`UnavailableReason`: `not_indexed`, `rate_limited`,
  `server_error`, `timeout`, `http_error`, `network`, `malformed_response`) when the source gave no
  answer. The original functions keep their return types.
- `searchOpenAlexByJournalName` and `resolveOpenAlexByDOI` return `unavailable: true` with a
  `reason` on a failure, a 200 without a result, or a record of another DOI (a 404 for a DOI stays a
  plain `found: false`). `extractJournalMetadata` lists the OpenAlex lookups that could not be
  answered in `lookupsUnavailable`.
- `setLogger(logger)`: every message goes through one logger. Debug messages (the Crossref
  client's per-lookup `console.log` lines) are off by default; `setLogger(null)` silences all.
- `MetadataCredentials.contactEmail` (DOAJ, OpenCitations, Unpaywall) and `unpaywallEmail`.
  `checkDOAJ`, `checkReferenceForOpenAccess`, `getCitationCount` and `getCitingWorks` take an
  optional `creds`. Unpaywall used a fixed address, OpenCitations a browser User-Agent, and
  OpenAlex and DOAJ the default address in the User-Agent whatever the caller supplied.

### Changed
- A record of another DOI is no answer, in every Crossref, OpenAlex and Unpaywall reader:
  retraction (cited and citing works), expression of concern, replies, preprint, `validateDOI`.
- A Crossref `updated-by` that is not a list, or a `relation` (or its `has-reply`, `has-comment`,
  `is-reply-to` list) of the wrong shape, is `malformed_response`, never "no notices".
- Expression of concern: the `KnownList` source is removed. It performed no lookup and always
  answered `clean`, yet was named in `sourcesChecked`. `sourcesChecked` is now at most
  `['CrossRef', 'PubMed']`. The Europe PMC query escapes `"` and `\` in the DOI (also in
  `fetchAbstract`).
- OpenRetractions: a gateway's JSON 404 (`{"message": "Route not found"}`) is no answer.
- OpenCitations: a reply with several records is read only when their counts agree.
- `validateDOI`'s doi.org fallback accepts a DOI only when doi.org redirects it off doi.org; a
  200 page (an intercepting network) or a redirect back to doi.org is no answer.
- Dates: `[[2022, null, 42]]` (a day with no month) is no date, in `formatDateParts` and the
  retraction readers; a caller date-time must have a real time (`T99:99` throws `RangeError`); a
  year-only notice no longer sorts as January 1 ahead of a dated notice of the same year.
- `foldForMatch` removes accents only from Latin, Greek and Cyrillic letters: Japanese dakuten
  and Indic vowel signs are kept (が no longer matches か).
- Predatory heuristics match whole phrases on the folded name ("typos" is not found in
  "Typoscript").
- `loadBeallsList` throws when the bundled list cannot be read (it returned an empty list, so
  every publisher read as "not listed").

### Changed after the release review (consult round 1, 2026-12-09)
- OpenCitations: a 404 is could-not-check (`http_error`). Measured: OpenCitations answers an
  unknown DOI with 200 (`[{"count":"0"}]`, `[]`); its 404 means "no such route". A citing-works
  row must cite the requested DOI, else `malformed_response`.
- OpenAlex DOI lookup: only OpenAlex's own JSON 404 is "not found"; an HTML 404 is unavailable.
  The journal search: a result entry without a name is unavailable.
- Europe PMC (expression of concern, abstracts): a 404 from the search, or hits that all name
  another DOI, is no answer; an empty result list stays "no record".
- OpenRetractions: a JSON 404 is "not in this index" only when it answers about a work (a boolean
  `retracted` or a `doi`); a generic `{"statusCode": 404, "message": "Not Found"}` is no answer.
- Unpaywall: a record must name the requested DOI.
- DOAJ: the record read must be a journal record of the queried ISSN (it was `results[0]`,
  whatever it was).
- Crossref list fields (`updated-by`, `has-preprint`, `is-preprint-of`, `has-reply`,
  `has-comment`, `is-reply-to`) must be lists of records: `[null]` is `malformed_response`, never
  one reply or "no notices". Retraction: such an entry beside no readable notice makes Crossref
  could-not-check; a readable retraction is still flagged.
- One DOI key everywhere (`doiIdentityKey`): `sameDoi`, the retraction reader, `validateDOI`,
  deduplication and the abstract cache. A doubled slash inside the suffix is another DOI; case is
  folded for ASCII letters only.
- shortDOIs: `validateDOI` expands them through doi.org and validates the full DOI (0.5.0 as first
  built rejected them). Every other reader reports a shortDOI as `not_indexed`, "shortDOI not
  expanded", because the record a source returns cannot be matched to it (the preprint check now
  also reads one written in `url` or `suggested_doi`).
- `foldForMatch` also removes Arabic and Hebrew vowel points, variation selectors, and marks with
  no letter before them (`عَلِي` = `علي`, `⚠️` = `⚠`).
- Deduplication: title word length is counted on the decomposed form, so two-syllable Hangul
  words are compared.
- Retraction dates: a notice dated only by `date-time` is dated by its day; a time part is read
  only after a full date (`2024-03T12:30Z` is no date). `formatDateParts` returns `undefined` for
  an impossible calendar date; `formatRawDateParts` keeps the old padding.
- Predatory verdict: a Beall's List / DOAJ conflict stays `unknown` when heuristics also fire,
  and the reasoning names the indicators.
- New exports: `doiIdentityKey`, `formatRawDateParts`, `isCalendarDate`.

### Changed after the release review (consult round 2, 2026-12-09)
- Predatory verdict: heuristics alone give `predatory` again (round 1 had turned them into
  `unknown`). A publisher on the known-legitimate list that is also on Beall's List is a
  conflict (`unknown`), not legitimate. When DOAJ could not be checked, the reasoning says so.
- One unreadable entry no longer erases a readable finding: a preprint record whose
  `is-preprint-of` holds `[null]` is still a preprint, a readable expression of concern beside an
  unreadable entry is reported, a correction beside an unreadable `has-reply` is reported. Each is
  marked incomplete. An entry that is a record but says nothing (an `updated-by` entry with no
  `type`, a relation entry with no `id`, a Europe PMC `commentCorrection` of `[null]`) is
  unreadable, never "no notices".
- OpenCitations: a reply that is not a full 200 (a 206 partial answer) is could-not-check; a
  `cited` field is read token by token (`coci => 10.x/y`, several identifiers); a row naming no
  citing work is `malformed_response`.
- OpenAlex DOI lookup: a 404 is "not found" only when its message names the requested DOI
  (measured form: `Work doi:<doi> not found`); a gateway's JSON 404 is unavailable.
- OpenRetractions: a 404 is "not in this index" only with `retracted: false` (and, when it names
  a DOI, the requested one); a 200 naming another DOI is no answer.
- shortDOIs: no Crossref record is taken as a shortDOI's work (citing dates, replacements);
  `validateDOI` keeps an expanded shortDOI valid on doi.org's word when Crossref cannot be asked
  about the full DOI.
- Abstracts: an HTML 404 is an error, not "no record".
- DOI search: a candidate without a readable DOI is never `found`; a search returning only such
  candidates is `lookup_failed`, and each unreadable candidate is counted in `errors`.
- `foldForMatch`: soft hyphen, zero-width joiner and non-joiner and Arabic tatweel are removed
  without splitting the word; Mongolian variation selectors and the extended Arabic marks
  (U+08D3-08FF) are removed; the hamza and madda above or below a seat are kept (`أمل` is not
  `امل`).
- DOI search title check: word length is counted on the decomposed form, as deduplication does.
- Notice dates: a notice whose `date-parts` give no date (`[[null]]`) is dated by its
  `date-time`; an impossible `date-time` (`2020-02-30`) no longer wins the earliest-notice choice;
  `formatRawDateParts` returns `undefined` for a month or day that is not a number.
- New export: `noticeDay(field)`, the day of a Crossref notice (`date-parts`, else `date-time`).

### Changed after the release review (consult round 3, 2026-12-09)
- Predatory verdict: an allowlisted publisher's verdict has `source: 'known_legitimate'` (it was
  `'bealls_list'`) and lists a DOAJ hit and heuristics beside it. Every conflict and the
  heuristics-only verdict say when DOAJ could not be checked; the three-way conflict names the
  allowlist.
- OpenCitations: a `cited` field is compared whole before it is split, so a DOI holding `;` (SICI
  DOIs) is read, and a DOI that is only the start of another is not. Rows that cite this DOI and
  name a citing work are kept beside unreadable rows (incomplete); a readable count beside an
  unreadable record is kept (incomplete).
- A `relation` that is not an object no longer erases a preprint's own type or a correction in
  `updated-by` (each marked incomplete). Retraction: an `updated-by` entry with neither a type nor
  a label is unreadable; a title marker is read even when `updated-by` is not a list; an
  OpenRetractions answer for a shortDOI is not bound to a work.
- Expression of concern (Europe PMC): every hit of the DOI is read (up to 5), and a
  `commentCorrectionList` that is not an object is unreadable.
- OpenAlex: the journal search reads the named entries beside unreadable ones; a DOI 404 is "not
  found" only when its whole message is `Work doi:<doi> not found`; a source with no name is no
  journal.
- Abstracts: a 404 is "no record" only in the source's own measured form (Crossref's text,
  OpenAlex's and Semantic Scholar's messages naming the requested DOI).
- DOI search: an unreadable candidate (no DOI, a non-numeric prefix, an `author` that is not a
  list) makes an unmatched search `lookup_failed` and is counted in `errors` even when a later
  candidate is found; a year that is not a whole number is not a year match.
- `foldForMatch` keeps the marks that spell a different letter (Hebrew shin and sin dots, Arabic
  wavy hamza, tone marks U+08EA-08EF) and removes more invisible characters inside a word (word
  joiner, byte-order mark, direction marks and controls). A zero-width space stays a word break.
- Dates: a notice date is its real calendar date, else the day of a real `date-time` (of
  `updated`, then of `date`), and only then the deposit as written; `noticeDay` checks the time
  part; `formatRawDateParts` rejects negative and fractional parts.

### Changed after the release review (consult round 4, 2026-12-09)
- Abstracts: an own-miss 404 is matched against the DOI as requested, so a DOI holding `#` or `?`
  is recognised.
- DOI search: a candidate below the score threshold is skipped before it is read, so an unreadable
  low-score candidate no longer makes the search `lookup_failed`.
- Retraction: a notice's `date-time` is used only when it falls on the notice day.
- OpenAlex: the journal search returns a match beside unreadable entries only when it is exact; a
  DOI lookup's source counts as named when it has any of a name, an ISSN, an id or a publisher.
- OpenCitations: the `cited` field is split on spaces, `=>` and on `;`/`,` only before a DOI. A
  citation count larger than a safe integer is unreadable.
- Expression of concern: repeated details are listed once.

### Changed after the release review (consult round 5, 2026-12-09)
- DOI search: only a numeric score under 50 is "below threshold"; a row with no score is
  unreadable.
- OpenCitations: a `doi:`-tagged token names one DOI and is not split at a `;`.
- OpenAlex: an empty ISSN is no evidence of a journal.

### Changed after the release review (consult round 6, 2026-12-09)
- Retraction: notices are ordered by one key (the last day of the period the notice date names,
  then day precision first, then the exact time, then the notice DOI), so the earliest notice no
  longer depends on the order the publisher deposited them. A `date-time` orders a notice only
  when it has a time part and falls on the notice's own day.
- OpenAlex: the eISSN is never the same ISSN as the one reported as the ISSN.
- DOI search: the error for an unreadable candidate names the candidate, not its DOI.
- Retraction: among notices tied on date, one with a notice DOI comes before one with no DOI or
  naming the work itself, so the notice link is not lost (round 7).

### Changed after the release review (consult round 8, 2026-12-09)
- A DOI reported from a Crossref record (the retraction notice link, a preprint's
  `publishedDOI` and its suggestion link, a reply's `replyDOI`) is the cleaned DOI, and only an
  id declared a DOI (`id-type: doi`) is reported: a padded id gave a padded link, a URL id was
  reported as a DOI, and an `other` id shaped like a DOI was taken first. The preprint check's
  `has-preprint` suggestion reads the same way. DOIs with a dotted subprefix (`10.1234.5/x`) are
  read, including as a replacement DOI (round 9). A `uri` entry that is a doi.org link counts as
  a DOI (read as written; not when the DOI read from it holds a `.` or `..` segment), and a
  `has-preprint` given only as a web address is named in the suggestion; on doi.org only a
  shortDOI link counts, never the bare resolver or its pages, and a page is named before a
  site's home page (rounds 10-16). The full rule, row by row: `docs/relation-links.md`.
- Expression of concern (Crossref): notice DOIs are cleaned and listed once however they are
  written (round 9).

### Removed (type surface that nothing produced)
- `ReferenceInput.journal_validation_checked_at`, `PluginConfig.cacheExpiry`, the open-access
  status `closed` and the reply type `correction`.
- The Crossref Simple Text Query stage of `findDOIFromReference` and the `RejectedDoiCandidate`
  stage `'simple_text_query'`. Measured 2026-12-09: the endpoint answers every request with a
  redirect to an HTML form, so the stage never yielded a DOI.

## 0.4.0 — 2026-11-23

### Added
- **Three verdicts.** Every `RetractionInfo` carries `verdict`: `flagged`, `clean` or
  `could_not_check`, derived from `isRetracted` and `checked` so it can never disagree with them.
- **Retraction timing.** `options.citing` (`{ publishedDate }` or `{ doi }`) gives every flagged
  result `timing.timing`: `before_citing` (already retracted when the citing paper was published),
  `after_citing` (retracted after the citing paper was published) or `unknown`
  with `unknownReason` (`no_citing_date`, `citing_date_unavailable`, `no_retraction_date`,
  `unparseable_retraction_date`, `same_period`). The citing date comes only from the caller or
  from the citing DOI's Crossref `published` (else `issued`) field, and dates are compared at the
  precision both carry (`2019` against `2019-10-08` is `same_period`, never a guess). The citing
  DOI is looked up only when something is flagged, and once per `checkMultipleRetractions` batch.
  A caller date that cannot be read throws `RangeError`. New helpers:
  `resolveCitingPublicationDate`, `compareRetractionTiming`, `describeRetractionTiming`.
- **Retracted and replaced.** Every flagged result carries `replacement`: `replaced`,
  `not_recorded` or `unknown`, with every signal that said so in `evidence`:
  `crossref_is_replaced_by`, `title_marker` (the work's title starts "RETRACTED AND REPLACED" ("RETRACTED AND REPUBLISHED", "&" too) in capitals, bracketed, or followed by a separator: a sentence-case title about retraction is not a marker),
  `notice_title` (the notice's title starts "Retraction and replacement of", JAMA's "Notice of Retraction and Replacement", or NEJM's "Retraction and Republication"), and
  `retraction_watch_reason` (the Retraction Watch reason "Retract and Replace", read from Crossref
  Labs). `replacementDOI` comes from `is-replaced-by` or from a DOI in the Retraction Watch notes
  that Crossref confirms is a work (10.1093/infdis/jiae178 -> 10.1093/infdis/jiae357). A notes
  DOI is taken only when it follows a replacement cue ("see instead", "replaced by",
  "republished", "replacement"; not a negated one), is not the work, one of its notices or the notice Retraction Watch
  names, and is the ONE such work; a cued DOI whose lookup failed blocks the choice. An editorial
  or related paper named in the note is never reported as the replacement; a DOI joined to a
  cued one by "and", ",", "&" or "or" ("replaced by A and B") is cued too, so such a note gives
  none; and several `is-replaced-by` DOIs give no single `replacementDOI`, nor one from the
  notes. Measured
  2026-11-18: Crossref's own `updated-by` entry is a plain `retraction` on every
  retract-and-replace case probed; Crossref Labs serves an EMPTY block for 10.1093/carcin/bgs140,
  whose own title says "RETRACTED AND REPLACED"; Labs answered 503 on 2 of 8 probes. So
  `not_recorded` never means "not replaced", and a failed or unreadable lookup is `unknown`.
  `updated-by` `new_version` is deliberately not read as a replacement: F1000Research
  10.12688/f1000research.8114 v1 lists v2 and v3 as new versions, and both were retracted too.
  The lookups run for flagged references only; `checkReplacement: false` turns them off.

### Fixed — results that read as clean without an answer
- A Crossref 200 whose body is not one work's record (empty, HTML, a work list, a record with no
  `DOI`) was read as an empty record and so a checked clean. It is now `could_not_check` with
  reason `server_error`, detail `200 without a work record` (0.3.0 already did this for a body
  that is not an object; 0.4.0 adds a record with no `DOI`).
- A DOI that is not DOI-shaped (an empty string reached Crossref as `/works/`, which answers 200
  with a list) read as a clean. Nothing is asked now, and the result is `could_not_check` with
  reason `invalid_doi`.
- An `updated-by` entry typed and labelled `retracion` (a real publisher deposit, found by a full
  scan of Crossref's retraction notices) was not recognised as a retraction.
- A record whose only signal is a title marker "Retracted and Replaced: …" ("retracted and
  republished", bracketed or followed by a separator) read as clean: the retraction title reader
  did not take the forms the replacement reader takes. It is now flagged.
- With several notices, one dated only by `date-parts` always sorted before one that carries a
  `date-time` (the two were compared in different units), so the wrong notice could give
  `retractionDate` and, now, `timing`. Both are compared as UTC dates. Every recorded Crossref
  notice carries a `date-time`, so this was not seen on real data.
- A notice date on the same day as one of the work's own publication dates (`published`,
  `published-online`, `published-print`, `issued`) is not taken as the retraction date; an
  earlier notice date is kept (online-first articles), and a real same-day withdrawal loses its
  date (`no_retraction_date`). 10.1007/s11277-021-09072-0 (published 2021-09-11) has a publisher `retraction` entry
  dated 2021-09-11 and a Retraction Watch entry dated 2022-12-06; the publisher's page says it
  was retracted on 6 December 2022. Earlier versions reported `2021-09-11`, and so a paper cited
  in 2022 read as cited after the retraction. It now reports `2022-12-06`; when the only date is
  such a date, `retractionDate` is absent and `timing` is `unknown` / `no_retraction_date`.
- `retractionNoticeUrl` linked the paper itself when the entry names the work's own DOI (every
  Retraction Watch entry, in-place publisher retractions such as F1000Research). It now uses
  the one distinct notice DOI another entry of the same type carries, and is absent otherwise.
- A citing paper's Crossref `published` that is present but not a calendar date no longer falls
  back to `issued`; `timing` is `unknown` / `citing_date_unavailable`.
- A Crossref Labs record whose reasons are not strings is unreadable (`replacement` `unknown`),
  not "no Retract and Replace reason". An OpenRetractions-only result with
  `checkReplacement: false` says `not_requested`.
- A notice whose `date-parts` row is not a list (`["2020"]`) made the check throw when two
  entries of the same type had to be ordered, so a retracted work read as `could_not_check`.
  The row is now read as undated.
- An `is-replaced-by` id that is not DOI-shaped (a placeholder such as `unavailable`) was
  reported as `replacementDOI`. It is no longer bound; with no other evidence `replacement` is
  `unknown` / `malformed_response`.

### Not verified
- No independent answer key exists for `timing` and `replacement`: the tests check them against
  recorded Crossref and Retraction Watch answers, the same sources the code reads.
- There is no table of which notice, title and reason forms occur in real data and how often;
  the readers are tested on the forms listed above.
- The live comparison with 0.3.0 used a 1-in-40 sample (335 DOIs) of a reference corpus: no
  retracted paper was gained or lost, and the only differences were zero-padded dates. The full
  corpus was not run live, and the flagged notices in the sample were not read one by one.
- Review found further edge cases in date ordering (a coarse date against a precise one, rows
  with only a timestamp) and in the notes reader (quoted or negated cues) by reading the code;
  they are not yet tested and are not changed in this release.
- Retraction Watch reasons come from the Crossref Labs API, an experimental service; on
  2026-11-25 it still answered (10.1093/infdis/jiae178), but whether its data are still
  updated was not checked.

### Changed
- **`retractionDate` is zero-padded** (`2019-10-08`, was `2019-10-8`), like
  `CrossrefResult.publishedDate` (padded since 0.3.0) and the citing date in `timing`. A deposited date that is not
  a calendar date (month 13) is still returned, padded, and its `timing` is
  `unknown` / `unparseable_retraction_date`; date-parts with no year give no date.
- **One date form per result.** The OpenRetractions `retraction_date` and a caller's
  `citing.publishedDate` are written the same way (`2019-01-05`); an unreadable source date is
  kept as given. A caller date with a time (`2019-1-5T23:30:00-08:00`) was cut to its first ten
  characters (`2019-1-5T2`); it now gives the date as written (`2019-01-05`).
- **One DOI reader.** The citing DOI is cleaned by `cleanDoiInput`, like the cited DOI (a
  `doi:` label or a percent-encoded DOI was rejected as invalid, so its timing was `unknown`), and
  both are checked against the shared `DOI_SHAPE` (or the shortDOI form): `10.12/x` and a
  10-digit registrant are `invalid_doi` and never sent to Crossref; `10.231/x` is accepted. A replacement DOI named in the Retraction Watch notes is found with the same 3-to-9-digit registrant rule (it needed 4 to 9).
- **Timing never depends on the machine's time zone.** Dates are compared as year, month and day
  numbers, never through `Date` (which reads `2019-01` as UTC midnight, still 2018 in Los
  Angeles). `tests/retraction/timezone.test.ts` re-runs the comparisons in a fresh Node under
  `America/Los_Angeles`, `Pacific/Kiritimati` and `UTC`, each with a control proving its zone is
  live.

### Consumer action
- `retractionDate` is now zero-padded; a stored value from an earlier version may be unpadded,
  so compare dates after parsing, never as strings.
- Switch renderers on `verdict`, and show `could_not_check` as unchecked, never in the clean count.
- Handle the new `RetractionUnavailableReason` value `invalid_doi`; a Crossref record with no `DOI` now arrives as `server_error`.
- Pass the manuscript's publication date (or DOI) as `citing` and render `timing` with
  `describeRetractionTiming`, so "already retracted when the citing paper was published" and
  "retracted after it was published" never read the same. `timing` is publication order only:
  do not present it as what the authors knew (a citation can be written before a retraction and
  published after it).
- `retractionNoticeUrl` can now be absent for a retracted work (the entry named the work
  itself), and `retractionDate` can differ from 0.3.0 where 0.3.0 reported the work's own
  publication date.
- Render `replacement.status: not_recorded` as "no replacement recorded", never "not replaced",
  and `unknown` as "could not check for a replacement".

## 0.3.0 — 2026-11-23

A sweep for one defect class across the whole library: **the same input read differently in
different code paths**. Each input shape now has one reader (`src/util/normalize.ts`), and
`tests/parity/` holds a variant matrix per reader family that was watched failing on 0.2.0.
The same sweep found a second class, **a check that reads a field its source does not serve,
so it can never fire and reports clean**: the expression-of-concern check, below.

### Fixed
- **Review 13 (2026-11-23).** A reference part is compared with the part the record names
  ("..., Part I", a final "II"), not with any numeral of its title: "Phase III trial ..., Part I"
  cited as "Part III" is rejected (round 2 had accepted it). `getOpenAccessSummary` adds
  `unknownOA`, the open papers whose type Unpaywall did not report, so the type counts sum to
  `openAccessCount`.
- **Review 12 round 2 (2026-11-23), class "a field is defaulted or guessed instead of read from
  the reply".** The open-access type was never read from Unpaywall: every open paper was `gold`
  (an open-access journal) or else `green`, so bronze and hybrid papers were reported as GREEN.
  `openAccessStatus` is now Unpaywall's `oa_status` (`hybrid` added to the type, `hybridOA` to
  `getOpenAccessSummary`); with none the type is not reported. In the simple-text stage, a
  candidate Crossref could not validate (5xx, 429, a 200 without a work record) is now also a
  stage error in `errors`, so a `no_match` with that error is not read as fully checked. The part
  rule's own regressions fixed: a record title ending in a numeral the reference also writes
  ("World War II", "Rocky III") is accepted (the numeral after a short word was not seen, and
  "III." did not end the title, so journal words were read as title words); a reference part is
  compared with every numeral of the record title ("Henry VIII and Pope Pius IX").
- **Review 12 (2026-11-23), class "an HTTP reply is taken as the source's answer without
  checking that its body is one".** Every reader of an external reply was listed and checked.
  Fixed: a Crossref 200 without a work record is an unavailable retraction source
  (`server_error`, "200 without a work record"), no longer checked-clean; an OpenRetractions 404
  counts as "not in this index" only with a JSON body; `validateDOI` reports a Crossref 200
  without a work record as a source error, not a TypeError; the Crossref search reports a 200
  without a result list as `lookup_failed`, not `no_match`; `getCitationCount` reads only a
  whole number (an error page "500 Internal Server Error" was 500 citations); the preprint check
  treats a 200 whose record is an array as no answer. Already guarded: expression of concern,
  replies, DOAJ, abstracts. `scripts/openretractions-probe.mjs` no longer passes on a timeout or
  5xx (exit 2, could not verify) and counts a JSON 404 as the API served. The title part rule:
  a reference that writes no part is rejected for a record naming one (`..., Part II`); a part
  written before the title (`Part II: ...`) is read; a numeral opening the next sentence counts
  only after `Part` (`II Farmaco` was read as part 2, rejecting the right DOI). Corpus unchanged
  (905 of 905 right DOIs kept, 1 wrong accepted); the last labelled Part I/II row now rejected.
  Parity test `review12Answers`.
- **QA 16 (2026-11-22), same class ("clean" vs "could not check"): an OpenRetractions 200
  that is not an answer.** `api.openretractions.com` resolves again, to a parked domain (HTTP
  200 with an HTML redirect to `/lander`; HTTPS fails the TLS handshake). The opt-in
  OpenRetractions source counted any non-empty 200 as checked and not retracted; it now needs
  a JSON answer with a boolean `retracted`, else the source is unavailable (`server_error`,
  "200 without a JSON retraction answer"). `scripts/openretractions-probe.mjs` asks whether the
  host serves the API, not only whether it resolves. The default stays `['crossref']`.
- **Review 11 (2026-11-22), the DOI title check read in one direction only.** A candidate was
  accepted when the record's title words occurred in the reference; the reference's own title
  was never compared back. So a reference to "Instrumental Variables Analysis and Mendelian
  Randomization for Causal Inference" (a replacement article) was accepted for the retracted
  "Commentary: Mendelian Randomization for Causal Inference", which could report a retraction
  the cited work does not have. Members of the class, each fixed and tested
  (`tests/parity/review11Title.test.ts`): words written before the record's title ("The temporal
  pattern to the experience of regret" for "The experience of regret"), a longer title around it
  (a reference title that adds most of its words), and another part of a work ("Part I" for a
  Part II record, "II." for a record without a part, also when the title is short). Measured on
  the 1,849 labelled DOI pairs: the 905 right DOIs still accepted, 4 of the 5 wrong DOIs accepted
  before now rejected; on the labelled set the journal-name confuser (`has-reply.json`) and 18
  of 19 Part I/Part II rows now get their label. A reference that starts with its title and
  holds "and" ("Instrumental Variables Analysis and Mendelian ...") no longer reads title words
  as two authors and rejects the right DOI.
- **Final review (2026-11-20), same class, five more members:**
  - *Replies: "none" and "could not check" were one answer.* A Crossref 404, 429, 5xx, timeout
    or network error returned `[]`, like a paper with no replies. New
    `checkReferenceForRepliesDetailed(reference)` returns `{ issues, complete, unavailable? }`
    (`unavailable.reason`: `not_indexed`, `rate_limited`, `server_error`, `http_error` (any
    other 4xx), `timeout`, `network`, `malformed_response`). `checkReferenceForReplies` is
    unchanged in shape. An empty relation list (`has-reply: []`) is no longer reported as a
    reply.
  - *The expression-of-concern update type was read case-sensitively*, unlike the correction and
    retraction readers: `Expression_Of_Concern` was missed.
  - *A junk `doi` hid a valid `suggested_doi`* in the replies, expression-of-concern,
    open-access, preprint and journal-metadata (OpenAlex) checks (`doi || suggested_doi` took
    "n/a"). New `referenceDoi(reference)`: the first full DOI of the two, else the first short
    DOI (`10/abc`), else the first written; when both are full DOIs, `doi` wins. A junk `doi`
    no longer counts toward deduplication's metadata-completeness score.
  - *The DOI shape rule had two copies*: two readers allowed 3-digit registrant codes, two
    required 4. 3-digit registrants exist (10.231, 10.488, 10.978, 10.979, checked against the
    DOI handle server); `cleanDoiInput` now cuts a citation tail after them too
    (`10.231/x.` -> `10.231/x`). One exported `DOI_SHAPE`.
  - *Deduplication merged `.v1` and `.v2` under every DOI prefix.* A version ending is now
    dropped only for registrants that mint one DOI per version, each form read in Crossref
    `is-version-of` relations (figshare: DataCite): bioRxiv/medRxiv/openRxiv (`…123v2`),
    Preprints.org (`.v2`), Research Square (`/v2`), ChemRxiv (`/v2`, `.v2`, `-v2`), Cambridge
    Open Engage (`-v2`), Authorea (`/v2`), TechRxiv (`.v2`, `/v3`), PsyArXiv and the other
    Center for Open Science servers (`osf.io/x_v2`), figshare (`.v1`). `10.5555/a.v1` and
    `10.5555/a.v2` are two works. Zenodo is not in the list: its DOIs carry no version ending
    (each version has its own number), so a `zenodo.123.v1` cell in the 0.3.0 tests was a form
    that does not exist. F1000/Open Research article versions (`.1`, `.2`) are kept apart.
  - *Preprint server names came from a second, drifted table.* 10.31222 (MetaArXiv) was
    reported as engrXiv; engrXiv (10.31224) and EarthArXiv (10.31223) were not recognised; the
    EarthArXiv row (`10.32942/osf.io/`) matched no real DOI (10.32942 is EcoEvoRxiv). Preprint
    detection and deduplication now read one list, `DOI_REGISTRANTS` (`src/doi/registrants.ts`),
    each row checked against the prefix owner in Crossref and a resolved DOI. Newly recognised:
    MetaArXiv, engrXiv, EarthArXiv, EcoEvoRxiv, Research Square, Cambridge Open Engage, Authorea,
    TechRxiv and the other Center for Open Science servers (EdArXiv, LawArXiv, MarXiv, …), by DOI,
    and by URL where the server has its own address. An empty `has-preprint` list is no longer
    reported as a preprint version.
  - *A URL or a mention in the citation text overrode the DOI.* A journal article whose
    citation said "earlier version at ssrn.com" (or arxiv.org, or any preprint address) was
    reported as a preprint without asking Crossref (since 0.2.x; the 0.3.0 URL list widened it).
    Now a full DOI the author wrote (or linked through doi.org) is asked of Crossref, and
    Crossref's answer stands; when Crossref cannot answer (a DataCite or OSF DOI, or a failed
    request) the reference's link decides, never the citation text. With no full DOI of the
    author's (none, "n/a", an unexpanded short DOI, or only a tool-suggested DOI) the link and
    the text decide as before. A DOI inside a doi.org link is now read when the DOI field is
    empty, or when the DOI field holds a junk value. A tool-suggested DOI is read only after
    the link and the text, and a reported DOI is always the full DOI the decision was made on
    (never "n/a"). A Crossref 200 without a work record now counts as "could not answer".
    One rule names the DOIs the check reads (`preprintDois`), and a 210-combination test
    checks every mix of DOI, suggested DOI, link and text against that rule (it fails 67 of
    them on the previous fix). EdArXiv, PaleorXiv and BioHackrXiv are recognised at their own addresses (each
    measured to redirect to OSF). The URL patterns name
    each server exactly as the DOI list does (bioRxiv and medRxiv, which share one prefix, are
    the one refinement), and the OSF addresses (`osf.io/preprints/<slug>`) are built from the
    same list (`OSF_PREPRINT_SLUGS`). AfricArXiv is spelled as OSF spells it. A bioRxiv link's
    page ending (`v1.full`, `.full.pdf+html`, `.full-text`, `.abstract`, any `.word` after the
    identifier) no longer
    makes two works of one preprint.
    A preprint link written into the DOI field (`arxiv.org/abs/...`) is now read like the
    link field, and a server read from a link or the text no longer reports a DOI beside it
    (a Zenodo DOI was reported next to an arXiv link's verdict).
  - **A DOI copied with a link's tail was looked up as written.** In a resolver link
    (`https://doi.org/...`, `doi.org/...`) a raw `?` or `#` starts the URL's query or fragment,
    and `cleanDoiInput` now cuts it there, for every reader; a DOI written bare loses only a
    `key=value` query (`?utm_source=x`), a lone final `?` and trailing slashes. Before, only
    deduplication dropped these, so the preprint, retraction, Crossref, OpenAlex and
    citation-count lookups asked for `10.x/y?utm_source=x`, a preprint known only to Crossref
    read as clean, and a prefix-table preprint was reported with the tail in its DOI. A `#`
    or a page ending written bare is kept: registered DOIs hold them (28,387 DataCite DOIs
    contain `#`, such as `10.15475/dhz/kfn/1918/12/28#page-1`; `10.58079/pdf` and
    `10.82364/144/ssu/ref/meta/full` are DOIs), and a final `#` in a link stays (Wiley SICI
    DOIs end in `CO;2-#`). Deduplication no longer treats two DOIs that differ after a `#` as
    one work (they were merged since 0.2.x); a DOI with a fragment beside the same DOI without
    one, and a page ending (`/full`, `/pdf`), are still one work, except where dropping the
    ending would leave no DOI (`10.58079/pdf` is a DOI; it had lost its DOI identity and could
    merge with a work of another DOI). A link inside a `doi:` label is read as a link, and a
    `?` decoded from `%3F` is part of the DOI.
  - The DOAJ and OpenAlex requests now identify as `referencecheck`, with the polite-pool
    contact address.
- **Expressions of concern were never detected.** Both sources read fields their APIs do not
  serve, so every paper was reported clean. Crossref: the check read
  `relation['has-expression-of-concern' | 'is-expression-of-concern-for']` (not a Crossref
  relation type) and `relationship` (not a Crossref field); Crossref records a concern as an
  `updated-by` entry of type `expression_of_concern`, which is now read. Europe PMC: the check
  read `commentsCorrectionsList` from a `lite` search; the field is `commentCorrectionList`, it
  is served only with `resultType=core`, and the entry type is "Expression of concern in". The
  query is now scoped to the DOI field and the hit must carry the DOI. Proven on recorded
  responses (`tests/fixtures/crossref/eoc-*.json`, `tests/fixtures/europepmc/`); the two old
  tests used hand-built bodies with the same wrong fields.
- **A 200 with no record was "clean".** Crossref `message || {}` and Europe PMC `result || []`
  turned an empty, HTML or list body into a clean answer. It is now `unavailable` with the new
  reason `malformed_response`, and `complete` is false.
- **`metadata.dateIssued`** held the paper's own issue date, unpadded (`2013-7-31`). It is now
  the date of the concern notice, ISO; absent for Europe PMC, which gives none.
- **DOIs.** A DOI was cleaned in eleven places with four rules. `doi:10.x/y`, `DOI: 10.x/y`,
  `https://www.doi.org/…`, `doi.org/…`, a leading space before a resolver URL, or a
  percent-encoded DOI were read differently by different checks: the retraction check reported
  `originalPaperDOI: "doi:10.x/y"`, the preprint prefix detector missed every URL-form DOI,
  `isMalformedDoi("https://doi.org/10.1037/x")` returned `true` while `validateDOI` accepted it,
  and the expression-of-concern, preprint, replies and open-access checks put the raw string
  into the request URL without encoding (a `#` in a DOI cut the request short). Every DOI
  reader now uses `cleanDoiInput`, and every request URL encodes the DOI. Matrix: 9 consumers
  × 49 written forms, plus the pure readers.
- **Years keep their 0.2.x rules.** A shared year reader was built for this release and
  withdrawn before it shipped: six review rounds each found reference shapes that 0.2.x read
  correctly and the new reader did not (an ISO date followed by a later access year, a number
  glued to letters such as `NCI-H1975`, a dated parenthetical in a title, `1781/1998` in
  deduplication), and a wrong year rejects the right DOI. The DOI matcher, deduplication's
  `compareYear`, journal metadata and `isValidReference` read years exactly as in 0.2.x;
  `tests/parity/yearRules02.test.ts` pins them to the 0.2.x rules. Known 0.2.x gaps
  (`compareYear("(2019)", "2019")` is 0, two `"in press"` values score 0) stay until a
  redesign ships on its own.
- **Author lists.** `calculateSimilarity` joined `normalized_authors` with ", " and
  `compareAuthors` split on every comma, so `["Smith, J.", "Jones, K."]` was compared as four
  people while `["J. Smith", "K. Jones"]` was two. Arrays are now passed through; strings go
  through `splitAuthorList`, which keeps "Surname, Initials" together.
- **Names and titles.** The ASCII-only fold turned "Müller" into "m ller" and emptied every
  Cyrillic, Greek or Chinese name and title, which then scored 0.0 as if absent, so two
  identical non-Latin titles were "different". The DOI matcher's surname pattern found no
  surname in "Müller, K." (the author check was silently skipped) and rejected Crossref
  "Müller" against a reference "Muller". All now use the Unicode-aware `foldForMatch`.
- **Journal names.** OpenAlex journal matching compared lower-cased text only, so "Revista de
  Psicologia" did not match "Revista de Psicología", nor "&" match "and". Fixed (`journalKey`).
- **Preprints.** The EarthArXiv URL pattern was misspelled (`earharxiv.org`) and never matched.
- **Errata and responses were never detected.** `checkReferenceForReplies` read the relations
  `is-corrected-by` (HAS_ERRATA) and `is-response-to` (IS_RESPONSE); Crossref serves neither
  (both are rejected as relation types). Corrections are now read from `updated-by` (types
  `correction`, `erratum`, `corrigendum`; not `addendum`, which corrects nothing), with the notice DOI and its date in
  `replyDOI` and `replyDate`; responses from `is-reply-to`. Proven on recorded responses.
- **Preprint server was always "Unknown".** Crossref serves `institution` as an array; it was
  read as an object. `preprintDate` is now ISO (`2020-03-22`, was `2020-3-22`).
- **Cold Spring Harbor journal articles were flagged as bioRxiv preprints.** The 10.1101
  prefix also carries Cold Spring Harbor Laboratory Press journals (`10.1101/pdb.prot099176`
  is a journal article); the prefix rule now matches only the bioRxiv/medRxiv suffix forms
  (with `v2`, `.v1`, `.full` or a trailing period), and the new openRxiv prefix `10.64898`
  (all 453,106 of its Crossref works are posted content) is recognised.
- **DOAJ never found a journal.** The ISSN was sent without its hyphen, and DOAJ finds
  nothing for `issn:19326203` while `issn:1932-6203` finds PLOS ONE (both recorded), so every
  journal was reported "not in DOAJ". The ISSN is now read once (`normalizeIssn`) and sent
  hyphenated, and only when its check digit is right (a page range such as `1648-1655` has
  the ISSN shape); a non-ISSN gives `reason: 'invalid_issn'` without asking DOAJ. A DOAJ failure or a 200 without a result list is now
  `{ found: false, unavailable: true, reason }`, and `determineVerdict` says DOAJ could not be
  checked instead of "not found in DOAJ".
- **Expression of concern: a Crossref 404 was "clean".** A DOI Crossref does not hold (a
  DataCite or Zenodo DOI, or a typo) is now `unavailable` with the new reason `not_indexed`.
- **Journal metadata** read `container-title-short`, which Crossref does not serve; it now
  reads `short-container-title[0]`.
- **Names:** `foldForMatch` also folds ø, ł, ß, đ, ı, æ, œ, þ (`Østergaard` = `Ostergaard`),
  which Unicode decomposition leaves alone.
- **Expression of concern, Europe PMC:** the hit is matched with the shared DOI comparer, so a
  record writing `10.1371//journal…` is this paper.

- **Review 2026-11-19: shapes this release first read worse than 0.2.x.** A DOI followed by
  citation text (`...002386)`, `... [preprint]`, `...v1.full.pdf`, `... (PMID: 1)`) lost its
  bioRxiv preprint flag: `cleanDoiInput` now drops that tail for every DOI reader, keeping
  brackets that belong to the DOI (`(20)30183-5`, SICI `<...>`). It cuts at a space only when
  a bracket or a citation word (`doi`, `PMID`, `Accessed`, `Retrieved`, a URL...) follows, so
  a DOI broken by a space (`10.1371/journal.pone. 0123456`) stays whole and is still reported
  malformed, as in 0.2.x; a percent-encoded space (`10.1000/a%20b`) is kept encoded, so that
  DOI stays well-formed. Journal metadata took a page range from the text when Crossref's
  first ISSN failed the check digit: it now takes the first valid Crossref ISSN, never reads
  the text when Crossref listed any, and lists failed ones in `issnRejected`. Two symbol-only
  titles score 0, not 0.5. `HAS_ERRATA` counts one correction once whatever its DOI's case,
  never the work's own DOI, and does not fire when that is the only notice.
- **Review 2026-11-19: names are read once, by one parser, and decided on evidence.** Eight
  review rounds each fixed a name shape and broke another, because deduplication, the author
  splitter and the DOI matcher each had their own reading of a name. They now share one parser
  (`parseName`), and the release is gated on a labelled set of 1,263 decisions built from the
  Crossref fixtures (`tests/labelled/`: 565 deduplication pairs, 698 DOI candidates, labels by
  construction), per shape class, against the same set scored on 0.2.x: no class has more
  errors, and the total falls from 529 to 75. Each row also carries a fixed half (`fit` /
  `gate`); no threshold was fitted on the rows that gate it, and the errors fall on both
  halves alike (fit 255 to 43, gate 274 to 32).
  - *Deduplication* scores each pair of names by level instead of a share of letters: same
    surname with compatible given names 1; given name on one side only, a name in no shown
    order (`Wang Wei`) of which one reading fits, or a near surname (`Papadopoulos` /
    `Papadopoulou`), 0.75; same surname with a conflicting initial or given name, or with given
    names one letter apart (`Maria` / `Mario`), 0.5 (0.2.x scored `Smith, J.` / `Smith, K.` high
    enough to merge); otherwise 0 (0.2.x gave `smith j` / `jones j` 2/7). Vancouver,
    given-first and folded forms of one name, Cyrillic and Latin spellings of one name
    (`Иванов` = `Ivanova`), names with particles, and two references with the same DOI and a
    short title, which 0.2.x missed, now merge. Two references with different well-formed DOIs
    score just under the caller's threshold (a preprint and its published version, Part I and
    Part II), so the pair alone does not merge them; they can still end in one group through
    transitive closure (a third reference without a DOI close to both), and a caller comparing
    with a lower threshold than the one in the config merges them. The same DOI scores 1,
    unless the metadata contradicts it (below).
  - *The DOI matcher* reports each check (author, year, title) as `matched`, `mismatched` or
    `not_comparable`, and rejects on `mismatched` only. It now also checks the title: at least
    60% of the Crossref title's distinctive words must occur in the reference (measured on the
    first 231 candidates of the labelled set: every right candidate shares 100%; wrong
    candidates by other authors or of another year 0-25%, one 67%; Part II, correction notices
    and preprints 76-100%, which the title cannot separate).
    Cyrillic and Greek surnames are compared with Latin ones by a loose romanisation
    (`Достоевский` = `Dostoevsky` = `Dostoyevsky`, `Иванов` ≠ `Ivashov`); a name in a script
    that cannot be compared (Han, Arabic, ...) no longer rejects the right DOI: the author
    check is `not_comparable` when more of the record's authors cannot be compared than can,
    and is decided on the comparable ones otherwise. Surnames match as whole words or with
    spaces removed (`Van Dyke` = `VanDyke`), so `Li` matches neither `Liu` nor `Williams`. A
    Vancouver list (`Hoddy KK`, `Lee J-H`) is read as surnames; only name particles may stand
    before the surname.
  - Still wrong, and listed in the labelled test: Part I vs Part II and correction notices
    without DOIs merge; the matcher accepts Part II, a correction notice or a preprint for the
    published work (it does not read the record type), a one-word title (`Editorial`) when
    author and year fit, and a candidate whose title words occur in the journal name;
    one-letter surnames (`R SK`, `S. R.`) are not read, so the matcher accepts another work
    with the same title by such authors; a Vancouver list in capitals (`IWAMOTO J`) is not
    read as surnames.
- **Review 2026-11-19, round 11: reference shapes a reader meets in the wild.** The labelled
  set grew by the shapes below; at a53764f these classes were worse than 0.2.x, and all are
  now no worse.
  - *DOI matcher, authors.* A reference whose author list is given-first with full names
    (`Michael J. LaCour, Donald P. Green`, with or without `and`), a string `et al.`, no
    authors, or a corporate author (`World Health Organization`, `... Research Group`) is read
    without inventing a surname from the title or from the corporate name: the author check is
    `not_comparable` when no surname is read, so the title and year decide. A single entry
    of one surname and one initial followed by a surname-like run (`Michael J. LaCour`,
    `Michael J. van der Berg`, `Maria J. Garcia Marquez`, `Alex J. K. Smith`, `Michael J.
    LaCour Jr`, `Hoddy K. Sleep and memory ...`) can be read either as one Vancouver author or
    as a given-first name; both readings' surnames are kept and either may match the record.
    A surname of the second reading does not match a record whose title starts with that word,
    so a record by an author named like the title (`Sleep`) is not taken for `Hoddy K. Sleep
    and memory`. After `et al.` the section is a Vancouver list only. (Rounds 12 and 13: round
    11 dropped the Vancouver reading and rejected the right DOI of one-author Vancouver
    references whose title starts like a name, and read `Michael` for given-first names with a
    particle or two-word surname, both of which 0.2.x accepted.)
  - *DOI matcher, authors (round 14).* Vancouver entries with a capitalised particle or a
    two-word surname (`Van Dyke J`, `De la Cruz M`, `Le Roux P`, `Garcia Marquez G`) and
    entries closed by `et al` or `and others` without a comma are read; they used to give no
    surname, the author check was skipped and any record with the title was accepted. The
    Vancouver surname of an ambiguous section is never dropped with the other reading's
    (`Darwin C. Darwin and ...`); the other reading's surname is dropped for a record when any
    of its words is a word of that record's title (not only the first). The last given-first
    entry before the title is read (`..., Donald P. Green. Title`). A Crossref family of one
    letter with a written-out given name (`R`, `Shakthi Kiran`) is read as an initial filed
    in the wrong field: the given name is compared as the surname.
  - *DOI matcher, authors (round 15).* Vancouver entries with dotted initials (`Smith J.A.`,
    `Jones K.`), a suffix (`Smith JA Jr`, `Smith JA 3rd`) or a three-word surname (`Garcia
    Lopez Marquez G`), and Vancouver lists joined by `and`, `&` or `;`, are read; they used to
    give no surname, so any record with the title was accepted. A section read only given-first
    also keeps its first word as a second, family-first reading (`Wang Xiaoming and Li Hua` is
    Wang). Two given-first entries with a dotted initial (`Michael J. Young, Donald P. Long`)
    are a given-first list, and their surnames count even when they are title words. A name
    that runs on into the title with no period (`Smith J Sleep and memory`) is a second
    reading only, so a record by an author named like a title word is not taken for the work.
  - *DOI matcher, authors (round 16).* Every surname 0.2.x read is kept: the new readers add
    readings and never take one away, so no author section is read with fewer names than in
    0.2.x (each review round from 11 on had found a shape the new readers missed, and a list
    read as empty skips the author check). A 0.2.x name the new readers did not read does not
    count against a record whose title has that word (a reference that starts with its title,
    or `Diabetes, Obesity and ...`), except a first word followed by initials (`Smith J:
    Smith and Jones revisited`). A group author still reads no person. In a given-first list
    (`Hope A. Nakamura, Will D. Long`) the first given name is not read as a surname, and an
    entry followed by a piece that is not a name ran on into the title (`Young K Smith and
    Jones revisited`), so its surname is a second reading only.
  - *DOI matcher, authors (round 17).* An accented surname with no comma after it (`GARCÍA J`,
    `Dvořák P`) is read whole; it was cut at the accent (`Garc`), so the right record was
    rejected. A family-first name with a lower-case particle (`de Vries Jan`) matches a record
    whose family name is `de Vries`.
  - *DOI matcher, authors (round 18).* An author entry of written-out names (`Mark Little`,
    `Little Mark`, `Michael J. Young`, `Wang Xiaoming`) reads family first or given first, so
    its given name also counted as a surname: a record by another author whose family name is
    that given name (`Zoe Mark`), with the cited title and year, was accepted (0.2.x rejected
    it). Where the order is ambiguous, the record's given name must now share an initial with
    the other words of the entry; a record with no given name is compared as before. A
    citation that writes a nickname (`Bill`) for a record's formal given name (`William`) in
    such an entry is now rejected.
  - *DOI matcher, authors (round 19).* The given-name check above vetoes a record only when
    every entry of the reference that holds its family name is of ambiguous order and the
    given name fits none of them (`Mark Little and Zoe Mark` accepts Zoe Mark's record), never
    for an entry longer than four words on a side, and not when the given name is a spelling
    variant of a cited one (`Yulia` / `Julia`, `George` / `Jorge`: two edits or fewer). A
    record with family `R` and a given name in capitals (`SHAKTHI KIRAN`) is read as an
    initial filed as the family, as one in mixed case was.
  - *DOI matcher, authors (round 20).* Four shapes 0.2.x accepted are accepted again: a
    suffix (`Smith Jr`) is not taken for a given name; a sole author entry with no initials at
    the start of the reference is read family first (`Hernandez Ruiz (2014)` against a record
    by Hernandez, Maria: a second surname, not a given name); initials written on to the
    surname are dropped (`SmithJA`); and particles joined to a Crossref family match the
    surname after them (`DeJong` / `Jong`, `VanDerBerg` / `Berg`; not `Mac`, `Mc`, `O`, `D`, so
    `MacDonald` is not `Donald`). Known limit, the same as 0.2.x: a sole author written given
    name first (`Ana Muñoz (2014)`) is accepted against a record whose family name is the cited
    given name (`Ana`) and that has the cited title and year.
  - *DOI matcher, authors (round 21).* The sole-entry reading above also holds before `et al.`
    or `and others` (`Hernandez Ruiz et al. (2014)`), for an entry with no initials; the same
    known limit then covers `Mark Little et al.`. When two or more of a record's authors each
    open a different author entry (`Hernandez Ruiz and Lopez Garcia (2014)` and a record by
    Hernandez and Lopez), the reference lists them family name first and the given-name check
    does not apply. A given name written as one word is a spelling of the same name written in
    parts (`Hsiao-Ming` / `Xiaoming`). Particles joined to the reference's surname are dropped
    too (`DeJong, P.` / a record by Jong), and initials glued to a surname with a capital or a
    hyphen inside it (`McDonaldJA`, `VanDerBergJ`, `Smith-JonesJA`). Known limit: a romanisation more than two edits away
    (`Zongdao` / `Tsung-Dao`) is taken for another given name, like a nickname.
  - *DOI matcher, authors (round 22).* Initials glued to a two-letter surname (`XuJ`, `LiJ`) or
    in front of a surname (`JSmith`) are dropped, and so are initials glued to a Crossref family
    (`SmithJA`). A glued `O` or `D` stays part of the surname (`OBrien` is not `Brien`, as
    `MacDonald` is not `Donald`; 0.2.x accepted both by substring). The given-name check reads only the words before the record's title, so a title word
    next to the family name is not a given name (`WangL. 2014. Wang Group Studies`). The
    family-first reading of round 21 applies only to entries with no initials: in
    `Garcia Lopez, M., Rosa Diaz, A.` a record by Ana Garcia and Luis Rosa is rejected.
  - *DOI matcher, authors (round 23).* The record's title is looked for only where a sentence
    starts (after a period, colon, question mark or year), so a title that opens with a cited
    given name (`Hope Rowe, Anne Bell (2014). Hope.`) no longer switches the given-name check
    off. The family-first reading of round 21 applies only where the reference has no
    `Surname, I.` pair, as 0.2.x read it: `Mark Little, Grace Collins` against a record by Zoe
    Mark and Quinn Grace is rejected. A year right after a sole author entry ends it like a
    period (`Hernandez Ruiz, 2014, Diabetes in adults`).
  - *DOI matcher, authors (rounds 24-25).* Where the record's family was matched only by a
    reading 0.2.x did not make (`Mark` in `Mark Little, Grace Collins`), the given-name compare
    is strict. A shared initial counts as agreement only when one side is an initial
    (`Little` / `L.`). Two written-out names must also share their first two letters, or the
    shorter one (three letters or more) must have its letters in order in the longer one
    (`Kate` / `Katherine`, `Tom` / `Thomas`). So a record by Larry Mark, or by Louis Mark
    against `Mark Lu`, is rejected, as 0.2.x rejected it. Where 0.2.x read the surname too
    (`Mohamed Hassan, Grace Collins` and a record by Hassan, Muhammad), any shared initial
    still agrees, so spellings and nicknames with the same first letter (`Piotr` / `Peter`,
    `Jim` / `James`) keep the right record. Known limit: a record given name that shares the
    first two letters of the cited surname (Lisa Mark against `Mark Little`) is still accepted.
  - *DOI matcher, authors (round 26).* Whether 0.2.x matched the family is judged by 0.2.x's
    own reading, letter for letter: it cut `García` to `Garc`, which still matches a record
    family `Garcia`, so the lenient compare keeps that record (`Mohamed` / `Muhammad`); where
    0.2.x read no surname at all (`Núñez Piotr`), the compare is lenient too. In the strict
    compare an initial before the family does not count when a written word follows it
    (`J. Mark Little`: the `J.` is Little's), so a record by Jane Mark is rejected. A title of
    two or more words is also found after a comma (`Mark Little, Grace Collins, Mark my
    words`), so a given name inside the title no longer switches the check off.
  - *DOI matcher, authors (round 27).* Whether 0.2.x read the first word only is also judged by
    its own ASCII reading: an accent hides a comma pair from it (`Hernández Núñez, López
    García`), so it read the first word, and the first-entry and family-first exemptions apply as
    they did there. The right record by Hernández and López is accepted again.
  - *DOI matcher, authors (round 28).* A period after an initial starts the title only when the
    words found do not end an author entry: in `Zoe A. Mark, Anna B. Hope (2014). Hope.` the
    `Hope` after `B.` is Anna's surname, so a record by Carl Hope titled "Hope" is rejected
    (0.2.x rejected it) and the record by Anna Hope is accepted.
  - *DOI matcher, list numbers (found by the release corpus diff).* A list number
    before the first author (`15. `, `[3] `, `(4) `, `4) `) is dropped before the reference is
    read: with it, `15. Surname MA, Next M` was read as the authors `MA` and `AI`. On 54
    numbered references from real reference lists, right records accepted went from 12 of 27 to
    26 of 27 (0.2.x: 14 of 27).
  - *DOI matcher, titles.* Title words are compared by stem (`organisation` = `organization`,
    `behaviour` = `behavior`, `modelling` = `modeling`, `norms` = `norm`); the main title and
    the full title (with subtitle) are each tried, either may pass, so a reference that drops
    the subtitle is accepted; a title cut with `...` or `…` is compared on the words before the
    cut; a one-word main title that occurs in the reference is `not_comparable`; a title of
    three words or fewer that shares at least one word but not 60% is `not_comparable` when
    author and year both match (`Neural nets` for `Neural networks`), and still rejects
    otherwise.
  - *Deduplication.* `Maria Garcia` / `Mario Garcia`, `Wang Li` / `Wang Lin`, `John Smith` /
    `Jon Smith` score 0.5 (were 0.75 as near names), and a reading with an equal surname wins
    over a near-surname reading. `O'Brien, K.` and `o brien z` (an apostrophe written as a
    space, `d` added to the name particles) are the same surname with conflicting initials,
    0.5. `Smith John A.` is surname Smith with initials JA.
- **Owner decisions in round 11** (also in docs/API.md):
  - *A first-author-only list merges with the full list.* A list that names only the first
    author or authors (with or without `et al.`) and agrees at every position, each pair at
    least 0.75, scores the mean of those pairs (`compareAuthors`), not the symmetric average,
    which counted every unnamed author as a miss.
  - *One preprint, one work.* The DOI comparison ignores a link tail (`/full`, `/pdf`, `/epdf`,
    `/abstract`), a query or fragment, a bioRxiv/medRxiv/openRxiv version (`v2`) and a
    `.v1`-style version (figshare, Zenodo). A preprint and its published version, which carry
    different DOIs, stay two works.
  - *The same DOI with contradicting metadata is not forced to 1.* When the author score and
    the title-word share of two references with one DOI are both below 0.3
    (`SAME_DOI_CONTRADICTION`), the weighted score decides and `doiRelation` returns
    `'same-contradicted'`. The title side is the share of the shorter title's words (three or
    more letters) found in the other title, not the edit-distance `compareTitle`: on the
    labelled set, two unrelated titles scored 0.31 and 0.37 by edit distance. A same-DOI pair
    with a different title but matching authors still scores 1.

### Added
- `JournalMetadata.issnRejected`: ISSNs Crossref listed that fail the check digit.
- `findDOIFromReferenceDetailed(referenceText, creds?)`: the DOI search with `status`
  (`found`, `no_match`, `skipped_unpublishable`, `lookup_failed`), every rejected candidate
  with its reason, and the count dropped under the relevance threshold. `findDOIFromReference`
  returned `null` for all four, and rejected candidates were only logged.
- Shared readers, exported: `cleanDoiInput`, `doiForUrl`, `foldForMatch`, `splitAuthorList`,
  `formatDateParts`, `journalKey`, `normalizeIssn`.
- `compareAuthors` accepts a string array as well as a string.
- `parseName(name)` and `ParsedName` (`surname`, `initials`, `given`, `order`: `'known'` /
  `'unknown'`, `raw`): the one name reading deduplication uses.
- `DoiMatchCheck` (`matched` / `mismatched` / `not_comparable`); `authorCheck`, `yearCheck`
  and `titleCheck` on a `CrossrefResult` found by the DOI search and on each
  `RejectedDoiCandidate`; `DoiSearchOutcome.notComparable` counts candidates per check that
  was `not_comparable`. New rejection reason `Title mismatch: ...`.
- `doiRelation(ref1, ref2)` and `DoiRelation` (`'same'`, `'same-contradicted'`, `'different'`,
  `null`), and `SAME_DOI_CONTRADICTION` (0.3): how two references' DOIs relate, as
  `calculateSimilarity` uses it.
- `findDuplicateGroups(pairs, diagnostics?)` and `DuplicateGroupingDiagnostics`: pass an object
  and `droppedDifferentDoi` is set to the number of pairs dropped because their references carry
  different DOIs (they were dropped silently).
- `tests/labelled/` (the labelled release set and its 0.2.x baseline counts) and
  `scripts/labelled-report.mjs` (scores any build on the set; `--compare` fails when a class
  is worse than a baseline; `--halves` prints the totals on each fixed half of the set).

### Changed
- `CORRECTION_NOTICE` is gone: it read a field Crossref does not serve and never fired, and a
  correction is not an expression of concern (corrections are `HAS_ERRATA`).
- `EocUnavailableReason` gains `malformed_response` and `not_indexed`.
- One shortDOI shape (`SHORT_DOI`, exported from `src/util/normalize.ts`): the token starts with a
  letter or digit (`10/gt3vmw`). `isMalformedDoi` and `isShortFormDoi` no longer accept `10/-abc`,
  `10/.abc` or `10/_abc`, which cleanDoiInput already did not read as a shortDOI (review 10).
  `normalizeAbstractDoi` uses the shared `DOI_SHAPE`, so `10.1/x` and `10.12/x` (a 1- or 2-digit
  registrant, no DOI) return `null` like every other reader.
- `CrossrefResult.publishedDate` is ISO at Crossref's precision: `"2019-03-05"`, `"1998-02"`
  (was `"2019-3-5"`, `"1998-2"`), as are the preprint, reply and expression-of-concern dates.
  `validateDOI` and the DOI search now share one record mapper. JavaScript's `new Date()` reads
  a date-only ISO string as UTC midnight, so west of UTC `new Date("2019-01").getFullYear()` is
  2018: read the year from the string (`Number(s.slice(0, 4))`).
- The lockfile pins `follow-redirects` 1.16.3 (via `axios`), clearing three high advisories in
  1.16.0. A consumer resolves its own copy from `axios`'s range; `npm audit fix` there does the same.
- The dev dependency `rimraf` is gone (its `minimatch`/`glob` carried three moderate advisories, and
  its fixed version needs Node 20): `npm run clean` uses Node's own `fs.rmSync`. `npm audit` reports
  0 vulnerabilities.

### What a consumer does differently
- Expect new expression-of-concern findings: the check works for the first time. One concern
  found by both sources is two issues (one per source). Nothing else is required. A consumer that rendered `publishedDate` sees zero-padded dates. A
  consumer that wants to say "DOI search failed" rather than "no DOI found" switches to
  `findDOIFromReferenceDetailed`. Author scores in deduplication change for most inputs (by
  level, not by letters: different surnames score 0 and near surnames 0.75, the same surname
  with another initial 0.5, a first-author-only list the score of the authors it names), two
  references with different DOIs score just under the threshold in the config (a caller that
  compares with a lower threshold, or transitive closure through a third reference, can still
  join them), and the same DOI scores 1 unless `doiRelation` says `'same-contradicted'`; year
  scores are unchanged. `findDuplicateGroups(pairs, diagnostics)` counts the different-DOI
  pairs it drops. A found DOI whose `authorCheck`, `yearCheck` or `titleCheck` is
  `not_comparable` was accepted on less evidence: show it as such. The DOI search now rejects
  candidates whose title does not fit, so some DOIs 0.2.x found are no longer found. On the
  labelled set (1,263 rows) every candidate 0.2.x accepted and 0.3.0 rejects is a wrong one;
  0.3.0 rejects one right candidate (one-letter surnames, `R SK`), which 0.2.x rejected too.

## 0.2.0 — 2026-10-14

### Added
- `fetchAbstract(doi, options?)` and `fetchAbstracts(dois, options?)`: the abstract of a work by
  DOI, trying Crossref (publisher JATS), OpenAlex (`abstract_inverted_index`), Semantic Scholar
  (only when `semanticScholarApiKey` is passed) and Europe PMC, first usable (>= 200 characters)
  wins. Every source tried is reported in `attempts` (`found`, `absent`, `too_short`, `error`).
- `status` keeps three facts apart: `found`; `not_found` (every source answered, none had one);
  `error` (none had one and at least one source failed, so absence is not established).
- Cross-document cache keyed by normalised DOI (`AbstractCache`, `MemoryAbstractCache`); only
  `found` and `not_found` are cached, an `error` is retried.
- `MetadataCredentials.semanticScholarApiKey` (optional).
- Results carry `sourcesTried` and `shortAbstract` (the longest text under 200 characters, kept
  when nothing longer exists); `fetchAbstracts` returns `invalid_doi` for an input that is not a
  DOI instead of dropping it.

### Guarantees checked before release (review 2026-10-14)
- A cached `not_found` is reused only by a lookup asking no more sources than it consulted.
- A 200 response with an unexpected body (HTML block page, error envelope) is `error`, never
  "no abstract", and is not cached.
- A Europe PMC hit is accepted only when its DOI is the requested one.
- Every source's record must name the requested DOI (`sameDoi`; repeated slashes are
  equivalent): a merged or redirected record for another work is an `error`, never `found`.
- An empty 200 body, a malformed record, or an OpenAlex index with gaps or reused positions is an
  `error`, never "no abstract" or a silently altered text.
- A cached `found` answers only lookups that allow its source; a cached `not_found` expires after
  `notFoundMaxAgeDays` (default 30); `MemoryAbstractCache` copies in and out.
- Markup: named entities decoded, one abstract per field (English first), literal `<` text kept,
  a "Summary"/"Abstract" heading stripped only as a heading.
- Reviewed by two other models (tier-3 cross-model consult) before release; every confirmed finding has a regression test in `tests/abstract/consult.test.ts`.
- The documentation gate normalises CRLF before parsing the README (a Windows checkout made it
  report "no offline js block").

### What a consumer does differently
- Nothing changes for existing checks. To use abstracts, pass an `AbstractCache` backed by your
  database so lookups are shared across documents.

## 0.1.8 — 2026-09-30

**Documentation only; no change to library behaviour.**

### Added
- README rewritten to cover every check: method and data sources (cited by DOI), install, a
  runnable quickstart (an offline block and a live-API block, each with its real output),
  how to read the results, configuration, limitations and failure modes, maintainer scripts,
  how to cite. The full reference for all 84 exports, every result field and every issue code
  is in `docs/API.md`.
- `CITATION.cff` and `CONTRIBUTING.md`.
- Documentation-drift gate `scripts/check-docs-coverage.mjs` (`npm run docs:check`). It derives
  the public surface from `src/index.ts` with the TypeScript compiler, plus issue codes,
  `process.env` reads and maintainer-script flags, and fails when any is missing from the
  docs, when the changelog, README install pin and `CITATION.cff` disagree with
  `package.json`, or when the README quickstart does not run against a fresh build
  (`--online` also runs the live-API block). Pinned two-sided by
  `tests/docsCoverageGate.test.ts`.

### Fixed (documentation)
- README install pin named v0.1.1; it now names the current release.
- "the library never reads environment variables": `formatError` reads `NODE_ENV`. The README
  and the `MetadataCredentials` comment now say so.
- `getOpenAlexEmail`'s comment said it reads `OPENALEX_EMAIL` and falls back to
  `CROSSREF_EMAIL`; it reads only `creds.openAlexEmail`, else `DEFAULT_POLITE_EMAIL`.
- `crossrefGet`'s comment said 5xx responses back off 2 s, 4 s, 8 s; it retries only 502, 503
  and 504, waiting 2 s then 4 s.

### Documented (previously undocumented behaviour)
- The expression-of-concern `KnownList` source is a stub that always reports clean and is
  listed in `sourcesChecked`.
- Several checks return the same value on a network failure as on a clean answer
  (open access, preprint, replies, `checkReferenceForEOC`, citation counts, `checkDOAJ`).
- Declared-but-unused fields and values (`PluginConfig.use*`, `cacheExpiry`,
  `journal_validation_checked_at`, open-access `bronze`/`closed`, reply type `correction`).
- `isMalformedDoi` checks shape only (`10.1037/0` is not flagged).

## 0.1.7 — 2026-09-27

**The fixture capture scripts no longer carry a hardcoded contact address.**
Both `tests/fixtures/crossref/capture.mjs` and `tests/fixtures/doiorg/capture.mjs`
sent a committed email address as the polite-pool `mailto` in their User-Agent.
They now read it from the `CROSSREF_MAILTO` environment variable, have no
default, and exit with an explanation when it is unset or blank:

```powershell
$env:CROSSREF_MAILTO = "you@example.org"; node tests/fixtures/crossref/capture.mjs
```

### Added

- `tests/hygiene/noPersonalEmail.test.ts` fails when any file `git ls-files`
  reports contains an `@gmail.com` or `@hku.hk` address. One address is allowed
  in one file: `DEFAULT_POLITE_EMAIL` in `src/http/credentials.ts`, the
  library's shipped polite-pool fallback. It carries two controls — it must see
  tracked files, and its pattern must match planted addresses — so a broken
  scan cannot pass as a clean tree.

### Unchanged

- No file under `src/` changed, so library behaviour is identical to 0.1.6,
  including the `DEFAULT_POLITE_EMAIL` fallback sent to Crossref and OpenAlex
  when a consumer supplies no `creds`.

**What a consumer must do:** nothing. Repinning to 0.1.7 is optional.

## 0.1.6 — 2026-09-12

**axios was pinned to `^1.6.2`, resolving to `1.16.1` — the range covers 10
published advisories, one of them HIGH.** axios is this library's only runtime
HTTP dependency (every Crossref, doi.org, OpenAlex, OpenCitations and Unpaywall
call goes through it), so a consumer installing `referencecheck` inherited all
ten regardless of whether any code here exercises the vulnerable path.

Measured with `npm audit` against the previously locked `1.16.1`, 2026-09-12:

| severity | count | worst finding |
|---|---|---|
| high | 1 | `GHSA-gcfj-64vw-6mp9` — the Node HTTP adapter can reuse an inherited proxy after interceptor-config cloning, leaking proxy credentials to the wrong host |
| moderate | 9 | prototype-pollution via cloned/nested request options (4 GHSAs), DoS via unbounded `formToJSON`/`formDataToJSON` recursion (3 GHSAs), `maxBodyLength` bypass on HTTP/2 and fetch-adapter streamed uploads (2 GHSAs) |

All ten advisories close at `axios@1.18.0`; every one of their ranges reads
`< 1.18.0`, none `< 1.20.0`.

### Changed

- `dependencies.axios` range raised `^1.6.2` → `^1.18.0`; installed version is
  now `1.20.0`. `npm audit` reports 0 vulnerabilities (info/low/moderate/high/
  critical) after the bump, verified against the same lockfile mechanism.
- No source change and no behavior change — this is a dependency-range bump
  only. Existing tests are unaffected; they exercise this library's own logic,
  not axios's internals.

**What a consumer must do:** repin the tag
(`github:giladfeldman/referencecheck#v0.1.6`) and reinstall. Because npm
resolves this package via git tag + lockfile rather than the registry, `npm
audit` in a consumer tree will not surface this on its own until the lockfile
is regenerated against the new tag — see `DOWNSTREAM.md` for why `npm ls` and
`npm install --dry-run` can both report a version that is not actually
installed.

## 0.1.5 — 2026-09-12

**A shortDOI is an alias, not a malformed DOI.** `0.1.4` shipped
`isShortFormDoi`, which lets a caller refuse a lookup on `10/gt3vmw` — correct,
because handing an unexpanded alias to Crossref returns a 404 or a spurious
fuzzy match. But refusing was the only thing a caller could do with one, and a
shortDOI is not a defect: it stands for exactly one canonical DOI, and the
resolver will say which.

### Added

- **`expandShortDoi(doi, options?)`** — resolves `10/<token>` to its canonical
  DOI through one manual hop of the doi.org redirect. Measured against the live
  resolver, 2026-09-12:

  | input | status | Location |
  |---|---|---|
  | `10/gt3vmw` | 301 | `https://doi.org/10.1111/ECIN.13244` |
  | `10/b77m95` | 301 | `https://doi.org/10.1037/H0054651` |
  | `10/aabbe` | 301 | `https://doi.org/10.1002/(SICI)1097-0258(19980815/30)17:15/16%3C1661::AID-SIM968%3E3.0.CO;2-2` |
  | `10` | 400 | — |
  | `10/zzzzzzzzzz` | 404 | — |
  | `10.1111/1467-9280.00441` | 302 | `https://journals.sagepub.com/...` |

  The discriminator is therefore **not** "there was a redirect": a canonical DOI
  also redirects, straight to the publisher. An expansion is accepted only when
  the resolver answers 3xx with another **doi.org** URL whose path is a
  canonical DOI. Exactly one hop is followed; going further walks into publisher
  redirect chains that carry no DOI at all.

  Anything that is not the shortDOI form — a canonical DOI, a bare `10`, a
  non-string — returns `not-short-form` **without a network request**. That
  bound is the point: this function can only change the verdict for inputs
  `isShortFormDoi` already identifies.

- **`readExpansionTarget(location)`** — the pure half, for callers that already
  have a Location header.
- **`clearShortDoiCache()`** — clears the 24h in-memory expansion cache.

### Two traps this implementation is built around

- **The Location path is taken verbatim.** `10/aabbe` expands to a DOI whose
  suffix contains parentheses, a colon, angle brackets **and two slashes**. A
  `/10\.\d{4,9}\/[^\/]+/` style parser truncates it to
  `10.1002/(SICI)1097-0258(19980815`, which returns Crossref **404** while the
  verbatim form returns **200**. So the path is read with
  `decodeURIComponent(new URL(loc).pathname)` and nothing cleverer, and that DOI
  is a recorded fixture.

- **Case.** The resolver returns the registrant's casing (`10.1111/ECIN.13244`);
  Crossref normalises to lower case (`10.1111/ecin.13244`). Both resolve, so
  lookups are safe either way — but a caller that persists or de-duplicates on
  the redirect's string will hold two spellings of one DOI. Prefer Crossref's
  `message.DOI`, or lower-case before keying.

### Honesty of the failure modes

`ShortDoiExpansionReason` is exhaustive and has no catch-all: `expanded`,
`not-short-form`, `not-registered`, `malformed`, `no-redirect`, `off-resolver`,
`unexpanded-target`, `network-error`. A caller must not be able to collapse
"this alias is not registered" into "we could not reach the resolver" — those
are opposite facts about the reference, and only the first licenses telling an
author their DOI is unusable. For the same reason a `network-error` is **not**
cached: one unreachable minute must not become an hour of references wrongly
reported as unresolvable.

### Tests

21 new tests, every HTTP payload a recorded doi.org response
(`tests/fixtures/doiorg/capture.mjs`). Four sabotages were applied one at a
time and each reddened only its own tests: reading the suffix by regex → only
the exotic-suffix test; dropping the doi.org host check → only the two
off-resolver tests; dropping the short-form guard → only the two
never-called controls; caching network errors → only the not-cached test.

## 0.1.4 — 2026-09-12

**0.1.3 shipped the coverage flags over Crossref detection code that could never
fire.** The Crossref path read `message.update`; Crossref does not serve that
field. The real relation key is `message['updated-by']`. So the only surviving
Crossref detection was a title substring match, and the library's own test kept
the suite green by hard-coding the fictional field.

Measured against the **live compiled library and the live Crossref API**,
2026-09-12 — six DOIs, three genuinely retracted and three healthy controls:

| DOI | truth | 0.1.3 says | 0.1.4 says |
|---|---|---|---|
| `10.1126/science.1256151` (LaCour) | retracted | **not retracted** | retracted |
| `10.1538/expanim.54.1` | retracted | **not retracted** | retracted |
| `10.1016/S0140-6736(97)11096-0` (Wakefield) | retracted | retracted | retracted |
| `10.1038/nature12373` | clean | clean | clean |
| `10.57656/sc-2025-0013` ("Retracted Publications in Indian Science") | clean | **retracted** | clean |
| `10.1126/science.aac6638` (a retraction *notice*) | clean | **retracted** | clean |

**0.1.3 got four of six wrong, and reported `complete: true` on every one.** Two
were false cleans; two were false positives. Wakefield survived only because its
title literally begins "RETRACTED:".

The false positives are the half nobody was looking for, and they matter most to
this library's actual users: a Crossref search for meta-science papers *about*
retraction returned **8 of 8** healthy papers whose titles contain "retract",
every one of which 0.1.3 reports as retracted. That is the literature a
meta-science bibliography is full of.

### Fixed

- **Crossref retraction detection now reads `updated-by`, the field Crossref
  serves.** `message.update` is `undefined` on every work tested, retracted and
  healthy alike. `updated-by` entries carry `source: "retraction-watch"`, so
  Crossref relays Retraction Watch data directly.
  - A retracted paper's `updated-by` commonly lists corrections alongside the
    retraction (Wakefield: a 2004 correction at index 0, the 2010 retraction at
    index 1), so the entry is selected by `type`, never by position.
  - The relation is dated with `updated`; `date` is still read as a fallback.
- **`update-to` is deliberately NOT read as evidence of retraction.** It appears
  on the retraction *notice* and names the paper the notice retracts, so reading
  it would invert the relation and flag every notice as a retracted paper.
- **The title heuristic is now a delimited publisher marker** — ALL-CAPS,
  bracketed, or followed by a colon or dash (`RETRACTED:`, `RETRACTED ARTICLE:`,
  `Retracted:`, `[Retracted]`, `WITHDRAWN`, `REMOVED:`) — instead of a
  `title.includes('retract')` substring test that flagged every healthy paper
  whose title begins "Retracted Publications…".

  A first cut of this release used an ALL-CAPS-only rule. The review below
  showed that loses real retractions: `10.1109/icaccs60874.2024.10717184`
  ("Retracted: Faux Reality Detector") and `10.3892/ol.2018.7943` ("[Retracted]
  Pediatric sarcomas (Review)") are genuinely retracted and deposit an **empty**
  `updated-by`, so the title is their only signal.
- **The `message.type === 'retraction'` branch is removed: it was dead code.**
  `retraction` is not a Crossref work type — the filter returns HTTP 400 where
  `type:journal-article` returns 200 over 123M works, and the `/types` registry
  contains no such id.
- **`checked` and `complete` no longer report a clean while a source went
  unread.** `checkRetraction` hard-coded `checked: true` on the Crossref-clean
  early return, so an OpenRetractions failure followed by a Crossref 200 was
  stamped complete. The mirror case was already correct, so the dedicated
  retraction index's silence was ignored while the general bibliographic
  record's silence was not. Both are now `sourcesUnavailable.length === 0`,
  matching this module's own docstring and `expressionOfConcernService.ts`.
  (0.1.3's CHANGELOG already *claimed* this behaviour; the code never had it.)
- **`checkRetractionDetailed`'s `complete` no longer absorbs a positive
  finding.** It was `isRetracted || checked`, which called a result complete
  whenever a retraction was found even with an index unread. Verdict and
  coverage are now independent.

### Added

- **`RetractionInfo.sourcesChecked`** — which sources actually answered and so
  produced this result. A fallback is never silent.
- **`RetractionCheckOptions`**, accepted as an optional second argument by
  `checkRetraction`, `checkRetractionDetailed` and `checkMultipleRetractions`:
  - `creds` — Crossref polite-pool identity, now threaded through to
    `crossrefGet`. Previously this path had no way to receive it, so a
    consumer's `CROSSREF_EMAIL` was dropped and every request was attributed to
    the library's default contact. Matches `validateDOI(doi, creds)`.
  - `sources` — which indexes to consult. Defaults to
    `DEFAULT_RETRACTION_SOURCES`, exported.
- **`RetractionSourceName`** and **`DEFAULT_RETRACTION_SOURCES`** exports.
- `tests/fixtures/crossref/` — six **verbatim recorded Crossref response
  bodies**, with the `capture.mjs` that re-records them from the live API. The
  0.1.3 suite passed because its fixture was hand-built; a synthetic fixture
  cannot tell you the rule is wrong, only that your fixture is.
- `tests/retraction/retractionDetection.test.ts` — 7 tests including a
  **calibration test**: detection must fire on a known-retracted DOI whose title
  contains no retraction marker (LaCour). That is the test 0.1.3 lacked and the
  one that would have caught this.
- `tsconfig.test.json` so test-only helpers compile outside `rootDir: ./src`.

### Found by a three-model review, and fixed before release

The first cut of v0.1.4 was reviewed by **Fable 5** (anthropic), **Sonnet 5**
(anthropic) and **Grok 4.6** (xai). Two providers, not three — the OpenAI seat was
unavailable and was substituted. Every finding below was **reproduced through the
compiled library against the live Crossref API** before anything was changed, and
each has a regression test watched failing against the pre-fix code.

- **False clean: `withdrawal` and `removal` were not detected.** Crossref serves
  these as first-class `updated-by` types whose labels contain no "retract", so a
  retraction-only matcher reported genuinely pulled papers as clean —
  `10.1002/14651858.cd009522` (a withdrawn Cochrane review),
  `10.1016/j.crad.2024.02.007`, `10.1016/j.asr.2025.03.045` (an Elsevier removal).
  Detection now covers `retraction`, `partial_retraction`, `removal` and
  `withdrawal`. Found independently by all three seats.
- **False clean: a Crossref 404 was treated as a clean bill of health.**
  OpenRetractions is a retraction index, so a 404 there means "not retracted".
  Crossref is a bibliographic register, so a 404 there means "not a Crossref
  work" and says nothing about retraction. `10.5281/zenodo.3242591` (a Zenodo
  DOI) and LaCour's DOI with one character appended both returned
  `checked: true, complete: true, isRetracted: false`. A Crossref 404 is now the
  new unavailable reason **`not_indexed`**. The asymmetry is deliberate and
  per-source.
- **False clean: `sources: []` returned a confident clean having consulted
  nothing.** `checked` now also requires `sourcesChecked.length > 0`.
- **False clean: title markers publishers actually use were missed** — see the
  title-heuristic note above.
- **False RETRACTED: a withdrawn preprint was reported as retracted.**
  `10.31234/osf.io/etvnm_v1` is a PsyArXiv preprint titled simply "WITHDRAWN".
  OSF preprints are routinely withdrawn because the work was published elsewhere,
  not for misconduct. Flagging it is right; calling it *retracted* to a psychology
  author is a false claim about their bibliography. Hence `retractionType`.
- **Wrong number: the title path returned the paper's PUBLICATION date in
  `retractionDate`.** There is no notice to date on that path, so the field is now
  absent rather than wrong.
- **Understated verdict: selection was by array position.**
  `10.33552/ojdoh.2018.01.000503` lists twelve notices with `partial_retraction`
  ahead of `retraction`, and the weaker one was reported. Selection is now by
  severity, then by earliest date — `10.1007/s11277-021-09072-0` carries a
  publisher retraction dated 2021-09-11 and a Retraction Watch record dated
  2022-12-06, and the retraction happened on the earlier date.
- **Corrected claim: the "14 of 14" coverage figure in the first cut was
  circular.** That corpus was drawn from Crossref's own `update-type:retraction`
  filter, so it had the relation by construction and could not measure what
  `updated-by` misses. On five well-known retractions chosen independently (Mehra
  2020, STAP, Stapel 2011, Séralini 2012, Hwang 2005) `updated-by` carried the
  retraction **5 of 5** and a capitalised title marker only **3 of 5** — but the
  two empty-`updated-by` cases above prove coverage is good, not total. Stated in
  the module header as a known limit rather than implied away.

### Added by that review

- **`RetractionInfo.retractionType`** — `retraction` | `partial_retraction` |
  `removal` | `withdrawal`. **`isRetracted` means "this work has been pulled and
  must not be cited as an ordinary reference"**, so a consumer reading only the
  boolean cannot silently drop a withdrawal. Anything that renders a verdict to a
  reader must use `retractionType` for the wording — `retractionReason` now names
  it in words too ("Withdrawn", "Partially retracted").
- `tests/retraction/retractionUpdateTypes.test.ts` — 16 tests, 12 of which fail
  against the pre-review code; the 4 that pass are the two-sided controls, which
  must pass on both.
- Eight further recorded Crossref fixtures covering every case above.

**Consumer action:** Scimeto should read `retractionType` and stop rendering the
word "retracted" for a withdrawal or removal, and should surface `not_indexed`
distinctly — a Zenodo or DataCite DOI is now honestly reported as unchecked
rather than silently clean.

### Changed — read this before upgrading

**OpenRetractions is no longer consulted by default.** `api.openretractions.com`
does not resolve: `EAI_AGAIN` on both `api.openretractions.com` and
`openretractions.com`, measured 2026-09-12, while `api.crossref.org` resolved on
the same call. Combined with the strict completeness rule above, leaving it in
the default list would mark **every** lookup incomplete forever — an alarm that
fires on every reference tells a reader nothing and would drown the genuine
Crossref failures it exists to surface.

It costs no coverage: Crossref's `updated-by` entries carry
`source: "retraction-watch"`, so Crossref relays the same data OpenRetractions
was built on. The source is **not deleted** — pass
`{ sources: ['openretractions', 'crossref'] }` to consult it if the host
returns, and its behaviour stays pinned by tests. Dropping it also removes a
failing DNS lookup from every single reference check.

`RetractionInfo` gained a field and both functions gained an optional argument,
so existing single-argument call sites keep compiling and behaving as before —
except that they now detect retractions they previously missed, and stop
flagging papers that were never retracted.


## 0.1.3 — 2026-09-10

**The same defect 0.1.2 fixed for Expression of Concern was still live in the
retraction path.** `checkRetraction` returned `{ isRetracted: false }` for a
Crossref **429 or timeout** exactly as it did for a genuine clean answer, and
callers read the boolean bare — so a rate-limit storm printed a clean
bibliography over references nobody had successfully looked up. On a tool whose
whole purpose is that check, a retraction lookup that silently passes when it
did not run is the worst available failure.

Two-sided control on the coverage gap itself: Expression of Concern had 19 test
references; the retraction path had **zero test files**. The gap was in
coverage, not in anyone's search for it. The 0.1.2 note above records **81
Crossref 429s in one real SciMeto run**, so the failure mode is measured.

### Added
- `RetractionInfo.checked` — true only when a source actually answered. Read it
  before trusting `isRetracted === false`.
- `RetractionInfo.sourcesUnavailable` — every source that could not be reached,
  and why (`rate_limited` / `timeout` / `server_error` / `network`).
- `checkRetractionDetailed(doi)` → `{ retraction, complete, sourcesUnavailable }`.
  Prefer it anywhere the result reaches a reader. Mirrors
  `checkReferenceForEOCDetailed`.
- `tests/retraction/retractionCoverage.test.ts`, 9 tests, offline and
  deterministic (axios and `crossrefGet` mocked — a live-API test cannot express
  "and now Crossref rate-limits you").

### Changed
- A **404 is now treated as an answer** ("this DOI is not in that index"), while
  429 / timeout / 5xx / socket errors are treated as no answer at all. That
  distinction is what the old single `isRetracted: false` collapsed.
- Crossref answering with an ordinary article now returns an explicit
  `checked: true` negative rather than falling through to the shared bottom
  return.
- `checked` is false when **any** source went unread, even if the other
  answered: retraction is a positive-detection problem, so an unread index is a
  real chance of a missed retraction.

### Not changed
- `checkRetraction`'s signature. This library is consumed by SciMeto through the
  barrel `src/index.ts`, so the published shape is added to, never broken.

### Verified
Watched **RED first, on the real module**: with only the two defective lines
restored (the new types kept, so the failure is in the assertions and not in
compilation), exactly the 5 defect-detecting tests fail while the 4 controls —
clean answer, 404-is-an-answer, a real retraction found, a retraction still
found while the other index is rate-limited — keep passing. Restored: 9/9.
Full suite 132/132 across 11 files, `tsc --noEmit` clean.

**Note for whoever runs these:** `npx jest` cannot run this repository's tests
at all (`TS1378: top-level await`); only `npm test`, which sets
`--experimental-vm-modules`, works. That is pre-existing and applies to the
0.1.2 Expression-of-Concern tests too.

## 0.1.2 — 2026-08-21

**A rate-limited Expression-of-Concern lookup reported as "clean".** Every source
function returned `ExpressionOfConcernIssue | null`, and `null` meant all of: no
expression of concern, DOI not found, HTTP 429, 5xx, and timeout. A caller could
not tell *"we asked and there is nothing"* from *"we never got an answer"*, so a
Crossref rate-limit storm rendered an entire bibliography clean.

Measured downstream on the Scimeto platform, 2026-08-21: a single real document
run logged **81 Crossref 429s** while its Expression-of-Concern plugin recorded
`outcome: completed, issuesFound: 0, referencesChecked: 56`. The user was shown an
all-clear over references nobody had successfully looked up.

### Added
- `checkReferenceForEOCDetailed(reference)` → `EocReferenceResult`, reporting
  `issues`, `sourcesChecked`, `sourcesUnavailable` and `complete`. Prefer it
  anywhere the result reaches a user: `issues: []` with `complete: false` is not
  an all-clear, and only this signature can say so.
- `EocSourceOutcome`, a discriminated `clean | issue | unavailable` per source,
  with `EocUnavailableReason` = `rate_limited | timeout | server_error | network`.

### Changed
- A **404 is still `clean`** — the source was reached and holds no record. Only
  429 / 5xx / timeout / network failures are `unavailable`. That boundary is the
  whole point: one of them is an answer and the other is silence.
- `checkReferenceForEOC` keeps its exact previous signature and returns
  `result.issues`, so existing callers are unaffected.

### Tests
- 11 new offline tests (`tests/expressionOfConcern/eocCoverage.test.ts`) mocking
  axios, because the pre-existing suite hits the live APIs and cannot express
  "and now Crossref rate-limits you". Verified by restoring the 0.1.1 semantics
  (429 → clean) and watching four of them go red. Suite 112 → 123.


## 0.1.1 — 2026-06-08

Deterministic-core hardening (via the platform's hardening workflow). The pure-logic core
(DOI shape, Beall's matching, dedup similarity, reference validation) previously
had **zero** standalone test coverage; this release fixes three correctness bugs
and adds 37 unit tests. Suite 75 → 112.

### Fixed
- **Predatory false positive (D3, integrity-critical).** `checkBeallsList` /
  `isKnownLegitimate` used raw substring matching (`a.includes(b) || b.includes(a)`),
  so a legitimate publisher was branded predatory on a partial-word overlap —
  e.g. "SciTechnology Publications" matched the Beall's entry "SciTechnol". Now
  uses whole-word, order-preserving token-sequence containment with a
  generic-word guard, preserving distinctive single-word and short-form matches
  while eliminating partial-word hits.
- **Whitespace / Unicode in publisher matching (D4).** Folded into the D3 fix:
  tokenization collapses irregular whitespace and keeps accented / non-Latin
  letters instead of relying on exact substring equality.
- **Asymmetric author similarity (D9).** `compareAuthors` averaged best-matches
  over the first list only, so `compareAuthors(a, b) !== compareAuthors(b, a)`
  whenever the lists differed in length — making dedup similarity depend on pair
  ordering. Now averages both directions (commutative).
- **Non-Latin author detection (D6).** `isValidReference`'s author-pattern
  fallback regex was ASCII + Latin-1 only; Cyrillic / Greek-authored references
  lost their "author" indicator. Now Unicode-aware (`\p{Lu}`/`\p{Ll}`).

### Notes (triaged, intentionally unchanged)
- `crossref.ts` final `return` is reachable for the TypeScript control-flow
  analyzer (nested try/catch + rethrow) — kept, not dead code.
- `selectBestReference` throwing on an empty array is intended defensive
  behavior; its only caller guards `length > 1`. Documented with a contract test.
- `doi/doiShape.ts` is a deliberate verbatim copy of the worker's
  `entityOwnership.ts` helpers — behavior-pinned with tests, not modified.

## 0.1.0

- Initial behavior-preserving extraction from the Scimeto platform.
