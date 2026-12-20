# How a doi.org relation link is read

Crossref relations (`is-preprint-of`, `has-preprint`, `is-replaced-by`, replies, …) give a related
work as `{ "id-type": "doi" | "uri", "id": "…" }`. `relationDoi()` in `src/util/unavailable.ts`
returns the related work's DOI, or nothing. `isWebAddress()` decides whether a `has-preprint` entry
with no DOI may be named in the suggestion as the preprint's address.

**Rule.** A `uri` entry on `doi.org` / `dx.doi.org` (http or https, any case) is read exactly as an
`id-type: doi` entry is: the raw string goes through `cleanDoiInput` once. The link is not passed
through a URL parser, because a parser cuts a SICI DOI's final `#` into the fragment and decodes a
second time. The one exception: if the cleaned DOI has a path segment that is exactly `.` or `..`,
the link leads somewhere else, so it gives no DOI. Reporting nothing is safer than reporting a DOI
the link does not lead to.

Every row is pinned in `tests/doi/relationLinkRule.test.ts`. A change that reverses a row needs
evidence: a real Crossref record or the real resolver's behaviour, not a preference.

| # | Input (`uri` id) | DOI returned | Web address? | Reason |
|---|---|---|---|---|
| 1 | `https://doi.org/10.1037/0003-066X.59.1.29` | `10.1037/0003-066X.59.1.29` | no | Plain resolver link. |
| 2 | `http://doi.org/…` | same DOI | no | The scheme does not change the DOI. |
| 3 | `https://dx.doi.org/…` | same DOI | no | The legacy resolver host is the same resolver. |
| 4 | `HTTPS://DOI.ORG/…` | same DOI | no | Scheme and host are case-insensitive. |
| 5 | `https://doi.org/10.1037%2F0003-066X.59.1.29` | `10.1037/0003-066X.59.1.29` | no | Percent-encoding is decoded once. |
| 6 | `https://doi.org/10.1000/a%20b` | `10.1000/a%20b` | no | An escape that decodes to whitespace stays encoded, as for a plain DOI. |
| 7 | `https://doi.org/10.1000/a%2525b` | `10.1000/a%25b` | no | One decode only; a literal `%25` in the DOI survives. |
| 8 | `https://doi.org/10.1000/50%off` | `10.1000/50%off` | no | An invalid escape is kept as written. |
| 9 | SICI DOI ending `CO;2-#`, written raw | the DOI with its final `#` | no | Wiley SICI DOIs end in `#`; it is part of the DOI, not a fragment. |
| 10 | the same SICI DOI with `%3C %3E %23` | the same DOI with `<>` and `#` | no | Encoded and raw forms read the same. |
| 11 | `https://doi.org/10.1/../help` | none | no | `..` makes the link lead to `/help`, not to a DOI. |
| 12 | `https://doi.org/10.1/%2e%2e/help.html` | none | no | An encoded `..` is still `..` (browsers resolve `%2e%2e`). |
| 13 | `https://doi.org/10.5334/./dsj-2017-040` | none | no | A dot segment marks a malformed link; reporting nothing beats a guess. |
| 14 | `https://doi.org/10.5334/dsj-2017-040?next=/..` | `10.5334/dsj-2017-040` | no | The query is cut before the dot check, so dots in a query do not count. |
| 15 | `https://doi.org/10.1234/a%3F` | `10.1234/a?` | no | An encoded `?` is part of the DOI. |
| 16 | `https://doi.org/10.4125/pd00??th` | `10.4125/pd00` | no | A raw `?` starts a query, as for a plain DOI. |
| 17 | `https://doi.org/10/gt3vmw` | none | yes | A shortDOI is not a DOI, but the link reaches the work. |
| 18 | `https://doi.org/` | none | no | The bare resolver points at nothing. |
| 19 | `https://doi.org/help.html` | none | no | A resolver page is not a work. |
| 20 | `https://example.org/10.1037/x` | none | yes | Only doi.org links are read for a DOI; another site is named as given. |
| 21 | `https://www.doi.org/10.1037/0003-066X.59.1.29` | `10.1037/0003-066X.59.1.29` | no | `www.doi.org` is the same resolver. |
| 22 | `https://www.doi.org/` | none | no | The bare resolver, under any of its host names. |
| 23 | `https://doi.org./help` | none | no | A trailing root dot on the host is still the resolver. |
| 24 | `https://doi.org/10.5334/dsj-2017-040/../` | none | no | The dot check reads the link's own path too, since cleaning trims a trailing `/../`. |
| 25 | `https://www.doi.org/10.1/%2e%2e/help` | none | no | Rows 12 and 21 together. |
| 26 | `https://doi.org/10.1037/0003-066X.59.1.29#section/../notes` | `10.1037/0003-066X.59.1.29` | no | Dots after a `#` or `?` are not in the path; the resolver redirects to the work. |
| 27 | `https://doi.org./10.48550/arXiv.1706.03762` | `10.48550/arXiv.1706.03762` | no | A root-dot host is the resolver, so the DOI is read from it. |
| 28 | `https://doi.org/10.1000/..%5Chelp` | `10.1000/..\help` | no | An encoded `%5C` is not a separator: a browser keeps it, and doi.org reads it as part of the handle (measured 2026-12-10, 0.6.0 review round 3; before, it was read as `/`). |
| 29 | `https://doi.org./10.48550/arXiv.hep-th\9901001` | none | no | A backslash makes the link lead to a different path than the DOI as written; a plain DOI listed after it is used instead. |
| 30 | `https://doi.org/10.48550/arXiv.hep-th%5C9901001` | `10.48550/arXiv.hep-th\9901001` | no | Encoded, the backslash stays in the DOI and the link leads to it (see row 28). |

