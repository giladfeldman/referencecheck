/**
 * Credentials threaded into referencecheck's HTTP clients. referencecheck
 * never reads credentials from process.env (its only environment read is
 * NODE_ENV, in formatError); the consuming app populates this from its own
 * environment. Every field is optional — when absent, each client falls back
 * to the same default it used before extraction (the polite-pool contact
 * email). The consuming app reads process.env at its own adapter boundary and
 * passes a populated object.
 */
export interface MetadataCredentials {
  /** Polite-pool contact email for Crossref. Was process.env.CROSSREF_EMAIL. */
  crossrefEmail?: string;
  /** Polite-pool contact email for OpenAlex. Was OPENALEX_EMAIL || CROSSREF_EMAIL. */
  openAlexEmail?: string;
  /** Contact email for Unpaywall (required by its API). Falls back to `contactEmail`, then the default. */
  unpaywallEmail?: string;
  /**
   * The caller's contact email for every service without a field of its own above (DOAJ,
   * OpenCitations, Unpaywall when `unpaywallEmail` is absent), sent in the User-Agent.
   */
  contactEmail?: string;
  /** Optional Semantic Scholar API key (x-api-key header) for fetchAbstract. Without it the keyless, rate-limited pool is used. */
  semanticScholarApiKey?: string;
}

/** The default polite-pool contact email used when none is supplied —
 *  identical to the hardcoded fallback inlined in the extracted code. */
export const DEFAULT_POLITE_EMAIL = 'collaborativeopenscience@gmail.com';
