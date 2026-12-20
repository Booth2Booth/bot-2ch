// Where the reader is in a thread, as a post number: the last post whose top is above the viewport's bottom edge.

/** The read so far, kept within 0..total (a post may arrive past the count the page last saw). */
export const readingValue = (no: number, total: number): number => Math.min(Math.max(no, 0), total);

/** The last item, in layout order, whose top is above `limit`; -1 when none is. */
export const lastVisibleIndex = (tops: readonly number[], limit: number): number => tops.findLastIndex((top) => top < limit);

/** The post number at `index` or the nearest one before it; gap markers (no number) are skipped, 0 when none. */
export const postNoAt = (index: number, nos: readonly (number | undefined)[]): number => nos.slice(0, index + 1).findLast((no) => no !== undefined) ?? 0;
