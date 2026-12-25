import { describe, expect, it } from 'vitest';
import { ascii, join, pngChunk, tiff } from './image.fixture';
import { exifIn, orientationChunk, orientationOf, orientationSegment } from './orientation';

const NONE = new Uint8Array();

describe('orientationOf', () => {
  it.each(['II', 'MM'] as const)('reads the tag among others in a %s block', (order) => {
    expect(
      orientationOf(
        tiff(order, [
          { tag: 0x010f, value: 5 },
          { tag: 0x0112, value: 6 },
          { tag: 0x0131, value: 7 },
        ]),
      ),
    ).toBe(6);
  });

  it.each([
    [0, undefined],
    [1, undefined],
    [2, 2],
    [8, 8],
    [9, undefined],
  ])('reads the value %i as %s', (value, expected) => {
    expect(orientationOf(tiff('MM', [{ tag: 0x0112, value }]))).toBe(expected);
  });

  it('answers undefined without the tag, and never reads past the entries', () => {
    const entry = [0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0];

    expect(orientationOf(tiff('MM', [{ tag: 0x010f, value: 1 }]))).toBeUndefined();
    // The next-IFD offset is replaced by an entry the count does not announce.
    expect(orientationOf(join(ascii('MM'), [0, 42, 0, 0, 0, 8, 0, 0], entry))).toBeUndefined();
  });

  it.each([
    ['an unknown byte order', join(ascii('XX'), tiff('MM', [{ tag: 0x0112, value: 6 }]).subarray(2))],
    ['nothing', NONE],
    ['a cut header', ascii('MM\0*\0\0\0')],
    ['a directory past the end', join(ascii('MM'), [0, 42, 0, 0, 0, 7])],
    ['a cut entry', tiff('MM', [{ tag: 0x0112, value: 6 }], NONE).subarray(0, 21)],
  ])('answers undefined for %s', (_name, block) => {
    expect(orientationOf(block)).toBeUndefined();
  });

  it('reads an entry that ends the block', () => {
    expect(orientationOf(tiff('MM', [{ tag: 0x0112, value: 6 }], NONE).subarray(0, 22))).toBe(6);
  });

  it('reads an empty directory that ends the block', () => {
    expect(orientationOf(join(ascii('MM'), [0, 42, 0, 0, 0, 8, 0, 0]))).toBeUndefined();
  });
});

describe('exifIn', () => {
  it('is what follows the name, however malformed', () => {
    expect(exifIn(join(ascii('Exif\0\0'), [7, 8]))).toEqual(Uint8Array.of(7, 8));
    expect(exifIn(join(ascii('Exif\0\0'), [7]))).toEqual(Uint8Array.of(7));
  });

  it.each([
    ['an empty block', ascii('Exif\0\0')],
    ['another name', join(ascii('Exix\0\0'), [7, 8])],
    ['nothing', NONE],
  ])('answers undefined for %s', (_name, payload) => {
    expect(exifIn(payload)).toBeUndefined();
  });
});

describe('orientationChunk', () => {
  // The checksums are those of zlib's crc32.
  it.each([
    [2, [34, 40, 111, 122]],
    [6, [214, 103, 75, 105]],
    [8, [134, 88, 48, 52]],
  ])('is an eXIf chunk that holds the orientation %i and nothing else', (orientation, crc) => {
    const chunk = orientationChunk(orientation);

    expect(chunk.subarray(0, -4)).toEqual(pngChunk('eXIf', tiff('MM', [{ tag: 0x0112, value: orientation }], NONE)).subarray(0, -4));
    expect(Array.from(chunk.subarray(-4))).toEqual(crc);
  });
});

describe('orientationSegment', () => {
  it('is an EXIF segment that reads back as the same orientation', () => {
    const segment = orientationSegment(6);

    expect(Array.from(segment.subarray(0, 4))).toEqual([0xff, 0xe1, 0, segment.length - 2]);
    expect(segment.subarray(4, 10)).toEqual(ascii('Exif\0\0'));
    expect(segment.subarray(10)).toEqual(tiff('MM', [{ tag: 0x0112, value: 6 }], NONE));
  });
});
