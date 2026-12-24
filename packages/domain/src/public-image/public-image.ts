import type { ImageMIME } from '../attachment-kind';
import { publicGIF } from './gif';
import { publicJPEG } from './jpeg';
import { publicPNG } from './png';
import { publicWebP } from './webp';

/** The image with only what it takes to draw it; undefined when it cannot be read to its end. */
export const publicImage = (mime: ImageMIME, bytes: Uint8Array): Uint8Array<ArrayBuffer> | undefined => {
  switch (mime) {
    case 'image/jpeg':
      return publicJPEG(bytes);
    case 'image/png':
      return publicPNG(bytes);
    case 'image/webp':
      return publicWebP(bytes);
    case 'image/gif':
      return publicGIF(bytes);
    default: {
      const _exhaustive: never = mime;
      return _exhaustive;
    }
  }
};
