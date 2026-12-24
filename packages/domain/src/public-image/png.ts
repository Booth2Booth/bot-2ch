import type { Scan } from '../byte-scan';
import { copy, layoutOf } from './layout';
import type { Layout, PieceScan } from './layout';
import { textAt, viewOf } from './read-bytes';

const SIGNATURE_BYTES = 8;
/** Length, type and CRC. */
const FRAME_BYTES = 12;

/** Pixels, colour, density and animation. Text, time, EXIF and private chunks are not here. */
const KEPT: ReadonlySet<string> = new Set('IHDR PLTE IDAT IEND tRNS gAMA cHRM sRGB iCCP cICP mDCV cLLI sBIT bKGD pHYs acTL fcTL fdAT'.split(' '));

const piecesOf = function* (size: number): PieceScan {
  yield copy(0, SIGNATURE_BYTES);
  let at = SIGNATURE_BYTES;
  while (at + FRAME_BYTES <= size) {
    const head = yield { at, length: 8 };
    const type = textAt(head, 4, 4);
    const end = at + FRAME_BYTES + viewOf(head).getUint32(0);
    if (end > size) return false;
    if (KEPT.has(type)) yield copy(at, end);
    if (type === 'IEND') return true;
    at = end;
  }
  return false;
};

export const pngLayout = (size: number): Scan<Layout | undefined> => layoutOf(piecesOf(size));
