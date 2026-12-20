/**
 * HTML and XML character references in text a source serves as plain text (0.12.0). Crossref
 * serves some names escaped ("Dentistry: Oral Health &amp; Cosmesis", the journal of
 * 10.24966/dohc-6783/100009, read live 2026-12-20), PubMed writes a SICI DOI's "<" as "&lt;", and
 * JATS abstracts carry named entities. One decoder for all of them, in one pass, so "&amp;lt;"
 * reads as "&lt;" and is never decoded twice.
 */

/** Named references decoded; any other name is left as written. */
const NAMED: Readonly<Record<string, string>> = Object.assign(Object.create(null), {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '–', mdash: '—', minus: '−', le: '≤', ge: '≥', ne: '≠', plusmn: '±',
  times: '×', deg: '°', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', eta: 'η', theta: 'θ',
  kappa: 'κ', lambda: 'λ', mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ',
  phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Delta: 'Δ', Sigma: 'Σ', Omega: 'Ω',
});

function codePoint(cp: number): string | null {
  return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : null;
}

/**
 * The text with its character references decoded: `&#x26;`, `&#38;` and the names above
 * (`&amp;`, `&AMP;` too). A reference to no character (`&#x110000;`) or an unknown name
 * (`&foo;`, `&constructor;`) is kept as written. Not a string: returned unchanged.
 */
export function decodeEntities<T>(text: T): T {
  if (typeof text !== 'string' || !text.includes('&')) return text;
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([A-Za-z]+));/giu, (m, hex?: string, dec?: string, name?: string) => {
    if (hex !== undefined) return codePoint(parseInt(hex, 16)) ?? m;
    if (dec !== undefined) return codePoint(parseInt(dec, 10)) ?? m;
    return NAMED[name!] ?? NAMED[name!.toLowerCase()] ?? m;
  }) as T;
}
