/** The SessionStart hook's hard stop, counted from the hook process's start. */
export const SESSION_START_STOP_MS = 8000;
/** A later recall call (another page of mentions) starts only while more than this is left. */
export const RECALL_PAGE_MIN_LEFT_MS = 3500;
/** One call (a refresh, a Portal session open or reopen, the tool call) gets at least this. */
export const RECALL_MIN_MS = 1000;
/** Kept back from a call's deadline to print the recall before the stop. */
export const STOP_MARGIN_MS = 500;

const stopAt = (startedAt: number): number => startedAt + SESSION_START_STOP_MS;

/** A recall call's deadline: what the SessionStart has left, less the margin, at least RECALL_MIN_MS. */
export const recallTimeoutMS = (startedAt: number, now: number): number => Math.max(RECALL_MIN_MS, stopAt(startedAt) - STOP_MARGIN_MS - now);

export const canPageAt = (startedAt: number, now: number): boolean => now + RECALL_PAGE_MIN_LEFT_MS < stopAt(startedAt);
