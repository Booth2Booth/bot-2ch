import { assemble } from './assemble';
import type { Pieces } from './assemble';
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

const keptOf = (marker: number, segment: Uint8Array): Uint8Array | undefined => {
  if (isCoding(marker) || isRendering(marker, segment)) return segment;
  if (marker !== APP1 || !startsWith(segment, EXIF)) return undefined;
  const orientation = orientationOf(segment.subarray(PAYLOAD + EXIF.length));
  return orientation === undefined ? undefined : orientationSegment(orientation);
};

const isRestart = (marker: number): boolean => marker >= 0xd0 && marker <= 0xd7;

/** Where the entropy-coded data after a scan header ends: the next marker, or the end of a cut image. */
const scanEnd = (bytes: Uint8Array, from: number): number => {
  let at = bytes.indexOf(0xff, from);
  while (at >= 0) {
    const next = bytes[at + 1];
    if (next === undefined) return bytes.length;
    if (next !== 0x00 && next !== 0xff && !isRestart(next)) return at;
    at = bytes.indexOf(0xff, next === 0xff ? at + 1 : at + 2);
  }
  return bytes.length;
};

const segmentEnd = (bytes: Uint8Array, at: number): number | undefined => {
  if (at + PAYLOAD > bytes.length) return undefined;
  const length = viewOf(bytes).getUint16(at + 2);
  const end = at + 2 + length;
  return length < 2 || end > bytes.length ? undefined : end;
};

/** The parts to keep of one segment and of the scan data after it; returns where the next marker is. */
const segmentPieces = function* (bytes: Uint8Array, at: number, end: number): Generator<Uint8Array, number> {
  const marker = bytes[at + 1] ?? 0;
  const kept = keptOf(marker, bytes.subarray(at, end));
  if (kept !== undefined) yield kept;
  if (marker !== SOS) return end;
  const next = scanEnd(bytes, end);
  yield bytes.subarray(end, next);
  return next;
};

const piecesOf = function* (bytes: Uint8Array): Pieces {
  yield bytes.subarray(0, 2);
  let at = 2;
  while (bytes[at] === 0xff) {
    const marker = bytes[at + 1] ?? 0;
    if (marker === EOI) {
      // What follows the end marker (a second image, a motion photo) is dropped.
      yield bytes.subarray(at, at + 2);
      return true;
    }
    const end = marker === 0xff ? at + 1 : segmentEnd(bytes, at);
    if (end === undefined) return false;
    at = yield* segmentPieces(bytes, at, end);
    if (marker === SOS && at === bytes.length) return true;
  }
  return false;
};

export const publicJPEG = (bytes: Uint8Array): Uint8Array<ArrayBuffer> | undefined => assemble(piecesOf, bytes);
