import { describe, expect, it } from 'vitest';
import { ascii, join, MARK, PNG_SIGNATURE, pngChunk } from './image.fixture';
import { cleanWith } from './clean-with.fixture';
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
