// Internal (not re-exported by src/index.ts).
import { doiForLookup } from './shortDoi.js';
import { isShortFormDoi } from './doiShape.js';
import { cleanDoiInput } from '../util/normalize.js';

/**
 * The DOI a Crossref relation names only by a shortDOI ("10/abcd", declared as a DOI), expanded
 * through doi.org (0.12.0, d-ccd7b2: every relation reader read such an entry as naming no DOI).
 * The first such entry that expands to a full DOI other than `self`; undefined when none does.
 * Asks doi.org only when an entry is a shortDOI.
 */
export async function shortDoiRelation(records: readonly any[], self?: string): Promise<string | undefined> {
  for (const r of records) {
    if (String(r?.['id-type']).toLowerCase() !== 'doi' || typeof r?.id !== 'string') continue;
    const short = cleanDoiInput(r.id);
    if (!isShortFormDoi(short)) continue;
    const looked = await doiForLookup(short);
    if (looked.unexpanded || !looked.doi || isShortFormDoi(looked.doi)) continue;
    if (self !== undefined && cleanDoiInput(looked.doi).toLowerCase() === cleanDoiInput(self).toLowerCase()) continue;
    return looked.doi;
  }
  return undefined;
}