**When `has-preprint` gives several web addresses**, the first one with a page path is named
before a site's home page (`https://arxiv.org/abs/1706.03762` before `https://arxiv.org/`).

# How a written DOI field is classified (pinned 0.6.0)

Every check reads a reference's `doi`, `url` and `suggested_doi` through one reader
(`cleanDoiInput` / `parseDoi` in `src/util/normalize.ts`). Each written value ends in exactly one
of three classes, and each class has one result:

| Class | When | Result in every check |
|---|---|---|
| **A DOI** | the value reads as a DOI (`10.` or `10/` after the resolver or `doi:` label is removed) and, if it is a doi.org link, the link leads to that DOI | the DOI is looked up |
| **No DOI written** | nothing in `doi` / `suggested_doi`; a `url` that is not a doi.org link (a bare `10/abc` there included), **or a doi.org web page in `url`** (`/help`, `/./`, the DOI Handbook, the bare resolver): a path not written as a DOI | nothing to check: `complete: true`, no request |
| **A DOI written that gives none** | a doi.org link in `doi` / `suggested_doi` that leads elsewhere (a `.`/`..` segment, `%2e`, a raw `\`) or to a resolver page; a link in `url` to a DOI that leads elsewhere | not checked: `complete: false` with `NO_DOI_READ` (`referenceDoiRejected`); never "checked, clean"; no request; an attached Crossref record is not used |

The resolver is `doi.org`, `dx.doi.org` or `www.doi.org`, http or https, any case, with or
without a root dot, with or without its final `/`, its host percent-encoded or not (`%64oi.org`),
and with no port, an empty port (`doi.org:/`) or the scheme's own default port (`https` `:443`,
`http` `:80`, zero-padded too). A doi.org link on any other port, a port that does not match the
scheme (`http://doi.org:443/`, `https://doi.org:80/`) included, reaches no resolver: it is a link
that gives no DOI (measured 2026-12-10 with curl and the WHATWG URL parser; Node's). Every reader takes this from one place: the WHATWG URL parser reads the host and port, after any
`doi:` label is removed, so a label never changes the reading (0.6.0 review round 10). An encoded
backslash (`%5C`) is part of the handle (measured 2026-12-10), not a separator. In a link an
empty final `#` is the link's own, except after a SICI check slot (`...CO;2-#`).

## Where a rejected doi.org link ends in citation text (pinned 0.6.0, round 14)

The preprint check reads servers from the citation text, so a doi.org link that gives no DOI is cut
out of the text first; its path or query is not evidence. Rounds 12 to 14 moved this boundary three
times, so it is pinned here. To change a row, show what the WHATWG URL parser reads for the exact
text, or a real citation (a DOI or a published reference list) where the row gives the wrong server.

| # | Citation text | Cut | Kept | Reason |
|---|---|---|---|---|
| T1 | `Available:https://doi.org:8443/10.1/x?from=arxiv.org` | the link | `Available:` | A link starts at its scheme whatever comes before it (round 12). |
| T2 | `https://doi.org:8443/10.1/x?from=x,https://arxiv.org/abs/1` | all of it | nothing | The URL parser reads a comma, semicolon or bracket as part of the link; the query is the rejected link's own (round 14). |
| T3 | `(Available:https://doi.org/help)https://arxiv.org/abs/1` | the link up to `)` | `(Available:`, `)https://arxiv.org/abs/1` | The bracket that closes one opened before the link ends it (round 13). |
| T4 | `(https://doi.org:8443/10.1002/(SICI)x?from=arxiv.org)` | the link | `(`, `)` | Brackets inside the link nest, so a SICI DOI's own `(SICI)` does not end it. |
| T5 | `https://doi.org/help https://arxiv.org/abs/1` | the first link | the arXiv link | Whitespace, `<`, `>` and `"` always end a link. |
| T6 | `(https://doi.org/help?x=[)https://doi.org/help?x=]https://arxiv.org/abs/1` | both links | `(`, `)` | Only brackets in the text kept count: the `[` went with the first link, so `]` ends nothing (round 16). |
| T7 | `https://d<TAB>oi.org/10.1037/x,arxiv.org/../y` | the link | nothing | A tab or line break in the scheme or host is dropped, as the URL parser and the field reader drop it, so the link is judged whole; joined only when the result is a doi.org link (`https://doi.org<TAB>arxiv.org/abs/1` keeps the arXiv link; d-f299d6). |

Every reader of citation text applies this table, `detectKnownPreprintFromText` included (round 15).

Pinned in `tests/parity/consult060r6.test.ts` (seven rejected spellings across every public
DOI-taking check) `tests/parity/consult060r7.test.ts` (doi.org web pages in `url`) and
`tests/parity/consult060r8.test.ts` (every resolver spelling read the same from `doi` and `url`), and
`tests/parity/consult060r9.test.ts` (ports that reach no resolver; no `doi.org` pattern outside
the shared reader, except the two that read something other than a written DOI), and
`tests/parity/consult060r10.test.ts` (every resolver spelling crossed with every `doi:` label form),
`tests/parity/consult060r11.test.ts` (links the URL parser refuses; a tab in the host) and
`tests/parity/consult060r12.test.ts` (a rejected link glued to text; a tab in the scheme; every host
spelling on a refused port) and `tests/parity/consult060r13.test.ts` (only the rejected link is
cut from citation text), and `tests/parity/splitResolverLink.test.ts` (T7).

**Evidence bar for moving a value between classes:** a real record (a Crossref, DataCite or
OpenCitations response, or doi.org's handle API) or a measured resolver behaviour showing that the
value names a different work than its class says. A preference, a hypothetical source output, or
an argument from symmetry with another field is not enough.
