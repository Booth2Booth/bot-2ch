import { describe, expect, it } from 'vitest';
import { ascii, join, MARK, riffChunk, webp } from './image.fixture';
import { publicWebP } from './webp';

const PIXELS = riffChunk('VP8 ', [1, 2, 3, 4]);
const extended = (flags: number) => riffChunk('VP8X', [flags, 0, 0, 0, 3, 0, 0, 2, 0, 0]);

describe('publicWebP', () => {
  it.each(['VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF', 'ICCP'])('keeps %s', (type) => {
    const image = webp(extended(0x32), riffChunk(type, [7, 8]));

    expect(publicWebP(image)).toEqual(image);
  });

  it('drops the metadata chunks and the flags that announce them, and corrects the size', () => {
    const image = webp(extended(0x3e), PIXELS, riffChunk('EXIF', ascii(MARK)), riffChunk('XMP ', ascii(MARK)), riffChunk('priv', ascii(MARK)));

    expect(publicWebP(image)).toEqual(webp(extended(0x32), PIXELS));
  });

  it('drops what follows the declared size', () => {
    expect(publicWebP(join(webp(PIXELS), ascii(MARK)))).toEqual(webp(PIXELS));
  });

  it('steps over the padding of an odd chunk', () => {
    const image = webp(riffChunk('priv', [1, 2, 3]), riffChunk('ALPH', [5]), PIXELS);

    expect(publicWebP(image)).toEqual(webp(riffChunk('ALPH', [5]), PIXELS));
  });

  it('accepts a last odd chunk without its padding', () => {
    const image = join(ascii('RIFF'), [15, 0, 0, 0], ascii('WEBPVP8 '), [3, 0, 0, 0, 1, 2, 3]);

    expect(publicWebP(image)).toEqual(image);
  });

  it.each([
    ['nothing', new Uint8Array()],
    ['a header without its form type', join(ascii('RIFF'), [0, 0, 0, 0], ascii('WEB'))],
    ['a chunk header cut by the end of the file', webp(PIXELS, ascii('VP8'))],
    ['a cut header', webp(PIXELS).subarray(0, 11)],
    ['a declared size past the end', webp(PIXELS).subarray(0, webp(PIXELS).length - 1)],
    ['a chunk past the declared size', join(ascii('RIFF'), [16, 0, 0, 0], ascii('WEBPVP8 '), [5, 0, 0, 0, 1, 2, 3, 4], ascii(MARK))],
    ['a cut chunk header', join(ascii('RIFF'), [11, 0, 0, 0], ascii('WEBPVP8 '), [0, 0, 0, 0])],
    ['a VP8X of another size', webp(riffChunk('VP8X', [0x0c, 0]), PIXELS)],
  ])('refuses %s', (_name, image) => {
    expect(publicWebP(image)).toBeUndefined();
  });

  it('accepts an empty last chunk', () => {
    const image = webp(PIXELS, riffChunk('ALPH', []));

    expect(publicWebP(image)).toEqual(image);
  });

  it('keeps a header with no chunks', () => {
    expect(publicWebP(webp())).toEqual(webp());
  });

  it('reads a view into a larger buffer', () => {
    expect(publicWebP(join([9, 9, 9], webp(PIXELS)).subarray(3))).toEqual(webp(PIXELS));
  });
});
