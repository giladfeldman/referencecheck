/**
 * Part numbers in titles ("... Part II", "Pt 2", "Part B", "... in practice III"), read one way
 * for DOI matching (src/http/crossref.ts) and deduplication (src/dedup/similarity.ts). Words are
 * folded title words (lower case, no punctuation).
 *
 * A part is a number: digits, a spelled number, a roman numeral, or a letter part ("Part B"),
 * which is coded as a negative number (A = -1) so it is never equal to a numbered part: "Part A"
 * and "Part 1" are two parts, as 0.8.0 already read them when matching a DOI.
 */

/** The word for "part", folded: English, German Teil, French partie, Spanish/Italian/Portuguese
 * parte, Dutch deel, Norwegian/Swedish/Danish del (10.56373/2021-8-4), Polish część, Russian часть (0.9.0, round 2: 10.34286/1995-4646-2021-76-1-7-17; consult round 1: "Teil 1" / "Teil 2", 10.1002/cite.201100002). */
export const PART_WORD = /^(?:part|pt|teil|partie|parte|deel|del|czesc|часть)$/u;
/** Roman numerals read without "part" (ii to x; a bare i, v or x only as a final word, see below). */
export const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };
const SPELLED: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
/** Any roman numeral up to xxxix, read after "part" ("Part XII", 0.9.0, d-971a27). */
const ROMAN_AFTER_PART = /^(x{0,3})(ix|iv|v?i{0,3})$/u;

function romanValue(w: string): number | null {
  const m = ROMAN_AFTER_PART.exec(w);
  if (!m || w.length === 0) return null;
  const units: Record<string, number> = { '': 0, i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9 };
  return m[1].length * 10 + units[m[2]];
}

/** The part number opening `words` ("part ii ...", "ii theoretical ...", "part 2", "part b"), or
 *  null. A bare "i", "v", "x", digit or letter is a part only after "part". */
export function partNumber(words: readonly string[]): number | null {
  const named = PART_WORD.test(words[0] ?? '');
  const w = named ? words[1] ?? '' : words[0] ?? '';
  if (/^\d{1,2}$/u.test(w)) return named ? Number(w) : null;
  if (w in SPELLED) return named ? SPELLED[w] : null;
  if (named) {
    const r = romanValue(w);
    if (r !== null) return r;
    // A letter part ("Part B", 0.9.0, d-26092a). i, v and x were read as numerals above.
    if (/^\p{Ll}$/u.test(w)) return -(w.codePointAt(0)! - 96);
    return null;
  }
  if (w in ROMAN) return !['i', 'v', 'x'].includes(w) ? ROMAN[w] : null;
  return null;
}

/** Two parts that name different parts (a letter part is never a numbered one). */
export function differentParts(a: number, b: number): boolean {
  return a !== b;
}

/** The part numbers written in a title ("... Part II", "... relationships: II. ..."; every one,
 *  so "Henry VIII and Pope Pius IX" holds 8 and 9, review 12). */
export function recordParts(words: readonly string[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < words.length; i++) {
    const n = partNumber(words.slice(i));
    if (n !== null) out.push(n);
  }
  return out;
}

/** The part a title names unambiguously: "Part II" / "Pt 2" / "Part B" anywhere, or a roman
 *  numeral (ii to x) as its last word ("... in practice II"). A numeral inside the title ("Type II
 *  diabetes") is not one (review 12). */
export function recordNamedPart(words: readonly string[]): number | null {
  for (let i = 0; i < words.length; i++) {
    if (PART_WORD.test(words[i])) {
      const n = partNumber(words.slice(i));
      if (n !== null) return n;
    }
  }
  const lastWord = words[words.length - 1] ?? '';
  return words.length > 1 && lastWord in ROMAN && !['i', 'v', 'x'].includes(lastWord) ? ROMAN[lastWord] : null;
}
