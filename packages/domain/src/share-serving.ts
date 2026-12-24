import type { ImageMIME } from './attachment-kind';
import { textAt } from './public-image/read-bytes';

// How the share host answers an attachment. The mime was detected from the bytes at upload, so it decides even for an
// image that was stored as a file (too large, or of unreadable size).

export type ShareServing = { readonly kind: 'clean'; readonly mime: ImageMIME } | { readonly kind: 'withhold' } | { readonly kind: 'asIs' };

/** Enough of the start for the brands of an ISO BMFF file. */
export const SHARE_HEAD_BYTES = 64;

/** HEIF and AVIF photos and QuickTime movies: attachments without a detected type of their own. */
const WITHHELD_BRANDS: ReadonlySet<string> = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1', 'msf1', 'avif', 'avis', 'qt  ']);

/** The major brand, then the compatible ones; four bytes of minor version stand between them. */
const brandsOf = (head: Uint8Array): readonly string[] => {
  if (textAt(head, 4, 4) !== 'ftyp') return [];
  const compatible = head.subarray(16, head[3]);
  return [textAt(head, 8, 4), ...Array.from({ length: Math.floor(compatible.length / 4) }, (_, index) => textAt(compatible, index * 4, 4))];
};

export const shareServingOf = (mime: string, head: Uint8Array): ShareServing => {
  switch (mime) {
    case 'image/jpeg':
    case 'image/png':
    case 'image/webp':
    case 'image/gif':
      return { kind: 'clean', mime };
    case 'video/quicktime':
      return { kind: 'withhold' };
    default:
      return brandsOf(head).some((brand) => WITHHELD_BRANDS.has(brand)) ? { kind: 'withhold' } : { kind: 'asIs' };
  }
};
