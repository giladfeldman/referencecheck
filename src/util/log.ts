/**
 * The library's one logging channel.
 *
 * Before 0.5.0 the library wrote to `console` directly (14 calls in the Crossref client alone),
 * and a consumer had no way to silence or redirect it. Every message now goes through here.
 *
 * Defaults: `debug` is silent (it was `console.log` chatter on every DOI lookup); `warn` and
 * `error` go to `console.warn` / `console.error`, as before. `setLogger(null)` silences all
 * three; `setLogger({ ... })` replaces any of them (missing ones stay as they are).
 */
export interface ReferencecheckLogger {
  debug: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
}

const silent = (): void => {};

const DEFAULT_LOGGER: ReferencecheckLogger = {
  debug: silent,
  warn: (...args) => console.warn(...args),
  error: (...args) => console.error(...args),
};

let current: ReferencecheckLogger = { ...DEFAULT_LOGGER };

/**
 * Route the library's log output. `null` silences everything; an object replaces the
 * functions it names; `undefined` restores the defaults.
 */
export function setLogger(logger: Partial<ReferencecheckLogger> | null | undefined): void {
  if (logger === null) current = { debug: silent, warn: silent, error: silent };
  else if (logger === undefined) current = { ...DEFAULT_LOGGER };
  else current = { ...current, ...logger };
}

/** Internal: the library's call sites write through this. */
export const log: ReferencecheckLogger = {
  debug: (...args) => current.debug(...args),
  warn: (...args) => current.warn(...args),
  error: (...args) => current.error(...args),
};
