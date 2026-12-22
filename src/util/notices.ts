import { YEAR_SRC } from './years.js';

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
 * or the end; the full-width colon, brackets and full stop of Chinese titles ("勘误：", 0.9.0 consult
 * round 4) and the Russian "к статье" ("to the article": "Поправка к статье",
 * 10.31857/S2686954323330019). Not "of" / "for": "Withdrawal of antiepileptic drugs", "Retraction of
 * fibrin clots" and "Correction for attenuation" are works (consult round 2). */
const FOLLOW = String.raw`(?:\s*[:：]|\s+(?:to|zu)\b|\s+к\s+стать[еи](?![\p{L}])|\s*[\[(“"‘'—–（【「『«]|\s+-\s|\s*[.。]?\s*$)`;
/**
 * Notice names that are not English, and APS's "Publisher's Note", each read from real Crossref
 * notice titles (0.9.0, consult round 1): `raw` matches the title as written, `folded` its
 * `foldForMatch` form (accents removed, punctuation a space; an accented letter may also be
 * missing, as a consumer stripping non-ASCII-word characters leaves "retractacin"). `free` names are a notice whatever
 * follows them ("Corrección en el artículo de Bonanad et al. «...»", 10.1016/j.recesp.2020.09.041);
 * the others need a colon, "to", a bracket or the end, as the English names do. Not names:
 * "Corrección de errores en ..." and "Correção do artigo ..." (works and posted reviews).
 */
export const OTHER_NOTICE_NAMES: ReadonlyArray<{ raw: string; folded: string; free?: boolean }> = [
  { raw: String.raw`Publisher(?:['’]s)?\s+Note`, folded: 'publisher s note|publishers note' }, // 10.1103/PhysRevE.88.039904
  { raw: String.raw`Correcci[oó]n\s+(?:en|al|del)\s+(?:el\s+)?art[ií]culo`, folded: 'correcci?o?n (?:en|al|del) (?:el )?art?i?culo(?: de)?', free: true }, // 10.1016/j.rccl.2021.07.004
  { raw: String.raw`Fe\s+de\s+erratas?`, folded: 'fe de erratas?' }, // 10.21829/myb.2016.222174
  { raw: 'Berichtigung', folded: 'berichtigung' }, // 10.1002/ange.202419250
  { raw: 'Korrigendum', folded: 'korrigendum' }, // 10.4414/cvm.2022.02243
  { raw: 'Rectificatif', folded: 'rectificatif' }, // 10.7202/1104439ar
  { raw: String.raw`Errata\s+corrige`, folded: 'errata corrige' }, // 10.5194/acp-2016-627-ac2
  { raw: String.raw`Retractaci[oó]n`, folded: 'retractaci?o?n' }, // 10.24875/gcb.m25000013
  { raw: String.raw`R[eé]tractation`, folded: 'r?e?tractation' }, // 10.1007/s13546-011-0231-5
  { raw: 'Rettelse', folded: 'rettelse' }, // 10.56373/2007-4-18, 10.4045/tidsskr.22.0500
  { raw: 'R[aä]ttelse', folded: 'r?a?ttelse' }, // 10.7146/ln.v0i14.18526
  { raw: String.raw`Helyesb[ií]t[eé]s`, folded: 'helyesbi?te?s' }, // 10.1556/2063.2025.11111
  { raw: 'Sprostowanie', folded: 'sprostowanie' }, // 10.18318/pl.2013.4.15
  { raw: 'Rettifica', folded: 'rettifica' }, // 10.1002/asna.18981470803
  { raw: 'Correctie', folded: 'correctie' }, // 10.1111/j.1467-9574.1968.tb01374.x
  { raw: 'Исправление', folded: 'исправление' }, // 10.24075/vrgmu.2025.013
  { raw: 'Поправка', folded: 'поправка' }, // 10.31857/s0002337x22330016
  { raw: '勘误(?:公告)?', folded: '勘误(?:公告)?' }, // 10.1360/n092018-00206, 10.53388/ccmr20190407
  { raw: String.raw`Retrata[cç][aã]o\s+p[uú]blica`, folded: 'retrata?c?a?o p?u?blica', free: true }, // 10.1590/S0104-12902012000200023
  { raw: String.raw`Retrata[cç][aã]o`, folded: 'retrata?c?a?o' }, // 10.31417/retratacao
];
const OTHER_NAMES = OTHER_NOTICE_NAMES.filter((n) => !n.free).map((n) => n.raw).join('|');
const OTHER_FREE = OTHER_NOTICE_NAMES.filter((n) => n.free).map((n) => n.raw).join('|');

