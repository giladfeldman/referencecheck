import type { ReferenceInput } from '../types.js';

export interface DuplicatePair {
  ref1: ReferenceInput;
  ref2: ReferenceInput;
  similarity: number;
}

/** Filled by `findDuplicateGroups` when passed: what it left out, so a drop is counted. */
export interface DuplicateGroupingDiagnostics {
  /** Pairs given whose two references carry different DOIs, which are never an edge. */
  droppedDifferentDoi: number;
  /**
   * Pairs left out because following them would put two works in one group (two different
   * DOIs, two different parts, or a notice and its article) through other references. Optional
   * so a diagnostics object written for 0.8.x still type-checks; always set when passed.
   */
  notJoined?: number;
}

export interface DuplicateGroup {
  references: ReferenceInput[];
  bestReference: ReferenceInput;
  averageSimilarity: number;
}

export interface DeduplicationConfig {
  threshold: number;
  authorWeighting: number;
  titleWeighting: number;
}

export interface DeduplicationIssue {
  severity: 'warning';
  type: 'duplicate-reference';
  description: string;
  references: Array<{
    id: string;
    title: string;
    authors: string;
    year: number | null;
    metadata_completeness: number;
  }>;
  similarity: number;
  suggestion: string;
}

export interface DeduplicationResults {
  success: boolean;
  issues: DeduplicationIssue[];
  summary: {
    totalReferences: number;
    duplicatePairs: number;
    duplicateGroups: number;
    referencesAffected: number;
  };
  error?: {
    code: string;
    message: string;
  };
}
