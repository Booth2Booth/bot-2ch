import type { Need, Scan } from '../byte-scan';
import { bytes, copy, layoutOf } from './layout';
import type { Layout, Piece, PieceScan } from './layout';
import { orientationOf, orientationSegment } from './orientation';
import { textAt, viewOf } from './read-bytes';

const EOI = 0xd9;
const SOS = 0xda;
const APP1 = 0xe1;
/** Marker and length come before the payload. */
const PAYLOAD = 4;
const EXIF = 'Exif\0\0';
/** JFIF without its optional thumbnail. */
const PLAIN_JFIF_BYTES = 18;

/** What a decoder needs: frames, tables and scans (0xC0 to 0xCF, 0xDA to 0xDF). */
const isCoding = (marker: number): boolean => (marker >= 0xc0 && marker <= 0xcf) || (marker >= SOS && marker <= 0xdf);

const startsWith = (segment: Uint8Array, text: string): boolean => textAt(segment, PAYLOAD, text.length) === text;

/** The application segments that change how the pixels look: density, colour profile, colour transform. */
const isRendering = (marker: number, segment: Uint8Array): boolean => {
  switch (marker) {
    case 0xe0:
      return startsWith(segment, 'JFIF\0') && segment.length === PLAIN_JFIF_BYTES;
    case 0xe2:
      return startsWith(segment, 'ICC_PROFILE\0');
    case 0xee:
      return startsWith(segment, 'Adobe');
    default:
      return false;
  }
};

type KeptOf = (marker: number, segment: Uint8Array, at: number) => readonly Piece[];

/** What to send for each segment of one image. Of several orientations only the first goes out: browsers turn the image by that one. */
const createKeptOf = (): KeptOf => {
  let isTurned = false;
  return (marker, segment, at) => {
    if (isCoding(marker) || isRendering(marker, segment)) return [copy(at, at + segment.length)];
    if (isTurned || marker !== APP1 || !startsWith(segment, EXIF)) return [];
    const orientation = orientationOf(segment.subarray(PAYLOAD + EXIF.length));
    isTurned = orientation !== undefined;
    return orientation === undefined ? [] : [bytes(orientationSegment(orientation))];
  };
};

const isRestart = (marker: number): boolean => marker >= 0xd0 && marker <= 0xd7;

/** The index of the first marker that ends entropy-coded data; -1 without one, or when the byte after it is not here yet. */
const markerIn = (window: Uint8Array): number => {
  let at = window.indexOf(0xff);
  while (at >= 0) {
    const next = window[at + 1] ?? 0x00;
    if (next !== 0x00 && next !== 0xff && !isRestart(next)) return at;
    at = window.indexOf(0xff, at + 1);
  }
  return -1;
};

/** Where the entropy-coded data after a scan header ends: the next marker, or the end of a cut image. */
const scanEnd = function* (from: number, size: number): Scan<number> {
  let at = from;
  while (at + 1 < size) {
    const window = yield { at, length: 2 };
    const marker = markerIn(window);
    if (marker >= 0) return at + marker;
    // Only a last 0xFF, the first half of a marker, is asked for again: overlapping reads would copy the whole image.
    at = at + window.length - (window.at(-1) === 0xff ? 1 : 0);
  }
  return size;
};

const segmentEnd = (head: Uint8Array, at: number, size: number): number | undefined => {
  if (head.length < PAYLOAD) return undefined;
  const length = viewOf(head).getUint16(2);
  const end = at + 2 + length;
  return length < 2 || end > size ? undefined : end;
};

/** The pieces of the segment at `at` and of the scan data after it; returns where the next marker is. */
const segmentPieces = function* (keptOf: KeptOf, head: Uint8Array, at: number, size: number): Generator<Need | Piece, number | undefined, Uint8Array> {
  const marker = head[1] ?? 0;
  // Fill bytes may stand before a marker.
  if (marker === 0xff) return at + 1;
  const end = segmentEnd(head, at, size);
  if (end === undefined) return undefined;
  yield* keptOf(marker, (yield { at, length: end - at }).subarray(0, end - at), at);
  if (marker !== SOS) return end;
  const next = yield* scanEnd(end, size);
  yield copy(end, next);
  return next;
};

const piecesOf = function* (size: number): PieceScan {
  const keptOf = createKeptOf();
  yield copy(0, Math.min(2, size));
  let at = 2;
  while (at < size) {
    const head = yield { at, length: PAYLOAD };
    if (head[0] !== 0xff) return false;
    if (head[1] === EOI) {
      // What follows the end marker (a second image, a motion photo) is dropped.
      yield copy(at, at + 2);
      return true;
    }
    const next = yield* segmentPieces(keptOf, head, at, size);
    if (next === undefined) return false;
    // A scan that runs to the end of the file: some writers leave out the end marker.
    if (head[1] === SOS && next === size) return true;
    at = next;
  }
  return false;
};

export const jpegLayout = (size: number): Scan<Layout | undefined> => layoutOf(piecesOf(size));