/** A title that opens as a notice. "Notice of Retraction:" is not one: IEEE puts it before the
 * retracted ARTICLE's own title, and SciELO puts "RETRATAÇÃO:" before both the article and its
 * notice, so neither marks a notice (consult round 2). The plural counts only as "Corrections to"
 * before a quote, colon or bracket: IEEE's "Corrections to “A Comprehensive Survey ...”", an
 * export's "Corrections to :A Metaheuristic ...", Springer's "Corrections to: Enhanced lincomycin
 * ..." (consult round 8). Wegner's "Corrections to Scaling Laws" (10.1103/PhysRevB.5.4529), the
 * journal "Corrections: Policy, Practice and Research" and the textbook "Corrections: From
 * Research, to Policy, to Practice" are works (consult rounds 7 and 9). */
// French "Erratum à l'article ...", "Erratum au volume 1-2019 ...": 16 of 16 such Crossref titles are
// notices (0.12.0; 10.1016/j.amp.2015.10.015).
const NOTICE_START = new RegExp(
  String.raw`^${LEAD}(?:(?:Erratum|Errata|Corrigendum|Corrigenda)\s+(?:for\b|(?:à|aux?)(?![\p{L}]))` +
    String.raw`|Corrections\s+to\s*[:“"‘'\[(]|Corrections\s+to\s+\p{Lu}[\p{L}'’-]+\s+et\s+al\b|(?:Erratum|Errata|Corrigendum|Corrigenda|Correction|Addend(?:um|a)|Expression\s+of\s+Concern` +
    String.raw`|(?:Retraction|Withdrawal)(?:\s+(?:Note|Notice|Statement))?|${OTHER_NAMES})${FOLLOW}|(?:${OTHER_FREE})(?![\p{L}]))`,
  'iu',
);
/** A title that closes as a notice: "Actual Causes of Death in the United States, 2000—Correction". */
const NOTICE_END = /[—–]\s*(?:Correction|Erratum|Corrigendum|Retraction|Withdrawal)\s*\.?\s*$/iu;
/** The same close inside a reference, before the punctuation that ends the title. */
const NOTICE_END_IN_TEXT = /[—–]\s*(?:Correction|Erratum|Corrigendum|Retraction)(?=\s*[.,;”"’]|\s*$)/iu;

/**
 * A note linking a reference to a notice about it, as PubMed and NLM style write it after the
 * reference: "... 2004;291(10):1238-45. Erratum in: JAMA. 2005;293(3):293-4.", and AMA style as
 * "Published correction appears in JAMA. 2005;293(3):293." (closing physics errata: see
 * PHYSICS_ERRATUM). The note is not part of the reference: its year and its "Erratum" are the notice's.
 */
const LINKED_NOTE = /(?:[.;]\s*(?:Erratum|Errata|Corrigendum|Retraction|Retracted|Partial\s+retraction|Comment|Comments|Update|Updated|Corrected\s+and\s+republished|Republished|Expression\s+of\s+concern|Summary\s+for\s+patients)\s+(?:in|for|on|of|from|to)\s*:|[.;]\s*Published\s+(?:correction|erratum|retraction)s?\s+appears?\s+in\b)/iu;
/** A closing physics erratum: ". Erratum: Phys. Rev. Lett. 113, 119901 (2014)", ". Erratum: Phys. Rev.
 * Lett. 113 (2014) 119901." or PNAS's ". Erratum- ibid. 71:129901(2005)." (consult rounds 6-7). What
 * follows the word must be a citation only: capitalised abbreviations, "ibid.", numbers and a year,
 * no lowercase word, so an erratum's own reference ("Erratum: Eddington's theory ...") is kept; and
 * what comes before it must already cite something (a number), so an erratum titled just "Erratum"
 * ("WYSESSION, M. Erratum. Nature 381, 562 (1996).", 10.1038/381562b0) is kept too (consult round 8). */
const PHYSICS_ERRATUM = /(?:[.,;]|(?<=\p{N}|(?<!\(\p{L})\))\s)\s*(?:Erratum|Errata|Corrigendum|Addend(?:um|a))\s*[:-]?\s*/gu;
function physicsErratumAt(t: string): number {
  for (const m of t.matchAll(PHYSICS_ERRATUM)) {
    // "105 (2010) 011101 Erratum: [Phys. Rev. Lett. 113 (2014) no.11, 119901]" (EPJ C 2018, consult
    // round 9): the note may follow the page with no period, in brackets, with an issue "no.". A
    // sub-entry label "(b) Erratum (1997) ..." is not that page (consult round 10).
    // An arXiv id, its archive ("[gr-qc]") and a link after the note are the article's (0.12.0).
    if (t.length - m.index > 2000) continue; // too long whatever its spacing; not copied
    const after = t.slice(m.index + m[0].length).replace(/\s+/gu, ' ');
    if (after.length > 600) continue; // more than a citation (and each note read once, not the whole rest)
    const rest = after.replace(/\bhttps?:\/\/\S+|\barXiv\s*:\s*[^\s\]]+|\[[a-z-]+(?:\.[A-Za-z-]+)?\]/giu, '').replace(/\bibid\b\.?|\bno\.\s*|[[\]]/gu, '').replace(/\s+/gu, ' ').trim();
    // A year alone before the word cites nothing: "Wysession M (1996). Erratum. Nature 381, 562
    // (1996)." is the erratum's own reference, year first (d-b7ae3e, consult v0.8.0 round 9).
    if (/\d/u.test(t.slice(0, m.index).replace(/(?<!\d)(?:1[89]|20)\d{2}[a-z]?(?!\d)/gu, '')) && rest.length <= 80 && /\b(?:1[89]|20)\d{2}\b/u.test(rest) && /\d/u.test(rest.replace(/\b(?:1[89]|20)\d{2}\b/u, '')) && !/(?<![\p{L}])\p{Ll}/u.test(rest.replace(/\(E\)/gu, ''))) return m.index;
  }
  return -1;
}
/** The same note in brackets, anywhere in the reference: AMA's "[published correction appears in
 * JAMA. 1996;275:446]" between the title and the journal (Wiley AMA Style Manual; consult round 3),
 * "[Erratum in: ...]", "[errata in West J Med ...]" or the physics "[Erratum: Phys. Rev. Lett. 113,
 * 119901 (2014)]" (consult round 5). "appears in", "in:", "in <Journal>" or a colon is required:
 * PubMed's English title of a Spanish erratum is "[Correction in article by Bonanad et al. ...]"
 * (10.1016/j.recesp.2020.09.041), a title, not a note (consult round 4). */
const BRACKETED_NOTE = /\s*\[\s*(?:published\s+)?(?:errat(?:um|a)|correction|retraction)s?(?:\s+appears?\s+in\b|\s+in\s*:|\s*:)[^\]]*\]/giu;
/** "[errata in West J Med ...]": "in" then a capitalised journal name, read case-sensitively. */
const BRACKETED_NOTE_JOURNAL = /\s*\[\s*(?:[Pp]ublished\s+)?(?:[Ee]rrat(?:um|a)|[Cc]orrection|[Rr]etraction)s?\s+in\s+\p{Lu}[^\]]*\]/gu;

