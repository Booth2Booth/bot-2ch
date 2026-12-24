import { describe, expect, it } from 'vitest';
import { ascii, join, MARK, riffChunk, webp } from './image.fixture';
import { scanBytes } from '../byte-scan.fixture';
import { MAX_PARTS } from './layout';
import { cleanWith } from './clean-with.fixture';
import { webpLayout } from './webp';

const PIXELS = riffChunk('VP8 ', [1, 2, 3, 4]);
const FRAME_HEADER = [0, 0, 0, 0, 0, 0, 3, 0, 0, 2, 0, 0, 100, 0, 0, 2];
const frame = (...chunks: readonly Uint8Array[]) => riffChunk('ANMF', join(FRAME_HEADER, ...chunks));
const extended = (flags: number) => riffChunk('VP8X', [flags, 0, 0, 0, 3, 0, 0, 2, 0, 0]);

const publicWebP = cleanWith(webpLayout);

describe('webpLayout', () => {
  it.each(['VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ICCP'])('keeps %s', (type) => {
    const image = webp(extended(0x32), riffChunk(type, [7, 8]));

    expect(publicWebP(image)).toEqual(image);
  });

  it('drops the metadata chunks and the flags that announce them, and corrects the size', () => {
    const image = webp(extended(0x3e), PIXELS, riffChunk('EXIF', ascii(MARK)), riffChunk('XMP ', ascii(MARK)), riffChunk('priv', ascii(MARK)));

    expect(publicWebP(image)).toEqual(webp(extended(0x32), PIXELS));
  });

  it('keeps the frames of an animation, without what else stands in them', () => {
    const image = webp(extended(0x3e), frame(riffChunk('EXIF', ascii(MARK)), riffChunk('ALPH', [5]), PIXELS, riffChunk('XMP ', ascii(MARK)), riffChunk('priv', [1])), frame(riffChunk('VP8L', [6])));

    expect(publicWebP(image)).toEqual(webp(extended(0x32), frame(riffChunk('ALPH', [5]), PIXELS), frame(riffChunk('VP8L', [6]))));
  });

  it('pads a frame whose last chunk lacks its padding', () => {
    const unpadded = riffChunk('ANMF', [...FRAME_HEADER, ...ascii('VP8L'), 1, 0, 0, 0, 6]);

    expect(publicWebP(webp(unpadded, frame()))).toEqual(webp(unpadded, frame()));
  });

  it('adds the padding that the last frame of the file lacks', () => {
    const odd = [...FRAME_HEADER, ...ascii('VP8L'), 1, 0, 0, 0, 6];
    const unpadded = join(ascii('RIFF'), [4 + 8 + odd.length, 0, 0, 0], ascii('WEBPANMF'), [odd.length, 0, 0, 0], odd);

    expect(publicWebP(unpadded)).toEqual(webp(riffChunk('ANMF', odd)));
  });

  it('sends an image with nothing to drop as one part behind its size', () => {
    const image = webp(PIXELS);

    expect(scanBytes(webpLayout(image.length), image)?.kept.map(({ start, end }) => [start, end])).toEqual([
      [0, 4],
      [8, image.length],
    ]);
  });

  it('accepts an animation of more frames than an image may have parts, when nothing is dropped from them', () => {
    const frames = Array.from({ length: MAX_PARTS + 9 }, (_, index) => (index % 2 === 0 ? frame() : riffChunk('ANMF', [...FRAME_HEADER, ...ascii('VP8L'), 1, 0, 0, 0, 6])));
    const image = webp(...frames);

    expect(Buffer.from(publicWebP(image) ?? []).equals(Buffer.from(image))).toBe(true);
  });

  it('accepts a frame with nothing drawn', () => {
    expect(publicWebP(webp(frame()))).toEqual(webp(frame()));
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
    ['a frame without its whole header', webp(riffChunk('ANMF', FRAME_HEADER.slice(1)))],
    ['a frame whose data runs past it', webp(riffChunk('ANMF', [...FRAME_HEADER, ...ascii('VP8 '), 9, 0, 0, 0, 1, 2]), PIXELS)],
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
