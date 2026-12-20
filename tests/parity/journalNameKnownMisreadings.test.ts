/**
 * d-9721b7: the journal-name check, measured against a set of known misreadings before any rule
 * was loosened (2026-12-21). KNOWN: every name the check dropped on the 940 real references of the
 * DOI-pair corpus (read from their text, compared with each work's Crossref journal); all are
 * misreadings or cut names. The one real name among them, "Annals of Behavioral Medicine: A
 * Publication of the Society of Behavioral Medicine" (82 characters), was dropped only for its
 * length, as were 334 of 5,000 Crossref journal titles over 80 characters; the limit is now 200
 * (2 of the 5,000 exceed it, both trial descriptions deposited as titles). The indicator-word rule is
 * kept: in 12 real citations of Social Choice and Welfare and Patient Preference and Adherence
 * (PMC, 2026-12-21) every name it dropped was a cut name or a title fragment ("Social Choice",
 * "Centrality Measures"), so loosening it would let those through.
 */
import { describe, it, expect } from '@jest/globals';
import { journalNameRejected } from '../../src/predatory/journalMetadata.js';

const KNOWN_MISREADINGS: string[] = [
  "Study Group",
  "Research practices and statistical reporting quality in 2",
  "In G",
  "Registered Reports",
  "science factors in charitable giving",
  "nature of comparative ability judgments",
  "review from a measurement perspective",
  "Registered Report Stage",
  "An Int",
  "The Torrance Tests",
  "review of the literature",
  "In N",
  "review of the definition",
  "Depression and Schizophrenia: Cause, Consequence, or Trans-diagnostic Issue? Schizophrenia Bulletin",
  "In I",
  "nature based on origins of study samples",
  "Are actions regretted more than inactions? Organizational Behavior and Human Decision Processes",
  "The weirdest people in the world? Behavioral and Brain Sciences",
  "In A model for personality (pp",
  "In Blackwell Handbook of Judgment and Decision Making (pp",
  "In B",
  "In T",
  "Proceedings of the 2",
  "Proceedings of the 3",
  "Proceedings of the 1",
  "Lecture Notes",
  "Proceedings of the 4",
  "Proceedings of the 6",
  "Proceedings of the Companion of the 2",
  "nature of power and status",
  "review and molecular testing",
];

describe('the journal-name check against known misreadings', () => {
  it.each(KNOWN_MISREADINGS.map((n) => [n]))('real misreading %j is dropped', (name) => {
    expect(journalNameRejected(name)).toBe(true);
  });
  it.each([
    // Real: a reference in the DOI-pair corpus names its journal so.
    ['Annals of Behavioral Medicine: A Publication of the Society of Behavioral Medicine'],
    // Real Crossref journal titles over 80 characters.
    ['International Journal of Numerical Modelling Electronic Networks Devices and Fields'],
    ['Proceedings of the Royal Entomological Society of London Series A General Entomology'],
    ['Journal of X-Ray Science and Technology Clinical Applications of Diagnosis and Therapeutics'],
  ])('real long name %j is kept', (name) => {
    expect(journalNameRejected(name)).toBe(false);
  });
  it.each([
    // Cut names and title fragments the indicator rule drops (real citations, PMC 2026-12-21).
    ['Social Choice'], ['Centrality Measures'], ['Healthcare Professional Preferences'],
  ])('real cut name %j is dropped', (name) => {
    expect(journalNameRejected(name)).toBe(true);
  });
});