/**
 * The physics note in round or square brackets: "Phys. Rev. D 10, 275–289 (1974) (Erratum: Phys. Rev. D 11,
 * 703–703 (1975))", "(Addendum: Phys. Rev. D 104, 055020 (2021))", JHEP's "[Erratum ibid. 11 (1975) 703]". What stands before it must cite
 * something, a year alone does not, and what is in it must hold a number. Read as part of the reference
 * it made the reference one to the erratum: 10.1103/physrevd.11.703.2 was returned for
 * 10.1103/physrevd.10.275 (0.12.0).
 */
const NOTE_WORD = String.raw`\s*(?:[Ee]rrat(?:um|a)|[Cc]orrigend(?:um|a)|[Aa]ddend(?:um|a)|[Cc]orrection)\s*`;
// In square brackets "in" alone opens a translated title ("[Correction in article by ...]").
const CITED_NOTE = new RegExp(String.raw`(?<=[\p{N})\]])[.,;]?\s*(?:\(${NOTE_WORD}(?::|-|–|in\b:?|ibid\b|(?=\p{Lu}))(?:[^()]|\([^()]{0,40}\)){1,300}\)|\[${NOTE_WORD}(?::|-|–|ibid\b|(?=\p{Lu}))[^\[\]]{1,300}\])`, 'gu');
const withoutCitedNote = (t: string): string => t.replace(CITED_NOTE, (note: string, at: number) =>
  /\d/u.test(note) && /\d/u.test(t.slice(0, at).replace(/(?<!\d)(?:1[89]|20)\d{2}[a-z]?(?!\d)/gu, '')) ? '' : note);

