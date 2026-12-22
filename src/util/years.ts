/**
 * Years, read as a SET (0.8.0, d-83c186).
 *
 * Every earlier attempt read ONE year from a reference and failed review: a reference holds
 * other year-like numbers (an access date, a year in the title, a page number, an erratum's
 * date), and whichever single number a rule picks, some real shape picks the wrong one, and a
 * wrong year rejects the right DOI. So no reader here picks: it returns every year the text may
 * give, and a comparison passes when ANY of them is within one year of ANY date of the other
 * side. The 0.2.x pick is always among them (read without a linked-notice note), so a comparison
 * 0.2.x passed still passes unless it passed on the note's year.
 *
 * Internal: not exported from the package.
 */

import { withoutLinkedNotes } from './notices.js';

/** The years a reference may give, 1500-2099, as regex source: the one range every year reader
 * uses (`isValidReference`'s year slots too, 0.9.0, d-9876b7). */
export const YEAR_SRC = String.raw`1[5-9]\d{2}|20\d{2}`;
/** A standalone 4-digit year, 1500-2099: not glued to a letter or digit (`HiSeq2000`, `NCI-H1975`,
 * `1990s`), so a decade or a model number is no year. */
const BARE_YEAR = new RegExp(String.raw`(?<![\p{L}\p{N}])(${YEAR_SRC})(?![\p{L}\p{N}])`, 'gu');
/** A year with a letter suffix: `(2015a)`, and written without brackets, "Autophagy. 2021a;17:2082-92"
 * (0.12.0, d-b2deae: the page 2082 was read as the year). Letters a to f, so "1990s", "2000m" are none. */
const SUFFIXED_YEAR = new RegExp(String.raw`(?:\((\d{4})[a-z]\)|(?<![\p{L}\p{N}])(${YEAR_SRC})[a-f](?![\p{L}\p{N}]))`, 'gu');

/** An access-date word shortly before a year, in the same clause: English, French, Spanish,
 * Portuguese, Italian, German and Dutch ("Consulté le 23 mai 2020", "abgerufen am 01.07.2025"; consult
 * round 1). A period between digits (a dotted date) does not end the clause. */
const ACCESS_DATE = /(?<![\p{L}])(?:accessed|cited|retrieved|viewed|updated|modified|downloaded|consulted|consult[ée]|consultado|consultato|accedido|acessado|acesso\s+em|abgerufen|zugegriffen|zugriff|besucht|geraadpleegd|bezocht)(?![\p{L}])(?:[^.;?!\]]|(?<=\p{N})\.(?=\p{N}))*(?:(?<=\p{N})\.)?$/iu;
/** The 30 characters before a year, where an access word must be. */
const ACCESS_WINDOW = 30;

/** The 0.2.x rule (`(2019)` or `(2019a)` first, then a standalone 19xx/20xx), kept so its pick is
 * in the set (read without a linked-notice note). */
function year02(text: string): number | null {
  for (const re of [/\((\d{4})[a-z]?\)/, /\b(19\d{2}|20\d{2})\b/]) {
    const m = text.match(re);
    if (m) return parseInt(m[1], 10);
  }
  return null;
}

/** Every year a reference text may give, in order of appearance, without repeats. */
export function referenceYears(text: string): number[] {
  if (typeof text !== 'string' || !text) return [];
  const out: number[] = [];
  const add = (y: number) => { if (!out.includes(y)) out.push(y); };
  // A linked-notice note ("Erratum in: JAMA. 2005;293:293") gives the notice's year, not the
  // work's (consult round 1). The 0.2.x pick reads the text without it too: it took "(2014)" from
  // "... Phys. Rev. Lett. 105, 011101, 2010. Erratum: Phys. Rev. Lett. 113, 119901 (2014)" (consult
  // round 8); on the full text only when the note held the reference's only year.
  const own = withoutLinkedNotes(text);
  const p = year02(own) ?? year02(text);
  if (p !== null) add(p);
  for (const m of own.matchAll(SUFFIXED_YEAR)) add(parseInt(m[1] ?? m[2], 10));
  for (const m of own.matchAll(BARE_YEAR)) {
    // The date a page was read is not when the work appeared: "Accessed 2020", "[cited 2020 Mar 3]",
    // "Retrieved March 3, 2020" (0.8.0). Such a year would let a later record with the same
    // authors and title (a correction notice) pass the year check.
    if (ACCESS_DATE.test(own.slice(Math.max(0, (m.index ?? 0) - ACCESS_WINDOW), m.index))) continue;
    add(parseInt(m[1], 10));
  }
  return out;
}

/**
 * Every year a year VALUE may give (a parsed or normalised year field: `2019`, `"(2019)"`,
 * `"1781/1998"`, `"c. 1984"`, `"2019a"`). Any standalone 4-digit number counts, and the number
 * `parseInt` reads (the 0.2.x reading) is always kept, so `"99"` still reads 99.
 */
export function valueYears(value: unknown): number[] {
  if (typeof value === 'number') return Number.isInteger(value) && value > 0 ? [value] : [];
  if (typeof value !== 'string' || !value.trim()) return [];
  const out: number[] = [];
  const first = parseInt(value, 10);
  if (!isNaN(first)) out.push(first);
  for (const m of value.matchAll(/(?<!\p{N})(\d{4})(?!\p{N})/gu)) {
    const y = parseInt(m[1], 10);
    if (!out.includes(y)) out.push(y);
  }
  return out;
}

/** Every year of a Crossref record's dates: published, online, print and issued (0.8.0, d-e04180:
 * only the first present was compared, so an online-first year could reject the print year a
 * reference cites). */
export function crossrefYears(item: unknown): number[] {
  const out: number[] = [];
  for (const key of ['published', 'published-online', 'published-print', 'issued']) {
    const y = (item as any)?.[key]?.['date-parts']?.[0]?.[0];
    // Only a whole number is a year: "garbage" gave a NaN difference, read as a match (0.3.0 round 3).
    if (typeof y === 'number' && Number.isInteger(y) && y > 0 && !out.includes(y)) out.push(y);
  }
  return out;
}

/** The smallest distance between a year of `a` and a year of `b` (Infinity when either is empty). */
export function closestYearGap(a: number[], b: number[]): number {
  let best = Infinity;
  for (const x of a) for (const y of b) best = Math.min(best, Math.abs(x - y));
  return best;
}
