import { describe, expect, it } from 'vitest';
import { ascii, join, tiff } from './image.fixture';
import { orientationOf, orientationSegment } from './orientation';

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

describe('orientationSegment', () => {
  it('is an EXIF segment that reads back as the same orientation', () => {
    const segment = orientationSegment(6);

    expect(Array.from(segment.subarray(0, 4))).toEqual([0xff, 0xe1, 0, segment.length - 2]);
    expect(segment.subarray(4, 10)).toEqual(ascii('Exif\0\0'));
    expect(segment.subarray(10)).toEqual(tiff('MM', [{ tag: 0x0112, value: 6 }], NONE));
  });
});
