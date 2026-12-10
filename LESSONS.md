# referencecheck lessons

## 2026-10-14 - doc-gate regexes must tolerate CRLF (qa v0.2.0)
`scripts/check-docs-coverage.mjs` `quickstartBlocks` matched fenced blocks on `\n` only. On a Windows
checkout (`core.autocrlf=true`, working tree CRLF, index LF) it found zero blocks and
`tests/docsCoverageGate.test.ts` failed with "README quickstart has no offline js block", which reads
as a README defect but is a line-ending defect. Fixed by normalising `\r\n` to `\n` before matching.
Any new script that regex-parses a tracked text file must normalise line endings first.

## 2026-12-09 - a parsing rule fixed round by round flip-flops; write it as a table first (review v0.5.0 rounds 11-16)
How a Crossref relation's doi.org link is read changed three times in three review rounds: through
a URL parser (round 11, which cut a SICI DOI's final `#` and decoded twice), back to the raw
string (round 12), then a dot-segment check (round 13). Each fix answered the last finding and
broke an earlier row. Settled by writing the rule as one table of input shapes, expected outputs
and reasons (`docs/relation-links.md`), pinning every row (`tests/doi/relationLinkRule.test.ts`,
watched failing against both earlier readings), and briefing reviewers that reversing a row needs
a real record or real resolver behaviour. Later rounds then only added new rows. Any parser that
two rounds disagree about gets its table before the next fix.

## 2026-12-09 - an order built from pairwise rules can cycle; each guard fix is reviewed again (review v0.5.0 rounds 3-7)
Retraction notices were ordered by instant when both had one, by calendar period otherwise, and by
precision within a period. Three notices then formed a cycle (a < b by time, b < c by day, c < a
by precision), so the order the publisher deposited them chose the reported notice. Any "pick
the best of a list" must sort by one key compared field by field, ending in a fixed tie-break
that prefers a usable value (round 7: a tie won by the work's own DOI lost the notice link), and
its test must try every permutation of the list. Rounds 3-7 each found regressions of the
previous round's shape guards ("unreadable" versus "answered" versus "another DOI"), every round
smaller; run a narrow review of each fix commit until a round brings no new wrong value.

## 2026-12-09 - a guard that rejects the whole answer erases what it could read (review v0.5.0 round 2)
Round 1 made every list field all-or-nothing: one `[null]` beside a real expression of concern
turned the concern into "could not check", and a fix to the predatory verdict silently stopped
heuristics alone from giving "predatory". A guard is half a fix: read entry by entry
(`readRecords`), report what was readable, mark the lookup incomplete, and fall back to
could-not-check only when nothing was found. A 404 rule must also check the body names the
requested work (OpenAlex "Work doi:<doi> not found"), not only that it is JSON. Every fix in a
verdict function gets a control test for each existing path it did not mean to change.

## 2026-12-09 - a 404's meaning is measured per source, never assumed (review v0.5.0)
v0.5.0 as first built read an OpenCitations 404 as "no record" and every OpenAlex 404 as "not
found". Measured live: OpenCitations answers an unknown DOI with a 200 (`[{"count":"0"}]`) and its
404 means "no such route"; OpenAlex's own miss is a JSON 404, so an HTML 404 is a proxy's. The
same round found list fields read without checking each entry is a record (`[null]` counted as one
reply), and a shortDOI matched against no record at all. Before writing the 404 rule for a source,
request an unknown DOI from it and record the status, content type and body in the code comment;
read every list entry through `readRecordList`; compare DOIs only through `doiIdentityKey`.

## 2026-12-10 - hand-written URL patterns lose one spelling per review round; let the URL parser decide (review v0.6.0 rounds 1-17)
Recognising a doi.org link with hand-written patterns missed one spelling per round (a port, an
encoded dot, a fullwidth letter, a tab inside the scheme, `user@`), and each fix let through the
next. Round 10 handed host and port to the WHATWG URL parser in one shared reader (`parseDoi`) that
every check calls, and a gate test fails on any doi.org pattern outside it. Where a rejected link
ends inside citation text then moved with every round (rounds 11-16, each fixing the last one's
regression) until it was pinned as table rows T1-T6 with an evidence bar
(`docs/relation-links.md`). After that the next round found nothing. A link that gives no DOI is
reported as "could not read a DOI" (`NO_DOI_READ`), never as a clean result. Any text boundary that
two review rounds disagree about gets its table before the next fix, as in v0.5.0.