/**
 * A note saying the reference IS a notice about another work: NLM's "Retraction of: <the
 * article>" after a notice's own reference, or "(Retraction of 351, 637, 1998)". A colon, or a
 * bracket followed by a volume number or a Vancouver author ("[retraction of Garey CE, ...]", the
 * 1997 ICMJE example; consult round 5), is required: "Correction for attenuation" opens an
 * ordinary title, and PubMed brackets translated titles ("[Retraction of processes of remaining
 * cells of the leech nervous system ...]", PMID 3390581; consult round 4).
 */
const NOTE_OF_WORDS = String.raw`(?:Retraction|Erratum|Errata|Corrigendum|Correction|Withdrawal|Expression\s+of\s+concern)`;
const NOTE_OF_MARK = new RegExp(String.raw`(?:[.;]\s*${NOTE_OF_WORDS}\s+(?:of|for)\s*:|[([]\s*${NOTE_OF_WORDS}\s+(?:of|for)\s*[:\d])`, 'iu');
/** The bracketed form followed by a Vancouver author, "Garey CE": case-sensitive, so the capital and
 * initials are real ("[Retraction of processes of ..." is a title). */
const NOTE_OF_AUTHOR = new RegExp(String.raw`[([]\s*(?:[Rr]etraction|[Ee]rratum|[Ee]rrata|[Cc]orrigendum|[Cc]orrection|[Ww]ithdrawal|[Ee]xpression\s+of\s+concern)\s+(?:of|for)\s+\p{Lu}[\p{L}'’-]+\s+\p{Lu}{1,3}\b`, 'u');
const NOTE_OF = { test: (s: string): boolean => NOTE_OF_MARK.test(s) || NOTE_OF_AUTHOR.test(s) };

/**
 * A notice sentence appended after a complete citation: "... Arch. Rational Mech. Anal. 57 (1975)
 * 291-323. Addenda to our paper ..., ibid. 59 (1975) 389-390." (a dissertation's entry for
 * 10.1007/BF00261375; 0.9.0 consult round 6). The citation before it must carry a year and a
 * volume-and-page locator ("57 (1975) 291-323", "2020;5:1-2"), so a notice's own citation, whose
 * notice title follows only the authors or the year ("Smith, J. (2020). Correction to ..."), is
 * kept. Built on first use: years.ts imports this module.
 */
