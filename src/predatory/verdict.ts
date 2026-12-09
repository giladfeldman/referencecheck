import type { DOAJResult, HeuristicsResult, VerificationResult } from './types.js';
import { isKnownLegitimate } from './beallsList.js';

/**
 * Determine final verdict from multiple checks
 */
export function determineVerdict(
  beallsResult: boolean,
  doajResult: DOAJResult,
  heuristicsResult: HeuristicsResult,
  publisher?: string
): VerificationResult {
  const sources: string[] = [];
  let status: 'legitimate' | 'predatory' | 'unknown' = 'unknown';
  let source: VerificationResult['source'] = 'combined';
  let confidence = 0;
  let reasoning = '';
  // Beall's list and DOAJ disagree. Kept as its own flag: `source` starts as 'combined', so
  // testing `source` caught the heuristics-only case too (0.5.0 review round 2).
  let conflict = false;

  const doajNote = doajResult.unavailable ? ` DOAJ could not be checked (${doajResult.reason ?? 'unavailable'}).` : '';

  // Check if publisher is known legitimate first. Not when Beall's list names it: that is a
  // conflict to show, not a verdict to override (before 0.5.0 `beallsCheck` was reported false).
  // The verdict names every contributor: the allowlist as its source (it was reported as
  // 'bealls_list'), and a DOAJ hit, heuristics and a DOAJ outage beside it (review round 3).
  if (publisher && isKnownLegitimate(publisher) && !beallsResult) {
    return {
      status: 'legitimate',
      source: 'known_legitimate',
      confidence: 0.95,
      isPredatory: false,
      reasoning: 'Publisher is on the known legitimate publishers list.'
        + (doajResult.found ? ' The journal is also indexed in DOAJ.' : doajNote)
        + (heuristicsResult.isPredatory ? ` Predatory indicators were also detected: ${heuristicsResult.indicators.join(', ')}.` : ''),
      sources: [
        'known_legitimate',
        ...(doajResult.found ? ['doaj'] : []),
        ...(heuristicsResult.isPredatory ? ['heuristics'] : []),
      ],
      details: {
        beallsCheck: false,
        doajCheck: doajResult,
        heuristicsCheck: heuristicsResult,
      },
    };
  }

  // Beall's List check (highest priority for predatory)
  if (beallsResult) {
    status = 'predatory';
    source = 'bealls_list';
    confidence = 0.9; // High confidence for Beall's List
    reasoning = 'Publisher is listed on Beall\'s List of predatory publishers';
    sources.push('bealls_list');
    if (publisher && isKnownLegitimate(publisher)) {
      status = 'unknown';
      source = 'combined';
      confidence = 0.5;
      conflict = true;
      reasoning = 'Conflicting information: the publisher is on Beall\'s List (predatory) and on the known legitimate publishers list. Manual review recommended.' + doajNote;
      sources.push('known_legitimate');
    } else if (doajResult.unavailable) {
      reasoning += `; DOAJ could not be checked (${doajResult.reason ?? 'unavailable'}).`;
    }
  }

  // DOAJ check (high priority for legitimate)
  if (doajResult.found) {
    if (status === 'predatory' || conflict) {
      // Conflict: in Beall's List but also in DOAJ
      // DOAJ is more current, so trust it more but flag as uncertain
      const alsoAllowlisted = sources.includes('known_legitimate');
      status = 'unknown';
      source = 'combined';
      confidence = 0.5;
      conflict = true;
      reasoning = alsoAllowlisted
        ? 'Conflicting information: the publisher is on Beall\'s List (predatory), and on the known legitimate publishers list and in DOAJ (legitimate). Manual review recommended.'
        : 'Conflicting information: found in both Beall\'s List (predatory) and DOAJ (legitimate). Manual review recommended.';
      sources.push('doaj');
    } else {
      status = 'legitimate';
      source = 'doaj';
      confidence = 0.85;
      reasoning = 'Journal is indexed in DOAJ (Directory of Open Access Journals)';
      sources.push('doaj');
    }
  }

  // Heuristics check
  if (heuristicsResult.isPredatory) {
    if (status === 'legitimate') {
      // Conflict: DOAJ says legitimate but heuristics say predatory
      confidence = Math.max(confidence * 0.8, 0.6); // Reduce confidence slightly
      reasoning += ' However, some predatory indicators were detected.';
      sources.push('heuristics');
    } else if (status === 'predatory') {
      // Reinforces predatory verdict
      confidence = Math.min(confidence + heuristicsResult.confidence * 0.1, 0.95);
      reasoning += ' Predatory indicators also detected in content.';
      sources.push('heuristics');
    } else if (conflict) {
      // Beall's and DOAJ disagree: the heuristics are one more piece of evidence, not a
      // verdict over both lists. Before 0.5.0 they overwrote the conflict with "predatory"
      // and the reasoning no longer named it (consult 2026-12-09).
      reasoning += ` Predatory indicators were also detected: ${heuristicsResult.indicators.join(', ')}.`;
      sources.push('heuristics');
    } else {
      // No other verdict, use heuristics
      status = 'predatory';
      source = 'heuristics';
      confidence = heuristicsResult.confidence;
      reasoning = `Predatory indicators detected: ${heuristicsResult.indicators.join(', ')}.${doajNote}`;
      sources.push('heuristics');
    }
  }

  // If still unknown, keep it unknown
  if (status === 'unknown' && sources.length === 0) {
    reasoning = doajResult.unavailable
      ? `Insufficient data to determine journal status. Not found in Beall's List; DOAJ could not be checked (${doajResult.reason ?? 'unavailable'}).`
      : 'Insufficient data to determine journal status. Not found in Beall\'s List or DOAJ.';
  }

  return {
    status,
    source,
    confidence,
    isPredatory: status === 'predatory',
    reasoning,
    sources,
    details: {
      beallsCheck: beallsResult,
      doajCheck: doajResult,
      heuristicsCheck: heuristicsResult,
    },
  };
}
