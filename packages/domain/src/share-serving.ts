import type { ImageMIME } from './attachment-kind';
import { textAt, viewOf } from './public-image/read-bytes';

// How the share host answers an attachment. The mime was detected from the bytes at upload, so it decides even for an
// image that was stored as a file (too large, or of unreadable size).

/** `clean`: an image rebuilt from its parts. `blank`: a movie of the same length with everything but its playback overwritten. */
export type ShareServing =
  | { readonly kind: 'clean'; readonly mime: ImageMIME }
  | { readonly kind: 'blank'; readonly container: 'mp4' | 'webm' }
  | { readonly kind: 'withhold' }
  | { readonly kind: 'asIs' };

/** Enough of the start for the brands of an ISO BMFF file. */
export const SHARE_HEAD_BYTES = 64;

/** HEIF, AVIF and Canon raw photos and QuickTime movies: attachments without a detected type of their own. */
const WITHHELD_BRANDS: ReadonlySet<string> = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1', 'msf1', 'avif', 'avis', 'crx ', 'qt  ']);

/** Movie boxes where a size stands before the name: at the start, or behind other bytes when it begins with a zero (written ␀). */
const MOVIE_BOX = /(?:^\p{Cc}|␀)[^]{3}(?:ftyp|styp|moov|moof|mdat|mfra|sidx|meta|wide|free|skip|pnot|uuid)/u;

/** The name of a box: four printable characters, or three behind the copyright sign of QuickTime. */
const BOX_NAME = /[ -~\xa9][ -~]{3}/;

/** The fields of the header that name the format, or the version it takes to read it, wherever they stand. */
const EBML_FORMAT = /\x42\x82[^](?:webm|matroska)|\x42\xf7\x81/;

const EBML_MAGIC: readonly number[] = [0x1a, 0x45, 0xdf, 0xa3];

const FTYP: readonly number[] = Array.from('ftyp', (char) => char.charCodeAt(0));

/** Whether the bytes stand at the start of `head` with at most one of them damaged. */
const isAlmost = (head: Uint8Array, bytes: readonly number[]): boolean => bytes.filter((byte, index) => head[index] !== byte).length <= 1;

/** The parts of a WebM behind its header, as text of one character a byte. */
const SEGMENT = String.fromCharCode(0x18, 0x53, 0x80, 0x67);
const CLUSTER = String.fromCharCode(0x1f, 0x43, 0xb6, 0x75);

/** A Segment behind a header that nothing here knows, or a Cluster without one. */
const hasEBMLPart = (text: string): boolean => text.includes(SEGMENT) || text.startsWith(CLUSTER);

/** The major brand, then the compatible ones; four bytes of minor version stand between them. */
const brandsOf = (head: Uint8Array): readonly string[] => {
  if (textAt(head, 4, 4) !== 'ftyp') return [];
  const compatible = head.subarray(16, viewOf(head).getUint32(0));
  return [textAt(head, 8, 4), ...Array.from({ length: Math.floor(compatible.length / 4) }, (_, index) => textAt(compatible, index * 4, 4))];
};

/** A name behind a size that fits the file (0: up to its end, 1: the size follows the name). */
const isBox = (head: Uint8Array, size: number): boolean => {
  if (!BOX_NAME.test(textAt(head, 4, 4))) return false;
  const boxSize = viewOf(head).getUint32(0);
  return boxSize < 2 || (boxSize >= 8 && boxSize <= size);
};

/** A movie that starts in a way nothing here can follow: an old or a damaged one, or a piece of a stream. */
const isBrokenMovie = (head: Uint8Array, size: number): boolean => {
  const text = textAt(head, 0, head.length).replaceAll('\0', '␀');
  return isBox(head, size) || MOVIE_BOX.test(text) || EBML_FORMAT.test(text) || hasEBMLPart(text) || isAlmost(head, EBML_MAGIC) || isAlmost(head.subarray(4), FTYP);
};

/** Phones and cameras use many brands, and every one of them can hold where it was recorded. */
const isMovie = (head: Uint8Array): boolean => textAt(head, 4, 4) === 'ftyp';

/** WebM and Matroska, whatever their header says. */
const isEBML = (head: Uint8Array): boolean => EBML_MAGIC.every((byte, index) => head[index] === byte);

/** A type that upload could not name is told by its first bytes. */
const undetectedServing = (head: Uint8Array, size: number): ShareServing => {
  if (brandsOf(head).some((brand) => WITHHELD_BRANDS.has(brand))) return { kind: 'withhold' };
  if (isEBML(head)) return { kind: 'blank', container: 'webm' };
  if (isMovie(head)) return { kind: 'blank', container: 'mp4' };
  return isBrokenMovie(head, size) ? { kind: 'withhold' } : { kind: 'asIs' };
};

/** Pictures and movies of a type that nothing here can clean. */
const isOtherMedia = (mime: string): boolean => mime.startsWith('image/') || mime.startsWith('video/');

/** `head`: the first SHARE_HEAD_BYTES of a file of `size` bytes, looked at only when upload could not name its type. */
export const shareServingOf = (mime: string, head: Uint8Array, size: number): ShareServing => {
  switch (mime) {
    case 'image/jpeg':
    case 'image/png':
    case 'image/webp':
    case 'image/gif':
      return { kind: 'clean', mime };
    case 'video/mp4':
      return { kind: 'blank', container: 'mp4' };
    case 'video/webm':
    case 'video/x-matroska':
      return { kind: 'blank', container: 'webm' };
    default:
      return isOtherMedia(mime) ? { kind: 'withhold' } : undetectedServing(head, size);
  }
};

/** Whether the type alone says that the share host sends no file of it. */
export const isNeverShared = (mime: string): boolean => shareServingOf(mime, new Uint8Array(0), 0).kind === 'withhold';
