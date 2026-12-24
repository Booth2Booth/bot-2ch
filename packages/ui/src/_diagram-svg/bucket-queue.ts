type Cell = { readonly value: number; readonly next: Cell | undefined };

/** A priority queue for whole-number keys that mostly grow, as an A* search's do. */
export const createBucketQueue = () => {
  const buckets = new Map<number, Cell>();
  let lowest = Number.POSITIVE_INFINITY;
  let size = 0;

  const add = (key: number, value: number): void => {
    buckets.set(key, { value, next: buckets.get(key) });
    lowest = Math.min(lowest, key);
    size = size + 1;
  };

  /** The value with the lowest key, or `undefined` when empty. */
  const take = (): number | undefined => {
    if (size === 0) return undefined;
    while (!buckets.has(lowest)) lowest = lowest + 1;

    const cell = buckets.get(lowest);
    if (cell?.next === undefined) buckets.delete(lowest);
    else buckets.set(lowest, cell.next);
    size = size - 1;
    return cell?.value;
  };

  return { add, take };
};
