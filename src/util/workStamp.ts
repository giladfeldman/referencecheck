/** A notice date that is really the work's own publication stamp (v0.11.0, d-1b1787). */
import { formatDateParts } from './normalize.js';

/** The work's own dates (`published`, `published-online`, `published-print`, `issued`) as `YYYY[-MM[-DD]]`. */
export function workDays(message: Record<string, any>): string[] {
  return (['published', 'published-online', 'published-print', 'issued'] as const)
    .map((f) => formatDateParts(message?.[f]?.['date-parts']?.[0]))
    .filter((d): d is string => !!d);
}

/**
 * Is a notice day one of the work's own dates? The same day as a day-precise date, day 1 of a
 * month-only date, or January 1 of a year-only date: the rule the retraction check applies to
 * entries that name a notice of their own (d-1b1787); used for correction (replyDate) and
 * expression-of-concern (dateIssued) dates. A day inside a month-only date is kept:
 * 10.1128/aac.05633-11 (issued 2012-02) has its correction posted online on 2012-02-14.
 */
export function isWorkStamp(day: string, ownDates: string[]): boolean {
  if (day.length !== 10) return false;
  return ownDates.some((w) => (w.length === 10 ? w === day : w.length === 7 ? `${w}-01` === day : `${w}-01-01` === day));
}
