import { orientationChunk, orientationSegment } from '@bot-2ch/domain/public-image/orientation';
import { describe, expect, it } from 'vitest';
import { imageSize } from './image-size';

const bytes = (...values: readonly number[]) => new Uint8Array(values);
const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));

// 0x0102 = 258, 0x0304 = 772
const png = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...ascii('IHDR'), 0, 0, 0x01, 0x02, 0, 0, 0x03, 0x04);
const pngHuge = bytes(...png.subarray(0, 16), 0x01, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00);
const gif = bytes(...ascii('GIF89a'), 0x02, 0x01, 0x04, 0x03);
const riff = (chunk: string, ...rest: readonly number[]) => bytes(...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii(chunk), ...rest);

describe('imageSize', () => {
  it('reads PNG IHDR (big-endian 32-bit)', () => {
    expect(imageSize('image/png', png)).toEqual({ width: 258, height: 772 });
    expect(imageSize('image/png', pngHuge)).toEqual({ width: 16_777_216, height: 65_536 });
  });

  it('reads the GIF logical screen (little-endian)', () => {
    expect(imageSize('image/gif', gif)).toEqual({ width: 258, height: 772 });
  });

  it('reads lossy WebP (14-bit fields)', () => {
    const head = riff('VP8 ', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x02, 0xc1, 0x04, 0xc3);
    expect(imageSize('image/webp', head)).toEqual({ width: 0x0102, height: 0x0304 });
  });

  it('reads lossless WebP (14-bit packed fields plus one)', () => {
    // width-1 = 257 = 0b00_0001_0000_0001, height-1 = 771
    const w = 257;
    const h = 771;
    const b0 = w & 0xff;
    const b1 = ((w >> 8) & 0x3f) | ((h & 0x03) << 6);
    const b2 = (h >> 2) & 0xff;
    const b3 = (h >> 10) & 0x0f;
    const head = riff('VP8L', 0, 0, 0, 0, 0x2f, b0, b1, b2, b3);
    expect(imageSize('image/webp', head)).toEqual({ width: 258, height: 772 });
  });

  it('reads extended WebP (24-bit fields plus one)', () => {
    const head = riff('VP8X', 0, 0, 0, 0, 0, 0, 0, 0, 0x01, 0x01, 0x01, 0x03, 0x03, 0x00);
    expect(imageSize('image/webp', head)).toEqual({ width: 0x010102, height: 0x0304 });
  });

  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, 0x03, 0x04, 0x01, 0x02];

  it.each([
    [1, { width: 258, height: 772 }],
    [2, { width: 258, height: 772 }],
    [4, { width: 258, height: 772 }],
    [5, { width: 772, height: 258 }],
    [6, { width: 772, height: 258 }],
    [8, { width: 772, height: 258 }],
    [9, { width: 258, height: 772 }],
  ])('gives the size a JPEG is shown at: EXIF orientation %i', (orientation, size) => {
    expect(imageSize('image/jpeg', bytes(0xff, 0xd8, ...orientationSegment(orientation), ...sof))).toEqual(size);
  });

  it('turns a JPEG by its first orientation only', () => {
    expect(imageSize('image/jpeg', bytes(0xff, 0xd8, ...orientationSegment(6), ...orientationSegment(3), ...sof))).toEqual({ width: 772, height: 258 });
    expect(imageSize('image/jpeg', bytes(0xff, 0xd8, ...orientationSegment(3), ...orientationSegment(6), ...sof))).toEqual({ width: 258, height: 772 });
  });

  it.each([
    ['upright', [...orientationSegment(1)], { width: 258, height: 772 }],
    ['of an unknown orientation', [...orientationSegment(9)], { width: 258, height: 772 }],
    ['malformed', [0xff, 0xe1, 0x00, 0x09, ...ascii('Exif\0\0'), 0x58], { width: 258, height: 772 }],
    ['empty', [0xff, 0xe1, 0x00, 0x08, ...ascii('Exif\0\0')], { width: 772, height: 258 }],
  ])('reads only the first EXIF of a JPEG that is not empty: first one %s', (_name, first, size) => {
    expect(imageSize('image/jpeg', bytes(0xff, 0xd8, ...first, ...orientationSegment(6), ...sof))).toEqual(size);
  });

  describe('of a PNG with eXIf', () => {
    const chunk = (type: string, data: readonly number[]) => [0, 0, data.length >> 8, data.length & 0xff, ...ascii(type), ...data, 1, 2, 3, 4];
    const start = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [0, 0, 0, 60, 0, 0, 0, 20, 8, 2, 0, 0, 0])];
    const exif = (orientation: number) => [...orientationChunk(orientation)];
    const pixels = chunk('IDAT', [1, 2, 3]);

    it.each([
      ['turned', [...exif(6), ...pixels], { width: 20, height: 60 }],
      [
        'turned, after another chunk',
        [
          ...chunk(
            'gAMA',
            Array.from({ length: 300 }, () => 0),
          ),
          ...exif(6),
          ...pixels,
        ],
        { width: 20, height: 60 },
      ],
      ['turned, and nothing after it', exif(6), { width: 20, height: 60 }],
      ['upside down', [...exif(3), ...pixels], { width: 60, height: 20 }],
      ['first upright, then turned', [...exif(1), ...exif(6), ...pixels], { width: 60, height: 20 }],
      ['turned after the pixels', [...pixels, ...exif(6)], { width: 60, height: 20 }],
      ['cut off by its length', [...chunk('eXIf', exif(6).slice(8, 20)), ...pixels], { width: 60, height: 20 }],
    ])('gives the size it is shown at: %s', (_name, rest, size) => {
      expect(imageSize('image/png', bytes(...start, ...rest))).toEqual(size);
    });
  });

  it('has no size for a turned JPEG whose frame is empty', () => {
    expect(imageSize('image/jpeg', bytes(0xff, 0xd8, ...orientationSegment(6), 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x00, 0x01, 0x02))).toBeUndefined();
  });

  it('reads the orientation only from an EXIF segment', () => {
    const segment = orientationSegment(6);
    const comment = [0xff, 0xfe, ...segment.subarray(2)];
    const otherName = [...segment.subarray(0, 4), ...ascii('Exix'), ...segment.subarray(8)];
    expect(imageSize('image/jpeg', bytes(0xff, 0xd8, ...comment, ...sof))).toEqual({ width: 258, height: 772 });
    expect(imageSize('image/jpeg', bytes(0xff, 0xd8, ...otherName, ...sof))).toEqual({ width: 258, height: 772 });
  });

  it('gives up on an unknown WebP chunk', () => {
    expect(imageSize('image/webp', riff('ALPH', ...Array.from({ length: 20 }, () => 1)))).toBeUndefined();
  });

  it('walks JPEG segments to the start of frame, past fill bytes and standalone markers', () => {
    const app0 = [0xff, 0xe0, 0x00, 0x04, 0x00, 0x00];
    const fill = [0xff];
    const rst = [0xff, 0xd0];
    const sof = [0xff, 0xc2, 0x00, 0x11, 0x08, 0x03, 0x04, 0x01, 0x02];
    expect(imageSize('image/jpeg', bytes(0xff, 0xd8, ...app0, ...fill, ...rst, ...sof))).toEqual({ width: 258, height: 772 });
  });

  it.each([0xc4, 0xc8, 0xcc])('skips the non-frame marker 0x%s that looks like SOF', (marker) => {
    const table = [0xff, marker, 0x00, 0x07, 0x08, 0x09, 0x09, 0x09, 0x09];
    const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, 0x03, 0x04, 0x01, 0x02];
    expect(imageSize('image/jpeg', bytes(0xff, 0xd8, ...table, ...sof))).toEqual({ width: 258, height: 772 });
  });

  it('steps over an empty segment (length 2)', () => {
    expect(imageSize('image/jpeg', bytes(0xff, 0xd8, 0xff, 0xfe, 0x00, 0x02, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x03, 0x04, 0x01, 0x02))).toEqual({ width: 258, height: 772 });
  });

  it.each([0x01, 0xd7, 0xd8])('treats marker 0x%s as standalone', (marker) => {
    const sof = [0xff, 0xcf, 0x00, 0x11, 0x08, 0x03, 0x04, 0x01, 0x02];
    expect(imageSize('image/jpeg', bytes(0xff, 0xd8, 0xff, marker, ...sof))).toEqual({ width: 258, height: 772 });
  });

  it.each([
    ['a head cut before the frame', bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0, 0)],
    ['a broken segment', bytes(0xff, 0xd8, 0x00, 0xe0, 0x00, 0x10)],
    ['a segment length below 2', bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01, 0xff, 0xc0, 0, 0x11, 8, 0, 1, 0, 1)],
    ['a frame cut in its size', bytes(0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x03)],
    ['a segment cut in its length', bytes(0xff, 0xd8, 0xff, 0xe0, 0x00)],
    ['a frame cut in its width', bytes(0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x03, 0x04, 0x01)],
    ['a stray byte before a frame', bytes(0xff, 0xd8, 0x00, 0xc0, 0x00, 0x11, 0x08, 0x03, 0x04, 0x01, 0x02)],
  ])('gives up on JPEG with %s', (_name, head) => {
    expect(imageSize('image/jpeg', head)).toBeUndefined();
  });

  it.each([
    ['png', 'image/png', png.subarray(0, 23)],
    ['gif', 'image/gif', gif.subarray(0, 9)],
    ['gif low byte', 'image/gif', gif.subarray(0, 8)],
    ['lossy webp', 'image/webp', riff('VP8 ', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1)],
    ['lossy webp width', 'image/webp', riff('VP8 ', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1)],
    ['lossless webp', 'image/webp', riff('VP8L', 0, 0, 0, 0, 0x2f, 1, 1, 1)],
    ['extended webp', 'image/webp', riff('VP8X', 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0)],
    ['extended webp width', 'image/webp', riff('VP8X', 0, 0, 0, 0, 0, 0, 0, 0, 1, 0)],
  ] as const)('gives up on a %s head that is too short', (_name, mime, head) => {
    expect(imageSize(mime, head)).toBeUndefined();
  });

  it('refuses a zero size', () => {
    expect(imageSize('image/gif', bytes(...ascii('GIF89a'), 0, 0, 1, 0))).toBeUndefined();
    expect(imageSize('image/gif', bytes(...ascii('GIF89a'), 1, 0, 0, 0))).toBeUndefined();
  });
});
