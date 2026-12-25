import type { Need, Scan } from '../byte-scan';
import { bytes, copy, layoutOf } from './layout';
import type { Layout, Piece, PieceScan } from './layout';
import { orientationChunk, orientationOf } from './orientation';
import { textAt, viewOf } from './read-bytes';

const SIGNATURE_BYTES = 8;
/** Length, type and CRC. */
const FRAME_BYTES = 12;
/** The most of an EXIF that is read; a JPEG segment holds a little less. */
const EXIF_BYTES = 65_536;

/** Pixels, colour, density and animation. Text, time and private chunks are not here, nor EXIF, of which only the orientation goes out. */
const KEPT: ReadonlySet<string> = new Set('IHDR PLTE IDAT IEND tRNS gAMA cHRM sRGB iCCP cICP mDCV cLLI sBIT bKGD pHYs acTL fcTL fdAT'.split(' '));

const orientationPieces = function* (at: number, length: number): Generator<Need | Piece, void, Uint8Array> {
  const read = Math.min(length, EXIF_BYTES);
  const orientation = orientationOf((yield { at, length: read }).subarray(0, read));
  if (orientation !== undefined) yield bytes(orientationChunk(orientation));
};

const piecesOf = function* (size: number): PieceScan {
  yield copy(0, SIGNATURE_BYTES);
  let at = SIGNATURE_BYTES;
  // Browsers turn the image by the first eXIf, and only when it comes before the pixels.
  let isTurnKnown = false;
  while (at + FRAME_BYTES <= size) {
    const head = yield { at, length: 8 };
    const type = textAt(head, 4, 4);
    const end = at + FRAME_BYTES + viewOf(head).getUint32(0);
    if (end > size) return false;
    if (KEPT.has(type)) yield copy(at, end);
    if (type === 'eXIf' && !isTurnKnown) yield* orientationPieces(at + 8, end - at - FRAME_BYTES);
    isTurnKnown = isTurnKnown || type === 'eXIf' || type === 'IDAT';
    if (type === 'IEND') return true;
    at = end;
  }
  return false;
};

export const pngLayout = (size: number): Scan<Layout | undefined> => layoutOf(piecesOf(size));
