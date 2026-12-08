export {
  checkReferenceForPreprint,
  checkReferenceForPreprintDetailed,
  detectKnownPreprintFromDoi,
  detectKnownPreprintFromText,
  getSummaryData as getPreprintSummary,
} from './preprintDetectionService.js';
export type { PreprintIssue, PreprintReferenceResult } from './preprintDetectionService.js';
