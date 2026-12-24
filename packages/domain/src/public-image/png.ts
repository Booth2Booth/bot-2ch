import { assemble } from './assemble';
import type { Pieces } from './assemble';
import { textAt, viewOf } from './read-bytes';

const SIGNATURE_BYTES = 8;
/** Length, type and CRC. */
const FRAME_BYTES = 12;

/** Pixels, colour, density and animation. Text, time, EXIF and private chunks are not here. */
const KEPT: ReadonlySet<string> = new Set('IHDR PLTE IDAT IEND tRNS gAMA cHRM sRGB iCCP cICP mDCV cLLI sBIT bKGD pHYs acTL fcTL fdAT'.split(' '));

const piecesOf = function* (bytes: Uint8Array): Pieces {
  const view = viewOf(bytes);
  yield bytes.subarray(0, SIGNATURE_BYTES);
  let at = SIGNATURE_BYTES;
  while (at + FRAME_BYTES <= bytes.length) {
    const type = textAt(bytes, at + 4, 4);
    const end = at + FRAME_BYTES + view.getUint32(at);
    if (end > bytes.length) return false;
    if (KEPT.has(type)) yield bytes.subarray(at, end);
    if (type === 'IEND') return true;
    at = end;
  }
  return false;
};

export const publicPNG = (bytes: Uint8Array): Uint8Array<ArrayBuffer> | undefined => assemble(piecesOf, bytes);
