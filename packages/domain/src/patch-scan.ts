import { isPatchable } from './byte-patch';
import type { Patch } from './byte-patch';
import type { Need, Scan } from './byte-scan';

/** Asks for bytes and yields what to overwrite as it finds it; returns whether the file was understood. */
export type PatchScan = Generator<Need | Patch, boolean, Uint8Array>;

const NONE = new Uint8Array(0);

/** Both as one, when zeros follow right behind `before`. */
const joined = (before: Patch | undefined, { start, end, lead }: Patch): Patch | undefined => (before !== undefined && before.end === start && lead.length === 0 ? { ...before, end } : undefined);

/** Collects patches in one pass, and refuses more than `most`, or one that ends before it starts. */
const createList = (most: number) => {
  const closed = new Set<Patch>();
  let last: Patch | undefined;

  const add = (patch: Patch): boolean => {
    if (patch.end <= patch.start) return patch.end === patch.start;
    const grown = joined(last, patch);
    if (grown === undefined && last !== undefined) closed.add(last);
    last = grown ?? patch;
    return closed.size < most;
  };

  const sorted = (): readonly Patch[] => [...closed, ...(last === undefined ? [] : [last])].toSorted((a, b) => a.start - b.start);

  return { add, sorted };
};

/** The patches of a file of `size` bytes in order; undefined past `most` of them, or when they do not fit the file. */
export const collectPatches = function* (scan: PatchScan, size: number, most: number): Scan<readonly Patch[] | undefined> {
  const list = createList(most);
  let step = scan.next(NONE);
  while (step.done !== true) {
    const found = step.value;
    if ('at' in found) {
      step = scan.next(yield found);
      continue;
    }
    if (!list.add(found)) return undefined;
    step = scan.next(NONE);
  }
  const patches = list.sorted();
  return step.value && isPatchable(patches, size) ? patches : undefined;
};