let appendedLocator: RegExp | undefined;
function appendedNoticeAt(t: string): number {
  appendedLocator ??= new RegExp(String.raw`(?:^|[^\d])(?:${YEAR_SRC})(?!\d)[\s\S]*\d\s*[-–:,]\s*\d|\d\s*[-–:,]\s*\d[\s\S]*(?:${YEAR_SRC})(?!\d)`, 'u');
  for (const m of t.matchAll(/[.;]\s+(?=\S)/gu)) {
    const at = (m.index ?? 0) + m[0].length;
    if (NOTICE_START.test(t.slice(at, at + 80).split(/[.?!](?:\s|$)/u)[0]) && appendedLocator.test(t.slice(0, m.index))) return m.index ?? -1;
  }
  return -1;
}

/** The reference without its linked-notice notes ("Erratum in: ...", "[published correction appears in ...]"). */
export function withoutLinkedNotes(text: string): string {
  if (typeof text !== 'string') return '';
  // A long run of spaces made the patterns below quadratic (40,000 spaces took 10 s).
  const t = withoutCitedNote(text.replace(/\s{20,}/gu, ' ').replace(BRACKETED_NOTE, '').replace(BRACKETED_NOTE_JOURNAL, ''));
  const m = LINKED_NOTE.exec(t);
  const cut = m ? t.slice(0, m.index + 1) : t;
  const at = physicsErratumAt(cut);
  const kept = at >= 0 ? cut.slice(0, at + 1).trimEnd() : cut;
  const appended = appendedNoticeAt(kept);
  return appended >= 0 ? kept.slice(0, appended + 1).trimEnd() : kept;
}

/** A title (of a record) that names a correction, erratum, retraction or expression-of-concern notice. */
export function isNoticeTitle(title: string): boolean {
  if (typeof title !== 'string') return false;
  const t = title.replace(/<[^>]+>/g, '').trim();
  return NOTICE_START.test(t) || NOTICE_END.test(t);
}

