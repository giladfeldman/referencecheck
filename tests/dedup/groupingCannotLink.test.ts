/**
 * 0.9.0 (d-0916b9, d-715fcf, d-980372): grouping never puts two references that are two works
 * into one group, even when a third reference is close to both. Two works: their DOIs differ, or
 * their titles name different parts of a series, or one is a notice about the other.
 * Red on bad50dd: the closure joined all of them through the bridge.
 */
import { describe, it, expect } from '@jest/globals';
import { findDuplicateGroups } from '../../src/dedup/grouping.js';
import type { DuplicateGroupingDiagnostics } from '../../src/dedup/types.js';

const ref = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, normalized_title: 'a theory of everything', normalized_authors: ['smith j'], normalized_year: '2020', ...over }) as any;
const pair = (a: any, b: any, similarity: number) => ({ ref1: a, ref2: b, similarity });
const ids = (groups: ReturnType<typeof findDuplicateGroups>) =>
  groups.map((g) => g.references.map((r) => r.id).sort().join('+')).sort();

describe('findDuplicateGroups keeps two works apart through a bridge', () => {
  it('two different DOIs joined through a reference without a DOI (d-0916b9)', () => {
    const a = ref('a', { doi: '10.1000/one' });
    const b = ref('b', { doi: '10.1000/two' });
    const c = ref('c');
    const d: DuplicateGroupingDiagnostics = { droppedDifferentDoi: 0, notJoined: 0 };
    const groups = findDuplicateGroups([pair(a, c, 0.95), pair(b, c, 0.9)], d);
    expect(ids(groups)).toEqual(['a+c']);
    expect(d.notJoined).toBe(1);
  });

  it('a different-DOI pair inside a same-DOI chain (d-715fcf)', () => {
    const a = ref('a', { doi: '10.1000/x28' });
    const b = ref('b', { doi: '10.1000/x28#page-1' });
    const c = ref('c', { doi: '10.1000/x28#article-1' });
    const groups = findDuplicateGroups([pair(a, b, 1), pair(a, c, 0.99), pair(b, c, 0.5)]);
    expect(groups.every((g) => !(g.references.some((r) => r.id === 'b') && g.references.some((r) => r.id === 'c')))).toBe(true);
  });

  it('Part I and Part II joined through the plain title', () => {
    const p1 = ref('p1', { normalized_title: 'a theory of everything part i' });
    const p2 = ref('p2', { normalized_title: 'a theory of everything part ii' });
    const plain = ref('plain');
    const groups = findDuplicateGroups([pair(p1, plain, 0.97), pair(p2, plain, 0.96)]);
    expect(ids(groups)).toEqual(['p1+plain']);
  });

  it('a corrigendum and its article joined through a copy of the article', () => {
    const art = ref('art');
    const copy = ref('copy');
    const note = ref('note', { normalized_title: 'corrigendum a theory of everything' });
    const groups = findDuplicateGroups([pair(art, copy, 0.99), pair(note, copy, 0.9)]);
    expect(ids(groups)).toEqual(['art+copy']);
  });

  it('the stronger edge wins: the bridge joins the closer reference', () => {
    const a = ref('a', { doi: '10.1000/one' });
    const b = ref('b', { doi: '10.1000/two' });
    const c = ref('c');
    expect(ids(findDuplicateGroups([pair(a, c, 0.85), pair(b, c, 0.95)]))).toEqual(['b+c']);
  });

  it('still joins an ordinary chain A~B~C with no conflict', () => {
    const a = ref('a', { doi: '10.1000/one' });
    const b = ref('b');
    const c = ref('c', { doi: '10.1000/one' });
    const d: DuplicateGroupingDiagnostics = { droppedDifferentDoi: 0, notJoined: 0 };
    expect(ids(findDuplicateGroups([pair(a, b, 0.9), pair(b, c, 0.9)], d))).toEqual(['a+b+c']);
    expect(d.notJoined).toBe(0);
  });
});
