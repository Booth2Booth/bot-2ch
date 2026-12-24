import { zeros } from '../byte-patch';
import type { Patch } from '../byte-patch';
import type { Scan } from '../byte-scan';
import type { PatchScan } from '../patch-scan';
import { textAt, viewOf } from '../public-image/read-bytes';

// The boxes of an MP4 (ISO BMFF): a size, a type of four letters, then the body. A box of boxes is walked by its rules.

export type Box = {
  readonly type: string;
  readonly start: number;
  readonly body: number;
  readonly end: number;
  /** The 64-bit size between the type and the body, when there is one. */
  readonly largeSize: Uint8Array;
};

const HEADER_BYTES = 8;
const LARGE_HEADER_BYTES = 16;
const NONE = new Uint8Array(0);
const FREE = Uint8Array.from('free', (char) => char.charCodeAt(0));

/** The box at `at`, which must end by `limit`; undefined when it does not. Size 0 is a box that runs to the end of the file. */
export const boxAt = function* (at: number, limit: number): Scan<Box | undefined> {
  if (at + HEADER_BYTES > limit) return undefined;
  const header = yield { at, length: LARGE_HEADER_BYTES };
  const view = viewOf(header);
  const type = textAt(header, 4, 4);
  const size = view.getUint32(0);
  if (size === 0) return { type, start: at, body: at + HEADER_BYTES, end: limit, largeSize: NONE };
  if (size !== 1) return size < HEADER_BYTES || at + size > limit ? undefined : { type, start: at, body: at + HEADER_BYTES, end: at + size, largeSize: NONE };
  if (header.length < LARGE_HEADER_BYTES) return undefined;
  const large = view.getUint32(8) * 2 ** 32 + view.getUint32(12);
  return large < LARGE_HEADER_BYTES || at + large > limit ? undefined : { type, start: at, body: at + LARGE_HEADER_BYTES, end: at + large, largeSize: header.slice(8, LARGE_HEADER_BYTES) };
};

/** The box as free space of the same size. */
export const free = ({ start, end, largeSize }: Box): Patch => ({ start: start + 4, end, lead: Uint8Array.from([...FREE, ...largeSize]) });

export type Visit = (box: Box) => PatchScan;

/** What to do with a box of each type. */
export type Rules = (type: string) => Visit;

// oxlint-disable-next-line require-yield -- nothing to ask or to overwrite
export const keep: Visit = function* () {
  return true;
};

const freeing: Visit = function* (box) {
  yield free(box);
  return true;
};

/** The types that stay, each with its own visit; any other box is freed. */
export const only = (entries: Readonly<Record<string, Visit>>): Rules => {
  const visits = new Map(Object.entries(entries));
  return (type) => visits.get(type) ?? freeing;
};

/** The types that stay as they are; any other box is freed. */
export const onlyPlain = (...types: readonly string[]): Rules => only(Object.fromEntries(types.map((type) => [type, keep])));

/** The boxes of [from, to), each by its rule. */
export const walk = function* (rules: Rules, from: number, to: number): PatchScan {
  let at = from;
  while (to - at >= HEADER_BYTES) {
    const box = yield* boxAt(at, to);
    if (box === undefined) return false;
    const understood = yield* rules(box.type)(box);
    if (!understood) return false;
    at = box.end;
  }
  // Too short for a box: nothing, padding, or a terminator. A start behind the end makes a patch that collectPatches refuses.
  yield zeros(at, to);
  return true;
};

/** A box of boxes, which start `skipped` bytes into its body. */
export const inside =
  (rules: Rules, skipped = 0): Visit =>
  (box) =>
    walk(rules, box.body + skipped, box.end);

/** The first box of type `path[0]` in [from, to), then of `path[1]` in it, and so on. */
export const boxIn = function* (path: readonly string[], from: number, to: number): Scan<Box | undefined> {
  const [wanted, ...rest] = path;
  let box = yield* boxAt(from, to);
  while (box !== undefined && box.type !== wanted) box = yield* boxAt(box.end, to);
  return box === undefined || rest.length === 0 ? box : yield* boxIn(rest, box.body, box.end);
};
