/**
 * The journal a reference names, read from where every style writes it: right before the volume
 * and page ("Psychological Science, 23(5), 524–532", "Diabetes Care. 2019;42(5):731", "CA Cancer
 * J. Clin. 54(2), 34 (2004)", "Nucl. Phys. B 432 (1994) 39", "Social Choice and Welfare 40, no. 2
 * (2013): 358"). 0.12.0 (d-86f4ca, d-56fec6): the older patterns looked for a word such as "Review"
 * or "Science" anywhere, so a title ("A review and theoretical analysis") or a group author ("Open
 * Science Collaboration") was read as the journal.
 */
import { withoutLinkedNotes } from '../util/notices.js';
import { YEAR_SRC } from '../util/years.js';

const PAGE = String.raw`(?:pp?\.\s*)?(?:[A-Za-z]{0,6}\.?\d[\w.]*|[A-Z]\d+)(?:\s*[-–—−]\s*[A-Za-z]?\d+)?`;
const VOLUME = String.raw`(?:[A-Z]\s?)?\d{1,4}[A-Z]?(?:\s*[-–/]\s*\d{1,4})?`;
const ISSUE = String.raw`(?:\s*\([^()]{1,25}\)|,?\s*(?:no|n[r°º])\.?\s*\d[\d–/-]*|,?\s*issue\s+\d+)`;
const MONTH = String.raw`(?:\s+\p{Lu}\p{L}{2,8}\.?(?:\s*[-/]\s*\p{Lu}\p{L}{2,8}\.?)?(?:\s+\d{1,2})?)`;
/** What follows a journal's name, each form anchored at the name's end. */
const LOCATOR = new RegExp(
  [
    // "2019;42(5):731", "2019 Mar 3;12(1):3" (Vancouver, AMA)
    String.raw`[.,]?\s*\(?(?:${YEAR_SRC})\)?${MONTH}?\s*;\s*(?:${VOLUME}|\()`,
    // "vol. 12, no. 3" (IEEE, MLA)
    String.raw`[.,]?\s+vol(?:ume|\.)?\s*\d+`,
    // "23(5), 524–532", "54: 811–831", "37, 794–798", "40, no. 2 (2013): 358"
    String.raw`[.,]?\s+${VOLUME}${ISSUE}?(?:\s*\((?:${YEAR_SRC})\))?\s*[,:]\s*${PAGE}`,
    // "9 (1999) 1", "02 (2019) 149" (physics)
    String.raw`[.,]?\s+${VOLUME}${ISSUE}?\s*\((?:${YEAR_SRC})\)\s*${PAGE}`,
    // "49 95–110", "76(2) 179–199", "12 657858" (punctuation lost in a deposit)
    String.raw`\s+\d{1,3}(?:\([^()]{1,25}\))?\s+(?:\d+\s*[-–—]\s*\d+|\d{5,})(?=[.,;\s]|$)`,
    // "11 2230" where the text ends (the link after it is cut off)
    String.raw`\s+\d{1,3}\s+\d{2,4}\s*\.?\s*$`,
    // "23(5)." with the pages left out
    String.raw`,\s+${VOLUME}(?:\([^()]{1,25}\))?\s*(?:[.,]|$)`,
    // no volume yet: "Psychological Methods. Advance online publication", "Brain awac321 (2022)."
    String.raw`[.,]\s*(?:Advance\s*online|Online\s+(?:ahead|first)|Early\s+view|Forthcoming|In\s+press)\b`,
    String.raw`[.,]?(?:\s+[a-z]{0,6}\d[\w–-]*,?)?\s*\((?:${YEAR_SRC})\)\.?\s*$`,
    String.raw`\.\s+(?:${YEAR_SRC})\.`,
  ].map((s) => `(?:${s})`).join('|'),
  'gu',
);
/** Where a title ends: a sentence end or a closing quotation mark, before a name's capital. Harvard's
 * single quote closes one before a comma: "... and Cooperation', The Quarterly Journal of Economics, 114(3)". */
