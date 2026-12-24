import type { Scan } from '../byte-scan';
import { copy, layoutOf } from './layout';
import type { Layout, PieceScan } from './layout';
import { textAt } from './read-bytes';

const SCREEN_BYTES = 13;
const DESCRIPTOR_BYTES = 10;
const EXTENSION = 0x21;
const IMAGE = 0x2c;
const TRAILER = 0x3b;
const GRAPHIC_CONTROL = 0xf9;
const APPLICATION = 0xff;
/** Loop counts; every other application extension (XMP among them) is dropped. */
const LOOPS: ReadonlySet<string> = new Set(['NETSCAPE2.0', 'ANIMEXTS1.0']);

/** Bytes of the colour table a packed field announces. */
const tableBytes = (packed: number): number => ((packed & 0x80) === 0 ? 0 : 3 * 2 ** ((packed & 0x07) + 1));

/** The position after a run of length-prefixed blocks and its empty terminator; undefined when the data ends first. */
const afterSubBlocks = function* (from: number, size: number): Scan<number | undefined> {
  let at = from;
  while (at < size) {
    const window = yield { at, length: 1 };
    let index = 0;
    while (index < window.length) {
      const length = window[index] ?? 0;
      index = index + 1 + length;
      if (length === 0) return at + index;
    }
    at = at + index;
  }
  return undefined;
};

/** Introducer, label, the length of an application's name and the name. */
const EXTENSION_HEAD_BYTES = 14;

const isKeptExtension = (head: Uint8Array): boolean => {
  switch (head[1]) {
    case GRAPHIC_CONTROL:
      return true;
    case APPLICATION:
      return LOOPS.has(textAt(head, 3, 11));
    default:
      return false;
  }
};

const blockEnd = function* (head: Uint8Array, at: number, size: number): Scan<number | undefined> {
  switch (head[0]) {
    case EXTENSION:
      return yield* afterSubBlocks(at + 2, size);
    case IMAGE:
      // One byte of LZW code size stands between the colour table and the data.
      return yield* afterSubBlocks(at + DESCRIPTOR_BYTES + tableBytes(head[9] ?? 0) + 1, size);
    default:
      return undefined;
  }
};

const headerEnd = function* (): Scan<number> {
  const screen = yield { at: 0, length: SCREEN_BYTES };
  return SCREEN_BYTES + tableBytes(screen[10] ?? 0);
};

const piecesOf = function* (size: number): PieceScan {
  const start = yield* headerEnd();
  if (start > size) return false;
  yield copy(0, start);
  let at = start;
  while (at < size) {
    const head = yield { at, length: EXTENSION_HEAD_BYTES };
    if (head[0] === TRAILER) {
      yield copy(at, at + 1);
      return true;
    }
    const isKept = head[0] === IMAGE || isKeptExtension(head);
    const end = yield* blockEnd(head, at, size);
    if (end === undefined) return false;
    if (isKept) yield copy(at, end);
    at = end;
  }
  // Some writers leave out the trailer.
  return true;
};

export const gifLayout = (size: number): Scan<Layout | undefined> => layoutOf(piecesOf(size));
