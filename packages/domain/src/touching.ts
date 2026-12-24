type Stretch = { readonly start: number; readonly end: number };

/** The index of the first stretch that ends after `at`. */
const firstEndingAfter = (stretches: readonly Stretch[], at: number): number => {
  let low = 0;
  let high = stretches.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if ((stretches[middle]?.end ?? 0) > at) high = middle;
    else low = middle + 1;
  }
  return low;
};

/** The stretches with a byte in [from, to); all of them are in order and apart from each other. */
export const touching = <T extends Stretch>(stretches: readonly T[], from: number, to: number): readonly T[] =>
  stretches.slice(firstEndingAfter(stretches, from), firstEndingAfter(stretches, to) + 1).filter(({ start }) => start < to);
