import { describe, expect, it } from 'vitest';
import { ascii, join, MARK, PNG_SIGNATURE, pngChunk, tiff } from './image.fixture';
import { cleanWith } from './clean-with.fixture';
import { orientationChunk } from './orientation';
import { pngLayout } from './png';

const IHDR = pngChunk('IHDR', [0, 0, 0, 4, 0, 0, 0, 3, 8, 2, 0, 0, 0]);
const IDAT = pngChunk('IDAT', [1, 2, 3]);
const IEND = pngChunk('IEND', []);
const PLAIN = join(PNG_SIGNATURE, IHDR, IDAT, IEND);

const publicPNG = cleanWith(pngLayout);

describe('pngLayout', () => {
  it.each(['PLTE', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'mDCV', 'cLLI', 'sBIT', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT'])('keeps %s', (type) => {
    const image = join(PNG_SIGNATURE, IHDR, pngChunk(type, [7]), IDAT, IEND);

    expect(publicPNG(image)).toEqual(image);
  });

  it.each(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME', 'prVt'])('drops %s', (type) => {
    expect(publicPNG(join(PNG_SIGNATURE, IHDR, pngChunk(type, ascii(MARK)), IDAT, IEND))).toEqual(PLAIN);
  });

  // Measured in Chromium and WebKit: only the first eXIf, and only before the pixels, turns the image.
  describe('with an orientation', () => {
    const exif = (orientation: number) => pngChunk('eXIf', tiff('MM', [{ tag: 0x0112, value: orientation }]));

    it('keeps a turned image turned, with nothing else of its EXIF', () => {
      expect(publicPNG(join(PNG_SIGNATURE, IHDR, exif(6), IDAT, IEND), 64)).toEqual(join(PNG_SIGNATURE, IHDR, orientationChunk(6), IDAT, IEND));
      expect(publicPNG(join(PNG_SIGNATURE, IHDR, exif(6), exif(3), IDAT, IEND))).toEqual(join(PNG_SIGNATURE, IHDR, orientationChunk(6), IDAT, IEND));
    });

    it.each([
      ['an upright image', [exif(1), IDAT]],
      ['a chunk that is not EXIF', [pngChunk('prVt', tiff('MM', [{ tag: 0x0112, value: 6 }])), IDAT]],
      ['a second one', [exif(1), exif(6), IDAT]],
      ['one after the pixels', [IDAT, exif(6)]],
      ['a tag past the end of its chunk', [pngChunk('eXIf', tiff('MM', [{ tag: 0x0112, value: 6 }]).subarray(0, 12)), IDAT]],
    ])('drops it from %s', (_name, chunks) => {
      expect(publicPNG(join(PNG_SIGNATURE, IHDR, ...chunks, IEND), 64)).toEqual(PLAIN);
    });

    it('reads no more of a huge EXIF than a JPEG can hold', () => {
      const image = join(PNG_SIGNATURE, IHDR, pngChunk('eXIf', new Uint8Array(70_000)), IDAT, IEND);
      const scan = pngLayout(image.length);
      const lengths = new Set<number>();
      let step = scan.next(new Uint8Array());
      while (step.done !== true) {
        const { at, length } = step.value;
        lengths.add(length);
        step = scan.next(image.subarray(at, at + length));
      }

      expect(Math.max(...lengths)).toBe(65_536);
    });
  });

  it('drops what follows the end chunk', () => {
    expect(publicPNG(join(PLAIN, ascii(MARK), pngChunk('IDAT', [1])))).toEqual(PLAIN);
  });

  it.each([
    ['no end chunk', join(PNG_SIGNATURE, IHDR, IDAT)],
    ['a chunk past the end', join(PNG_SIGNATURE, IHDR, IDAT.subarray(0, IDAT.length - 1))],
    ['an end chunk past the end', join(PNG_SIGNATURE, IHDR, IDAT, [0, 0, 0, 1], IEND.subarray(4))],
    ['a cut chunk header', join(PNG_SIGNATURE, IHDR, IDAT, IEND.subarray(0, 11))],
  ])('refuses %s', (_name, image) => {
    expect(publicPNG(image)).toBeUndefined();
  });

  it('reads a view into a larger buffer', () => {
    expect(publicPNG(join([9, 9, 9], PLAIN).subarray(3))).toEqual(PLAIN);
  });
});
