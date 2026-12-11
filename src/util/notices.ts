/**
 * Correction, erratum and retraction NOTICES, told apart from the work they are about (0.8.0,
 * consult round 1).
 *
 * A notice carries the same authors and nearly the same title as the work it corrects, and
 * often a year within one of it, so the author, year and title checks cannot separate the two:
 * "Correction: Actual Causes of Death in the United States, 2000" (JAMA 2005) passed for a
 * reference to the 2004 article, and the 2019 ApJ article passed for a reference to its 2025
 * erratum, whose title quotes the article's. Whichever came first in the search was returned.
 * A notice is now a match only for a reference that is itself a notice, and the reverse.
 *
 * Internal: not exported from the package.
 */

/** Optional word before a notice name: "Publisher Correction", "Author Correction", "Editorial Expression of Concern". */
const LEAD = String.raw`(?:(?:Publisher(?:['’]s)?|Authors?['’]?|Editorial|Editors?['’]?)\s+)?`;
/** What may follow a notice name in a notice title: a colon, "to", a bracket or quote, a dash,
 * or the end. Not "of" / "for": "Withdrawal of antiepileptic drugs", "Retraction of fibrin
 * clots" and "Correction for attenuation" are works (consult round 2). */
const FOLLOW = String.raw`(?:\s*:|\s+to\b|\s*[\[(“"‘'—–]|\s+-\s|\s*\.?\s*$)`;
/** A title that opens as a notice. "Notice of Retraction:" is not one: IEEE puts it before the
 * retracted ARTICLE's own title, and SciELO puts "RETRATAÇÃO:" before both the article and its
 * notice, so neither marks a notice (consult round 2). */
const NOTICE_START = new RegExp(
  String.raw`^${LEAD}(?:Erratum|Errata|Corrigendum|Corrigenda|Correction|Addendum|Expression\s+of\s+Concern` +
    String.raw`|(?:Retraction|Withdrawal)(?:\s+(?:Note|Notice|Statement))?)${FOLLOW}`,
  'iu',
);
/** A title that closes as a notice: "Actual Causes of Death in the United States, 2000—Correction". */
const NOTICE_END = /[—–]\s*(?:Correction|Erratum|Corrigendum|Retraction|Withdrawal)\s*\.?\s*$/iu;
/** The same close inside a reference, before the punctuation that ends the title. */
const NOTICE_END_IN_TEXT = /[—–]\s*(?:Correction|Erratum|Corrigendum|Retraction)(?=\s*[.,;”"’]|\s*$)/iu;

/**
 * A note linking a reference to a notice about it, as PubMed and NLM style write it after the
 * reference: "... 2004;291(10):1238-45. Erratum in: JAMA. 2005;293(3):293-4.", and AMA style as
 * "Published correction appears in JAMA. 2005;293(3):293." The note is not part of the
 * reference: its year and its "Erratum" are the notice's.
 */
const LINKED_NOTE = /(?:[.;]\s*(?:Erratum|Errata|Corrigendum|Retraction|Retracted|Partial\s+retraction|Comment|Comments|Update|Updated|Corrected\s+and\s+republished|Republished|Expression\s+of\s+concern|Summary\s+for\s+patients)\s+(?:in|for|on|of|from|to)\s*:|[.;]\s*Published\s+(?:correction|erratum|retraction)s?\s+appears?\s+in\b|[[(]\s*(?:Erratum|Correction|Retraction|Retracted)\s+(?:appears?\s+in|in)\b)/iu;

/** The reference without a trailing linked-notice note ("Erratum in: ..."). */
export function withoutLinkedNotes(text: string): string {
  if (typeof text !== 'string') return '';
  const m = LINKED_NOTE.exec(text);
  return m ? text.slice(0, m.index + 1) : text;
}

/** A title (of a record) that names a correction, erratum, retraction or expression-of-concern notice. */
export function isNoticeTitle(title: string): boolean {
  if (typeof title !== 'string') return false;
  const t = title.replace(/<[^>]+>/g, '').trim();
  return NOTICE_START.test(t) || NOTICE_END.test(t);
}

/** A Crossref record that is a notice, by its title. The relation `update-to` is not used: a
 * corrected-and-republished article carries one and is a citable work. */
export function recordIsNotice(item: unknown): boolean {
  const titles = (item as any)?.title;
  return Array.isArray(titles) && titles.some((t: unknown) => typeof t === 'string' && isNoticeTitle(t));
}

/** A reference that cites a notice: a sentence or quoted title in it opens as one, or its title closes as one. */
export function referenceIsNotice(text: string): boolean {
  const t = withoutLinkedNotes(text);
  for (const m of t.matchAll(/(?:^|[.?!)\]]\s+|[“"‘]\s*)(?=\S)/gu)) {
    const at = (m.index ?? 0) + m[0].length;
    if (NOTICE_START.test(t.slice(at, at + 80).split(/[.?!](?:\s|$)/u)[0])) return true;
  }
  return NOTICE_END_IN_TEXT.test(t);
}

/** The notice word of a notice title ("Correction", "Erratum", "Retraction", "Concern", ...). */
const NOTICE_WORD = /(?<![\p{L}])(erratum|errata|corrigend\p{L}*|correction|addendum|concern|retraction|withdrawal)/iu;

/**
 * A notice record against a reference that is not one, or the reverse. When the record is the
 * notice, the reference must write its notice word (any shape: '"Editorial retraction,"',
 * "editorial retraction" unpunctuated, "Editorial retractions"); a note linking the reference to
 * a notice ("Erratum in: ...") does not count. When the record is a work, the reference must not
 * open a title as a notice.
 */
export function noticeMismatch(referenceText: string, item: unknown): boolean {
  const titles: string[] = Array.isArray((item as any)?.title) ? (item as any).title.filter((t: unknown) => typeof t === 'string') : [];
  const notice = titles.find((t) => isNoticeTitle(t));
  if (notice === undefined) return referenceIsNotice(referenceText);
  const word = NOTICE_WORD.exec(notice.replace(/<[^>]+>/g, ''))?.[1];
  if (!word) return !referenceIsNotice(referenceText);
  const stem = word.toLowerCase().replace(/^corrigend.*/, 'corrigend');
  return !new RegExp(String.raw`(?<![\p{L}])${stem}`, 'iu').test(withoutLinkedNotes(referenceText));
}