/** A notice of a correction, erratum, addendum or concern that was itself withdrawn or retracted. */
const WITHDRAWN_MARK = /^[\s“”"«‘’'[(]*(?:retracted|withdrawn|removed|(?:temporary\s+)?removal)(?:\s+article)?\s*[\])]?\s*[:：\-–—.]\s*/iu;

/**
 * A record title that says a CORRECTION was withdrawn: "WITHDRAWN: Corrigendum to ...", "RETRACTED:
 * Erratum to ..." (0.12.0, d-d92542). What follows the marker must open as a notice, so a withdrawn
 * article ("WITHDRAWN: Correction of Trapdoor Deformity on the Nose ...", 10.1016/j.adengl.2021.11.008)
 * is none, and must not itself be a retraction or withdrawal notice.
 */
export function isWithdrawnCorrectionTitle(title: string): boolean {
  if (typeof title !== 'string') return false;
  const t = title.replace(/<[^>]+>/g, '').trim();
  const rest = t.replace(WITHDRAWN_MARK, '').trim();
  return rest !== t && NOTICE_START.test(rest) && !/^\P{L}*(?:notice\s+of\s+)?(?:retra|r[eé]trac|withdraw|remov)/iu.test(rest);
}

/** Crossref `update-to` types that make the record a notice, with the word a reference to it writes. */
const NOTICE_UPDATES: Readonly<Record<string, string>> = {
  retraction: 'retraction', partial_retraction: 'retraction', withdrawal: 'withdrawal', removal: 'removal', expression_of_concern: 'concern',
};

/** The notice word of a record's `update-to` naming ANOTHER work as retracted, withdrawn, removed
 * or of concern. Some notices have no notice title: "Withdrawal of <article title>" (ACS),
 * "Retraction of articles" (IUCr), or the article's own title (Springer, Wolters Kluwer). IEEE's
 * "Notice of Retraction: <title>" record points to itself and is the paper (consult round 3).
 * Corrections are read from the title: a corrected-and-republished article carries a correction
 * `update-to` and is a citable work, so the update counts only with a plural "Corrections" title. */
function updateNoticeWord(item: unknown): string | undefined {
  const own = String((item as any)?.DOI ?? '').toLowerCase();
  const updates = (item as any)?.['update-to'];
  if (!Array.isArray(updates)) return undefined;
  for (const u of updates) {
    const word = NOTICE_UPDATES[String(u?.type ?? '').toLowerCase()];
    const target = String(u?.DOI ?? '').toLowerCase();
    if (word && target && target !== own) return word;
  }
  // A plural "Corrections" title is a notice only with a correction `update-to` naming another
  // work: Nature's and Hepatology's "Corrections" (10.1038/525439a, 10.1002/hep.31021), Wiley's
  // "Corrections: Adaptive terminal ..." (10.1002/rnc.4799), CHEST's "Corrections to Table Title
  // and Text: ..." (10.1378/chest.141.6.1645). Without one the title is a work's: Wegner's
  // "Corrections to Scaling Laws", the textbook "Corrections: From Research, to Policy, to
  // Practice" (consult round 10).
  const title = (Array.isArray((item as any)?.title) ? (item as any).title[0] : '') ?? '';
  if (typeof title === 'string' && /^\s*Corrections(?![\p{L}])/u.test(title.replace(/<[^>]+>/g, ''))) {
    for (const u of updates) {
      const target = String(u?.DOI ?? '').toLowerCase();
      if (CORRECTION_UPDATES.has(String(u?.type ?? '').toLowerCase()) && target && target !== own) return 'correction';
    }
  }
  return undefined;
}
const CORRECTION_UPDATES: ReadonlySet<string> = new Set(['correction', 'erratum', 'corrigendum', 'addendum', 'clarification']);

/** A Crossref record that is a notice: by its title, or by an `update-to` naming another work as
 * retracted, withdrawn, removed or of concern. */
export function recordIsNotice(item: unknown): boolean {
  const titles = (item as any)?.title;
  return (Array.isArray(titles) && titles.some((t: unknown) => typeof t === 'string' && isNoticeTitle(t))) || updateNoticeWord(item) !== undefined;
}

/** A reference that cites a notice: a sentence or quoted title in it opens as one, or its title closes as one. */
export function referenceIsNotice(text: string): boolean {
  if (typeof text === 'string' && NOTE_OF.test(text)) return true;
  // A leading one-letter label is not part of the citation: "(a) Erratum: ..." reads as "Erratum: ..."
  // (consult round 12).
  const t = withoutLinkedNotes(text).replace(/^\s*\(\p{L}\)\s+/u, '');
  // A one-letter sub-entry label opens a second citation, not this reference's title: "(a) Perdew
  // JP ... 77: 3865; (b) Erratum (1997) ..." cites the article in (a) (consult round 11).
  for (const m of t.matchAll(/(?:^|[.?!\]]\s+|(?<!\(\p{L})\)\s+|[“"‘]\s*)(?=\S)/gu)) {
    const at = (m.index ?? 0) + m[0].length;
    // A lower-case word running on after a bracket that holds no year is the middle of a title:
    // "Two loop O(αs GF mt2) correction to the H → bb decay rate" (0.12.0).
    if (m[0].startsWith(')') && /^\p{Ll}/u.test(t.slice(at)) && !/(?:1[89]|20)\d{2}[a-z]?$/u.test(t.slice(0, m.index))) continue;
    if (NOTICE_START.test(t.slice(at, at + 80).split(/[.?!](?:\s|$)/u)[0])) return true;
  }
  return NOTICE_END_IN_TEXT.test(t);
}

/** The notice word of a notice title ("Correction", "Erratum", "Retraction", "Concern", ...). */
/** Every notice word, English and other languages, as regex alternatives. */
const NOTICE_WORDS = String.raw`erratum|errata|corrigend\p{L}*|correction|addend(?:um|a)|concern|retraction|withdrawal|correcci[oó]n|erratas|berichtigung|korrigendum|rectificatif|retractaci[oó]n|r[eé]tractation|retrata[cç][aã]o|rettelse|r[aä]ttelse|helyesb[ií]t[eé]s|sprostowanie|rettifica|correctie|исправление|поправка|勘误`;
const NOTICE_WORD = new RegExp(String.raw`(?<![\p{L}])(${NOTICE_WORDS})`, 'iu');

/** A notice word opening a title that is not a notice title by its shape ("Withdrawal of ..."). */
const LEADING_NOTICE_WORD = /^\s*(?:Notice\s+of\s+)?(erratum|errata|corrigend\p{L}*|correction|addend(?:um|a)|retraction|withdrawal)/iu;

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
  const byUpdate = notice === undefined ? updateNoticeWord(item) : undefined;
  if (notice === undefined && byUpdate === undefined) return referenceIsNotice(referenceText);
  // The title's own notice word when it has one ("Withdrawal of ..."), else the update's.
  const word = (notice !== undefined ? NOTICE_WORD.exec(notice.replace(/<[^>]+>/g, ''))?.[1] : LEADING_NOTICE_WORD.exec(titles[0] ?? '')?.[1]) ?? byUpdate;
  if (!word) return !referenceIsNotice(referenceText);
  // The reference must write the notice word more often than the record's title does apart from
  // its notice marker: a notice repeating an article title that holds the word ("Gingival
  // retraction ...") is not matched by a reference to the article. Whole words only: "(retracted)"
  // after an article's title (Turabian) and "retractor" are not the notice (consult round 4).
  // Bounded on both sides ("Journal of Correctional Health Care" holds no "correction", consult
  // round 5); a plural and the Latin singular/plural count as the word.
  const w = word.toLowerCase();
  // A notice titled in another language may be cited by its English title (PubMed: "[Correction
  // in article by Bonanad et al. ...]" for 10.1016/j.recesp.2020.09.041, consult round 2): any notice
  // word counts for it.
  const foreign = !/^(?:erratum|errata|corrigend|correction|addend|concern|retraction|withdrawal|removal)/u.test(w);
  const stem = foreign ? `(?:${NOTICE_WORDS})s?` : /^corrigend/.test(w) ? 'corrigend(?:um|a)' : /^errat/.test(w) ? 'errat(?:um|a)' : `${w}s?`;
  const wordRe = new RegExp(String.raw`(?<![\p{L}])${stem}(?![\p{L}])`, 'giu');
  const source = (notice ?? titles[0] ?? '').replace(/<[^>]+>/g, '');
  const marked = notice !== undefined || LEADING_NOTICE_WORD.test(titles[0] ?? '');
  const inTitle = Math.max(0, (source.match(wordRe) ?? []).length - (marked ? 1 : 0));
  if ((withoutLinkedNotes(referenceText).match(wordRe) ?? []).length > inTitle) return false;
  // Spandidos titles a retraction notice "[Retracted] <the article's title>" (10.3892/ol.2018.7943):
  // its own reference carries the mark just before the title, bracketed or not.
  const mark = /^\s*\[\s*(Retracted|Withdrawn)\s*\][^\p{L}]*(\p{L}+)/iu.exec(titles[0] ?? '');
  if (mark && new RegExp(String.raw`(?<![\p{L}])${mark[1]}[^\p{L}]+${mark[2]}(?![\p{L}])`, 'iu').test(referenceText)) return false;
  // NLM writes a notice's own reference with "Retraction of: <the article>" after it.
  return !NOTE_OF.test(referenceText);
}
