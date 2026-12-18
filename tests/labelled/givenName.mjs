/**
 * The given name a Crossref record of a cited author holds, read from how the reference writes
 * that author: the initials after the surname ("Smith J", "Smith, J. A."), the given names
 * before it ("Michael J. Young"), or the word after it in a family-first full name ("Wang
 * Xiaoming"). A family the reference does not name is another person: "Q.". Synthetic rows
 * up to round 16 gave every author "X.", which no real record has; round 17 compares the
 * record's given name where the name order is ambiguous, so the rows carry realistic ones.
 */
const plain = (s) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
// A family written another way in the reference is still the cited author (owner decision
// 2026-12-18: a conflicting first initial now rejects, so a record of "VanDyke", "Mueller" or
// "Иванов" for "Van Dyke", "Müller" or "Ivanov" must carry the cited initials, not "Q."): spaces,
// apostrophes and hyphens dropped, "ue" read as "u", Cyrillic and Greek letters romanised.
const ROMAN = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ы: 'y', э: 'e', ю: 'iu', я: 'ia',
  α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'ks', ο: 'o',
  π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'u', φ: 'f', χ: 'kh', ψ: 'ps', ω: 'o',
};
const PARTICLE_WORDS = new Set(['van', 'von', 'der', 'den', 'del', 'della', 'dos', 'das', 'ter', 'ten', 'bin', 'ibn', 'ben', 'mac']);
const key = (s) => [...plain(s)].map((c) => ROMAN[c] ?? c).join('').replace(/[^a-z]/g, '').replace(/ue/g, 'u');
function looseAt(text, family) {
  const want = key(family);
  if (!want) return null;
  const words = [...text.matchAll(/[\p{L}'’-]+/gu)];
  for (let i = 0; i < words.length; i++) {
    for (let n = 1; n <= 3 && i + n <= words.length; n++) {
      const last = words[i + n - 1];
      const end = last.index + last[0].length;
      if (key(text.slice(words[i].index, end)) === want) return { at: words[i].index, end };
    }
  }
  return null;
}
export function givenNameFor(text, family) {
  let at = plain(text).search(new RegExp(`(?<![a-z'’-])${plain(family).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z'’-])`));
  let end = at + family.length;
  if (at < 0) {
    // A word of a hyphenated or two-word family ("Smith" for "Smith-Jones") names it too.
    const loose = looseAt(text, family) ?? family.split(/[\s-]+/u).filter((w) => w.length >= 3 && !PARTICLE_WORDS.has(plain(w))).map((w) => looseAt(text, w)).find(Boolean);
    if (!loose) return 'Q.';
    ({ at, end } = loose);
  }
  const before = text.slice(0, at);
  const after = text.slice(end);
  const initials = after.match(/^\s*,?\s*((?:\p{Lu}\.?\s?-?){1,3})(?=[\s,.;:(]|$)/u);
  if (initials) return [...initials[1].replace(/[^\p{Lu}]/gu, '')].map((l) => `${l}.`).join(' ');
  const givenFirst = before.match(/((?:\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?\s+|\p{Lu}\.\s*)+)$/u);
  if (givenFirst) return givenFirst[1].trim();
  const familyFirst = after.match(/^\s+(\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?)/u);
  return familyFirst ? familyFirst[1] : undefined;
}
