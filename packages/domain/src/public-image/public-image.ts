import type { ImageMIME } from '../attachment-kind';
import { limited } from '../byte-scan';
import type { Scan } from '../byte-scan';
import { gifLayout } from './gif';
import { jpegLayout } from './jpeg';
import type { Layout } from './layout';
import { pngLayout } from './png';
import { webpLayout } from './webp';

/** One question per part of the image: a photo or an animation has thousands, and this many take well below a second. */
export const MAX_ASKED = 2 ** 20;

const layoutOf = (mime: ImageMIME, size: number): Scan<Layout | undefined> => {
  switch (mime) {
    case 'image/jpeg':
      return jpegLayout(size);
    case 'image/png':
      return pngLayout(size);
    case 'image/webp':
      return webpLayout(size);
    case 'image/gif':
      return gifLayout(size);
    default: {
      const _exhaustive: never = mime;
      return _exhaustive;
    }
  }
};

/** The image with only what it takes to draw it; undefined when it cannot be read to its end within the bounds. */
export const imageLayout = (mime: ImageMIME, size: number): Scan<Layout | undefined> => limited(layoutOf(mime, size), MAX_ASKED);
