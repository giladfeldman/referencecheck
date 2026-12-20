/**
 * The definitions of initials, in one place (v0.10.0 review: three copies had drifted apart).
 * They differ on purpose; tests/util/initialsParity.test.ts pins where they agree and where not.
 *
 * - {@link IS_INITIAL}: one word of an author section in the DOI matcher, one to three capitals
 *   ("J", "JA", "JAM", "J-P").
 * - {@link IS_INITIAL4}: one to four capitals, read only as the initials after a surname
 *   ("Martinez-Gomez HJMO"); a four-capital word elsewhere may be a surname ("VAN DER BERG KH").
 * - {@link isInitialsToken}: one token of a written name in splitting and deduplication.
 * - {@link VANCOUVER_INITIALS_SRC}: the initials group of a Vancouver list entry, dots allowed.
 */

export const IS_INITIAL = /^\p{Lu}(?:-?\p{Lu}){0,2}$/u;
export const IS_INITIAL4 = /^\p{Lu}(?:-?\p{Lu}){0,3}$/u;

/**
 * The initials after a surname in a Vancouver author list ("Smith JA", "Smith J.-P.", "Gioia SMCL"):
 * one to four capitals, each with an optional period, joined by optional hyphens. A pattern
 * source, used inside the list readers' entry patterns (src/http/crossref.ts).
 */
export const VANCOUVER_INITIALS_SRC = String.raw`\p{Lu}\.?(?:-?\p{Lu}\.?){0,3}`;

/**
 * "J", "J.", "JA", "J.A.", "J.-P.", "J-H" (one to three letters, a trailing comma ignored). A
 * single letter of any case is an initial ("alder j"). Two or three letters with no separator
 * ("JA") are initials only in a name written in mixed case: in "WANG WEI" or "smith ja" they
 * could be a word.
 */
export function isInitialsToken(token: string, caseless: boolean): boolean {
  const t = token.replace(/,+$/, '');
  const parts = t.match(/\p{L}[.\-‐]*/gu);
  if (!parts || parts.join('') !== t || parts.length > 3) return false;
  if (parts.length === 1) return true;
  if (!caseless && /^[\p{Lu}.\-‐]+$/u.test(t)) return true;
  return parts.slice(0, -1).every((p) => p.length > 1);
}
