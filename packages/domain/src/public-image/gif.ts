import { assemble } from './assemble';
import type { Pieces } from './assemble';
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
const afterSubBlocks = (bytes: Uint8Array, from: number): number | undefined => {
  let at = from;
  let length = bytes[at];
  while (length !== undefined) {
    at = at + 1 + length;
    if (length === 0) return at;
    length = bytes[at];
  }
  return undefined;
};

const isKeptExtension = (bytes: Uint8Array, at: number): boolean => {
  switch (bytes[at + 1]) {
    case GRAPHIC_CONTROL:
      return true;
    case APPLICATION:
      return LOOPS.has(textAt(bytes, at + 3, 11));
    default:
      return false;
  }
};

const blockEnd = (bytes: Uint8Array, at: number): number | undefined => {
  switch (bytes[at]) {
    case EXTENSION:
      return afterSubBlocks(bytes, at + 2);
    case IMAGE:
      // One byte of LZW code size stands between the colour table and the data.
      return afterSubBlocks(bytes, at + DESCRIPTOR_BYTES + tableBytes(bytes[at + 9] ?? 0) + 1);
    default:
      return undefined;
  }
};

const piecesOf = function* (bytes: Uint8Array): Pieces {
  const start = SCREEN_BYTES + tableBytes(bytes[10] ?? 0);
  if (start > bytes.length) return false;
  yield bytes.subarray(0, start);
  let at = start;
  while (at < bytes.length) {
    if (bytes[at] === TRAILER) {
      yield bytes.subarray(at, at + 1);
      return true;
    }
    const end = blockEnd(bytes, at);
    if (end === undefined) return false;
    if (bytes[at] === IMAGE || isKeptExtension(bytes, at)) yield bytes.subarray(at, end);
    at = end;
  }
  // Some writers leave out the trailer.
  return true;
};

export const publicGIF = (bytes: Uint8Array): Uint8Array<ArrayBuffer> | undefined => assemble(piecesOf, bytes);
