// Where the reader is in a thread, as a post number: the last post whose top is above the viewport's bottom edge.

/** The read so far, kept within 0..total (a post may arrive past the count the page last saw). */
export const readingValue = (no: number, total: number): number => Math.min(Math.max(no, 0), total);

/** The last of `count` items in layout order whose top is above `limit`; -1 when none is (bisects). */
export const lastVisibleIndex = (count: number, topOf: (index: number) => number, limit: number): number => {
  const search = (low: number, high: number): number => {
    if (low >= high) return low;
    const middle = Math.floor((low + high) / 2);
    return topOf(middle) < limit ? search(middle + 1, high) : search(low, middle);
  };
  return search(0, count) - 1;
};

/** The post number at `index` or the nearest one before it; gap markers (no number) are skipped, 0 when none. */
export const postNoAt = (index: number, noOf: (index: number) => number | undefined): number => {
  if (index < 0) return 0;
  return noOf(index) ?? postNoAt(index - 1, noOf);
};