const BREAK = /[.?!…]["”’'»]?\s+|(?<=[\p{L}\p{N})?!.…])[’'],\s+(?=\p{Lu}|(?:npj|\p{Ll}{1,3}\p{Lu}))|(?<=[\p{L}\p{N})]),[’']\s+(?=\p{Lu})|[”»]\s*,?\s*|,(?:["”]|’’|'')\s*|(?:["”]|’’|'')\s+/gu;
const SMALL = /^(?:of|the|and|for|in|on|to|de|la|le|les|des|du|der|die|das|für|und|et|y|e|del|di|&|-|–)$/u;
const nameWord = (w: string): boolean => SMALL.test(w) || /^[(["“‘]?(?:\p{Lu}|\d|(?:e|m|i|npj|bio|med)\p{Lu}|npj$)/u.test(w);

/** Words that open or continue an abbreviated journal name, whatever stands before them. */
const ABBREVIATED_WORD = /^(?:J|U|S|N|Acad|Adv|Am|Amer|Ann|Annu|Appl|Arch|Biol|Br|Brit|Bull|Can|Chem|Clin|Commun|Comput|Curr|Dis|Educ|Engl|Environ|Eur|Exp|Front|Hum|Int|Lett|Med|Mol|Nat|Natl|Neurol|Nucl|Opt|Pharmacol|Phys|Proc|Psychol|Q|R|Rep|Res|Rev|Sci|Soc|Theor|Trans|Z)$/u;

/**
 * A word cut short ("Toxicol", "Aerosp"), as an abbreviated name has: a known one, or one ending as a
 * whole word seldom does, and no label of a kind of article. "Does sleep improve recall? A
 * Replication. Nature." was read as "A Replication. Nature", and "Editorial. Nature" so too
 * (cross-model consult, 2026-12-22).
 */
const ARTICLE_LABEL = /^(?:Editorial|Commentary|Comment|Replication|Review|Letter|Reply|Response|Report|Rejoinder|Abstract|Correspondence|Viewpoint|Perspective|Protocol|Study|Trial|Overview|Update)s?$/iu;
const WHOLE_WORD = /(?:[aeiouy]|ions?|ings?|ments?|ness|isms?|ers|ors|als|ies|[cstnrl]es)$/iu;
const cutShort = (word: string): boolean => ABBREVIATED_WORD.test(word) || /(?:sci|^Biodivers|^Complement|^Remote)$/u.test(word) || !(ARTICLE_LABEL.test(word) || WHOLE_WORD.test(word));

/** Words written in lower case, as a title in sentence case has ("Origins of the belief in ..."). */
const lowerWords = (s: string): number => (s.match(/(?<![\p{L}'’-])\p{Ll}{3,}/gu) ?? []).length;

/**
 * Whether a segment closed by a full stop is part of an abbreviated name: one capitalised word
 * ("Toxicol.", "J."), when what follows it is short too ("Philos. Compass", not "Forgiveness.
 * Palliative & Supportive Care"), or two or three after a title in sentence case ("... good true
 * selves. Trends Cogn. Sci.").
 */
function abbreviated(segment: string, after: string, before: string): boolean {
  if (!shortSegment(segment)) return false;
  if (!cutShort(segment.split(/\s+/u).pop() ?? '') || /(?:^|\s)(?:From|With|An?|Is|Are|Was)(?:\s|$)/u.test(segment)) return false;
  // The title stands before it: in sentence case, or four words or more ("The Solar Dynamics
  // Observatory (SDO). Sol. Phys."), not an author list.
  const titled = lowerWords(before) >= 2 || (before.split(/\s+/u).length >= 4 && !/(?:^|[\s,])\p{Lu}{1,3}(?:,|$)|\bet al$/u.test(before));
  // With no title at all, a word cut short is one ("Rathore, A. et al. Atmos. Environ 309").
  const untitled = /\bet al$/u.test(before) && /[^aeiouy]$/u.test(segment) && !/(?:sm|on|ss|er|is)$/u.test(segment);
  if (/\s/u.test(segment)) return titled || untitled;
  // A one-word title after the authors is not one: "... Mortensen PB. Schizophrenia. Lancet."
  if (!ABBREVIATED_WORD.test(segment) && !titled && !untitled) return false;
  // "Proc. R. Soc. Lond.": the one "R." that is no initial.
  if (segment.length === 1 && !/^[JUSNQ]$/u.test(segment) && !(segment === 'Z' && titled) && !(segment === 'R' && /^Soc\b/u.test(after))) return false;
  return after.replace(/\([^()]*\)/gu, '').split(/\.\s+/u)[0].trim().split(/\s+/u).length <= 3;
}

/** One to three capitalised words with nothing else between full stops: "Aerosp", "IEEE Trans", "Models Methods Appl". */
function shortSegment(segment: string): boolean {
  const words = segment.split(/\s+/u);
  return words.length <= 3 && words.every((w) => /^(?:\p{Lu}[\p{L}-]{0,12}|npj)$/u.test(w));
}

/** The name ending at `end`: back to the title's end, over the full stops of abbreviated words. */
function nameBefore(text: string, end: number): string | undefined {
  const head = text.slice(0, end).replace(/[\s.,:;]+$/u, '');
  const cuts: Array<{ from: number; to: number }> = [];
  for (const m of head.matchAll(BREAK)) cuts.push({ from: m.index ?? 0, to: (m.index ?? 0) + m[0].length });
  if (cuts.length === 0) return undefined;
  let start = cuts[cuts.length - 1].to;
  for (let i = cuts.length - 1; i >= 0; i--) {
    const cut = cuts[i];
    // Only a plain full stop can sit inside an abbreviated name.
    if (!/^\.\s+$/u.test(head.slice(cut.from, cut.to))) break;
    const from = i > 0 ? cuts[i - 1].to : 0;
    const segment = head.slice(from, cut.from);
    const before = i > 0 ? head.slice(0, cuts[i - 1].from).split(/[.?!]\s+/u).filter((x) => !shortSegment(x)).pop() ?? '' : '';
    if (abbreviated(segment, head.slice(start), before)) {
      start = from;
      // "J." opens a name, unless a short word such as "Am." stands before it; else it is an initial.
      if (segment === 'J' && !/(?:^|\s)(?:Am|Int|Eur|Br|Brit|Can|Aust|Scand|Clin|Engl|Cancer|Afr|Arab|Chin|Indian|Iran|Jpn|Korean|Russ|Turk)$/u.test(i > 0 ? head.slice(0, cuts[i - 1].from) : '')) break;
      continue;
    }
    // "..., Tools for supersymmetry, Ann. U. Craiova Phys.": the name opens after a comma.
    const tail = /,\s+([^,]+)$/u.exec(segment);
    if (tail && abbreviated(tail[1], head.slice(start), '')) start = cut.from - tail[1].length;
    break;
  }
  let name = head.slice(start).trim();
  // A title run on to the name with a comma ("One loop divergencies, Annals of Physics").
  if (!name.split(/\s+/u).every(nameWord) && name.includes(', ')) {
    const parts = name.split(', ');
    let last = parts.pop() ?? '';
    // "Brain, Behavior, and Immunity": a part that opens with "and" is the end of a list.
    if (/^(?:and|&)\s/u.test(last)) {
      while (parts.length > 0 && parts[parts.length - 1].split(/\s+/u).every(nameWord)) last = `${parts.pop()}, ${last}`;
    }
    // "Agriculture, Ecosystems and Environment", with no comma before the "and".
    else if (/^\p{Lu}\S*\s+(?:and|&)\s/u.test(last)) {
      while (parts.length > 0 && /^\p{Lu}[\p{L}-]{3,}$/u.test(parts[parts.length - 1])) last = `${parts.pop()}, ${last}`;
    }
    if (last.split(/\s+/u).every(nameWord) && !/^(?:and|&)\s/u.test(last)) name = last;
  }
  // A name in sentence case ("Psychological bulletin") is read only right after the title.
  const title = head.slice(cuts.length > 1 && cuts[cuts.length - 1].to === start ? cuts[cuts.length - 2].to : 0, Math.max(0, start)).trim();
  const words = name.split(/\s+/u);
  const capitalised = words.filter(nameWord).length;
  if (capitalised < words.length && !(/^\p{Lu}/u.test(name) && words.length <= 6 && (lowerWords(title) >= 3 || capitalised * 3 >= words.length * 2))) return undefined;
  return name || undefined;
}

/** A publisher in the journal's place ("Cambridge University Press."). */
const BARE_YEAR_AFTER = new RegExp(String.raw`^,\s+(?:${YEAR_SRC})\s*[.,]?$`, 'u');
export const PUBLISHER = /\b(?:Press|Publish(?:ers?|ing)|Verlag|Books|Wiley|Springer|Elsevier|Routledge|Associates|Inc|Ltd|Sage|Erlbaum)\b/iu;

/**
 * Whether the reference says its source is a book or proceedings ("In A. Editor (Ed.), Title",
 * "In: Proceedings of", IEEE's '," in Proc. IEEE Conf.', '," in 2016 IEEE Conference on'): it names no
 * journal. IEEE Xplore writes "in" before a journal too: '," in IEEE Transactions on Pattern Analysis
 * and Machine Intelligence, vol. 39, no. 6'.
 */
const QUOTED_IN = /(?:[”"]|’’|''|[’'](?=,)|,[’'])\s*,?\s+in:?\s+(?=(?:Proc\b|\p{Lu}|\d{1,4}(?:st|nd|rd|th)?\s+(?:[Aa]nnual\s+)?\p{Lu}))/u;
const JOURNAL_VOLUME = /^(?![^"”]{0,200}?\b(?:Proc(?:eedings(?!\s+of\s+the\s+\p{Lu}))?\b|Conf(?!lict)|Symp|Worksh|Congr|Meeting|Annual\b(?!\s+Rev)|Lecture\s+Notes|Advances\s+in\s+[Nn]eural))\p{Lu}[^"”]{2,200}?,\s+vol\.\s*\d/u;
export function namesBookOrProceedings(raw: string): boolean {
  const text = raw.slice(0, 3000).replace(/\s+/gu, ' ');
  const quotedIn = QUOTED_IN.exec(text);
  return /(?:^|[.?!”"]\s+)In:?\s+[^.]{0,200}\((?:Eds?|Hrsg)\.?\)/u.test(text) || /[.?!”"]\s+In:\s/u.test(text)
    || (quotedIn !== null && !JOURNAL_VOLUME.test(text.slice(quotedIn.index + quotedIn[0].length)));
}

/** The journal name right before the reference's volume and page, or undefined when none is read. */
export function journalFromLocator(raw: string): string | undefined {
  return journalAndLocator(raw)?.name;
}

/** The same with what stands after the name, from which the volume and page were read. */
export function journalAndLocator(raw: string): { name: string; after: string } | undefined {
  if (namesBookOrProceedings(raw)) return undefined;
  // "... Nature. 2020;584:321-329. Erratum in: Science. 2021;370:10-11.": the work's own journal.
  const text = withoutLinkedNotes(raw.slice(0, 3000)).replace(/\s+/gu, ' ').replace(/(?<=\S)\s+(?=[,.;:)])/gu, '').replace(/(?<=\()\s+/gu, '');
  // A chapter's or proceedings' "In A. Editor (Ed.), Title" names a book, not a journal.
  const link = text.search(/\bhttps?:\/\/|\bdoi:?\s*10\.|\b10\.\d{4,9}\//iu);
  const main = link > 0 ? text.slice(0, link) : text;
  // "... Phys. Rev. Lett. 120, 191801 (2018) (Erratum: Phys. Rev. Lett. 124, 219901 (2020))": the
  // notice's citation is not the work's.
  const note = main.search(/\s\((?:Erratum|Errata|Addendum|Corrigendum|Correction)\b/iu);
  const body = note > 0 ? main.slice(0, note) : main;
  const found = [...body.matchAll(LOCATOR)];
  for (const m of found.reverse()) {
    const name = nameBefore(body, m.index ?? 0)?.replace(/^in\s+(?=\p{Lu})/u, '');
    // Only a year after the name: a journal's when the title is quoted ('"Title," Nature, 2019.'),
    // else a book's ("Chaos: Making a New Science. Penguin, 1987.").
    if (name && BARE_YEAR_AFTER.test(m[0]) && !/["”’'»]\s*,?\s*$/u.test(body.slice(0, m.index).slice(0, -name.length))) continue;
    if (!name || name.length < 2 || name.length > 200) continue;
    const words = name.split(/\s+/u);
    if (!/\p{L}{2}/u.test(name) || SMALL.test(words[words.length - 1])) continue;
    // A bare year, a page label or an edition is no name; nor is an author list.
    if (/[)\]]$/u.test(name) && !/[(\[]/u.test(name)) continue;
    if (/^[(\[]|,\s*\d|\s\d+\s*[(,:]|\s\d{2,}$|\(\p{L}+$/u.test(name) || PUBLISHER.test(name)) continue;
    if (/^(?:\d|pp?\b|vol\b|no\b|chapter\b|version\b|edition\b|https?\b|(?:last\s+)?(?:retrieved|accessed|downloaded|viewed|visited|consulted)\b|et al)/iu.test(name)) continue;
    if (/,\s+(?:\p{Lu}\.?){1,3}(?:,|$)|&\s+\p{Lu}[\p{L}'’-]+,?\s+\p{Lu}\.?$|\bet al\b/u.test(name)) continue;
    return { name, after: body.slice(m.index ?? 0) };
  }
  return undefined;
}
