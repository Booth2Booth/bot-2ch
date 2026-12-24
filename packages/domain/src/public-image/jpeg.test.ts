import { describe, expect, it } from 'vitest';
import { ADOBE, ascii, DHT, DQT, DRI, EOI, exifSegment, ICC, JFIF, join, latin1, MARK, SCAN, segment, SOF, SOI, SOS, tiff } from './image.fixture';
import { publicJPEG } from './jpeg';
import { orientationSegment } from './orientation';

const PIXELS = join(DQT, SOF, DHT, DRI, SOS, SCAN);
const PLAIN = join(SOI, PIXELS, EOI);

const withSegments = (...segments: readonly Uint8Array[]): Uint8Array => join(SOI, ...segments, PIXELS, EOI);

describe('publicJPEG', () => {
  it('keeps a plain image byte for byte', () => {
    const image = withSegments(JFIF, ICC, ADOBE);

    expect(publicJPEG(image)).toEqual(image);
  });

  it.each([
    ['EXIF', exifSegment(tiff('MM', [{ tag: 0x010f, value: 1 }]))],
    ['XMP', segment(0xe1, ascii(`http://ns.adobe.com/xap/1.0/\0${MARK}`))],
    ['an APP2 that is not a colour profile', segment(0xe2, ascii(`MPF\0${MARK}`))],
    ['a vendor segment', segment(0xe4, ascii(MARK))],
    ['IPTC', segment(0xed, ascii(`Photoshop 3.0\0${MARK}`))],
    ['an APP14 that is not Adobe', segment(0xee, ascii(MARK))],
    ['the last application segment', segment(0xef, ascii(MARK))],
    ['a comment', segment(0xfe, ascii(MARK))],
    ['a JFIF with a thumbnail', segment(0xe0, join(ascii('JFIF\0'), [1, 1, 0, 0, 72, 0, 72, 1, 1], ascii(MARK)))],
    ['a JFIF extension', segment(0xe0, ascii('JFXX\0 thumbnai'))],
    ['a reserved marker below the frames', segment(0xbf, ascii(MARK))],
    ['EXIF under another marker', segment(0xe3, join(ascii('Exif\0\0'), tiff('MM', [{ tag: 0x0112, value: 6 }])))],
    ['a colour profile under another marker', segment(0xe5, ascii(`ICC_PROFILE\0${MARK}`))],
  ])('drops %s', (_name, extra) => {
    expect(publicJPEG(withSegments(extra))).toEqual(PLAIN);
  });

  it.each([0xc0, 0xcf, 0xda, 0xdf])('keeps the coding segment %i', (marker) => {
    const image = join(SOI, segment(marker, [1, 2]), DQT, EOI);

    expect(publicJPEG(image)).toEqual(image);
  });

  it('keeps a turned photo turned, with nothing else of its EXIF', () => {
    const image = withSegments(exifSegment(tiff('II', [{ tag: 0x0112, value: 6 }])));

    expect(publicJPEG(image)).toEqual(withSegments(orientationSegment(6)));
  });

  it.each([
    ['a second image', join(SOI, exifSegment(tiff('MM', [])), PIXELS, EOI)],
    ['a video', ascii(`ftypmp42${MARK}`)],
  ])('drops %s after the end marker', (_name, trailer) => {
    expect(publicJPEG(join(PLAIN, trailer))).toEqual(PLAIN);
  });

  it.each([0xfe, 0xbf])('drops the segment %i between two scans', (marker) => {
    const second = join(SOS, [0x9a, 0xff, 0x00], EOI);

    expect(publicJPEG(join(SOI, PIXELS, segment(marker, ascii(MARK)), second))).toEqual(join(SOI, PIXELS, second));
  });

  it('drops fill bytes before a marker, and keeps those in a scan', () => {
    expect(publicJPEG(join(SOI, [0xff, 0xff], PIXELS, [0xff], EOI, ascii(MARK)))).toEqual(join(SOI, PIXELS, [0xff], EOI));
  });

  it.each([
    ['in the middle', SCAN],
    ['on a lone 0xFF', [...SCAN, 0xff]],
    ['on a stuffed byte', [0xff, 0x00]],
    ['right after the scan header', []],
  ])('keeps an image cut in its scan %s', (_name, scan) => {
    const image = join(SOI, DQT, SOS, scan);

    expect(publicJPEG(image)).toEqual(image);
  });

  it.each([
    ['nothing after the start', join(SOI)],
    ['no end marker', join(SOI, DQT)],
    ['a byte that is not a marker', join(SOI, [0x00], ascii(MARK), EOI)],
    ['a lone 0xFF', join(SOI, DQT, [0xff])],
    ['a segment past the end', join(SOI, [0xff, 0xe1, 0x00, 0x20], ascii(MARK))],
    ['a segment one byte too long', join(SOI, [0xff, 0xfe, 0x00, 0x04, 1])],
    ['a length that is cut', join(SOI, [0xff, 0xfe, 0x00])],
    ['a length below two', join(SOI, [0xff, 0xfe, 0x00, 0x01], EOI)],
    ['a cut scan header', join(SOI, DQT, SOS.subarray(0, 6))],
    ['a scan header with a length below two', join(SOI, DQT, [0xff, 0xda, 0x00, 0x00], EOI)],
    // Read as a segment, the start marker would reach exactly to the end marker.
    ['a scan header without a length in a large file', join(SOI, [0xff, 0xda, 0x00, 0x00], new Uint8Array(0xffda + 2 - 6), EOI)],
  ])('refuses %s', (_name, image) => {
    expect(publicJPEG(image)).toBeUndefined();
  });

  it('reads an empty segment that ends the file, and still refuses it for its missing end', () => {
    expect(publicJPEG(join(SOI, segment(0xdb, [])))).toBeUndefined();
    expect(publicJPEG(join(SOI, segment(0xda, [])))).toEqual(join(SOI, segment(0xda, [])));
  });

  it('reads a view into a larger buffer', () => {
    const image = withSegments(exifSegment(tiff('MM', [{ tag: 0x0112, value: 3 }])));
    const view = join([9, 9, 9], image, [9, 9]).subarray(3, 3 + image.length);

    expect(publicJPEG(view)).toEqual(withSegments(orientationSegment(3)));
    expect(latin1(publicJPEG(view) ?? new Uint8Array())).not.toContain(MARK);
  });
});
