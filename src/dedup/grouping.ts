import type { ReferenceInput } from '../types.js';
import type { DuplicatePair, DuplicateGroup, DuplicateGroupingDiagnostics } from './types.js';
import { doiRelation, scoreMetadataCompleteness, twoWorks } from './similarity.js';

/**
 * Find duplicate groups: if A=B and B=C, then A=B=C is one group, unless that would put two
 * works in one group.
 *
 * A pair whose two references carry different DOIs is not an edge, whatever its similarity
 * (the same rule as calculateSimilarity, applied here too for pairs scored elsewhere).
 *
 * Pairs are then joined from the most similar down. A pair is left out when joining it would
 * put two works in one group through other references (0.9.0): two references with different
 * DOIs, titles naming different parts of a series, or a notice and the article it is about.
 * The reference in the middle joins the side it is more similar to.
 *
 * Pass `diagnostics` to learn how many pairs were dropped for each reason
 * (`droppedDifferentDoi`, `notJoined`), so no drop is silent.
 */
export function findDuplicateGroups(pairs: DuplicatePair[], diagnostics?: DuplicateGroupingDiagnostics): DuplicateGroup[] {
  const before = pairs.length;
  pairs = pairs.filter((p) => doiRelation(p.ref1, p.ref2) !== 'different');
  if (diagnostics) {
    diagnostics.droppedDifferentDoi = before - pairs.length;
    diagnostics.notJoined = 0;
  }
  if (pairs.length === 0) return [];

  // Every reference, in order of first appearance, and its group (a list of members).
  const refMap = new Map<string, ReferenceInput>();
  for (const pair of pairs) {
    if (!refMap.has(pair.ref1.id)) refMap.set(pair.ref1.id, pair.ref1);
    if (!refMap.has(pair.ref2.id)) refMap.set(pair.ref2.id, pair.ref2);
  }
  const groupOf = new Map<string, ReferenceInput[]>();
  for (const [id, r] of refMap) groupOf.set(id, [r]);

  // Most similar first; ties keep the order given.
  const ordered = pairs.map((p, i) => ({ p, i })).sort((x, y) => y.p.similarity - x.p.similarity || x.i - y.i);
  for (const { p } of ordered) {
    const g1 = groupOf.get(p.ref1.id)!;
    const g2 = groupOf.get(p.ref2.id)!;
    if (g1 === g2) continue;
    if (g1.some((a) => g2.some((b) => twoWorks(a, b)))) {
      if (diagnostics) diagnostics.notJoined = (diagnostics.notJoined ?? 0) + 1;
      continue;
    }
    for (const r of g2) {
      g1.push(r);
      groupOf.set(r.id, g1);
    }
  }

  const groups: DuplicateGroup[] = [];
  const seen = new Set<ReferenceInput[]>();
  for (const [id] of refMap) {
    const members = groupOf.get(id)!;
    if (seen.has(members)) continue;
    seen.add(members);
    if (members.length < 2) continue;
    const ids = new Set(members.map((r) => r.id));
    // Average similarity of the pairs inside the group.
    const groupPairs = pairs.filter((p) => ids.has(p.ref1.id) && ids.has(p.ref2.id));
    const avgSimilarity =
      groupPairs.length > 0 ? groupPairs.reduce((sum, p) => sum + p.similarity, 0) / groupPairs.length : 0;
    groups.push({
      references: members,
      bestReference: selectBestReference(members),
      averageSimilarity: avgSimilarity,
    });
  }

  return groups;
}

/**
 * Select the best reference from a group (most complete metadata)
 */
export function selectBestReference(refs: ReferenceInput[]): ReferenceInput {
  if (refs.length === 0) {
    throw new Error('Cannot select best reference from empty array');
  }
  if (refs.length === 1) {
    return refs[0];
  }

  // Score each reference
  const scored = refs.map(ref => ({
    ref,
    score: scoreMetadataCompleteness(ref),
  }));

  // Sort by score descending
  scored.sort((a, b) => b.score - a.score);

  return scored[0].ref;
}
