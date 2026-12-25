import { describe, expect, it } from 'vitest';
import { ADOBE, ascii, DHT, DQT, DRI, EOI, exifSegment, ICC, JFIF, join, latin1, MARK, SCAN, segment, SOF, SOI, SOS, tiff } from './image.fixture';
import { cleanWith } from './clean-with.fixture';
import { jpegLayout } from './jpeg';
import { orientationSegment } from './orientation';

const PIXELS = join(DQT, SOF, DHT, DRI, SOS, SCAN);
const PLAIN = join(SOI, PIXELS, EOI);

const withSegments = (...segments: readonly Uint8Array[]): Uint8Array => join(SOI, ...segments, PIXELS, EOI);

const publicJPEG = cleanWith(jpegLayout);

describe('jpegLayout', () => {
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

  // Measured in Chromium and WebKit: only the first EXIF that is not empty turns the image, whatever it says.
  describe('with several EXIF segments', () => {
    const exif = (orientation: number) => exifSegment(tiff('MM', [{ tag: 0x0112, value: orientation }]));

    it('keeps the orientation of the first', () => {
      expect(publicJPEG(withSegments(exif(6), exif(3), JFIF, exif(6)))).toEqual(withSegments(orientationSegment(6), JFIF));
    });

    it.each([
      ['is upright', exif(1)],
      ['has an unknown orientation', exif(9)],
      ['has no orientation', exifSegment(tiff('MM', []))],
      ['is malformed', exifSegment(ascii('XX'))],
    ])('keeps none when the first %s', (_name, first) => {
      expect(publicJPEG(withSegments(first, exif(6)))).toEqual(PLAIN);
    });

    it('passes over an empty one', () => {
      expect(publicJPEG(withSegments(exifSegment(new Uint8Array()), exif(6)))).toEqual(withSegments(orientationSegment(6)));
    });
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
    ['a byte between two segments, however much it looks like one', join(SOI, DQT, [0x00], DQT.subarray(1), EOI)],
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

  it('finds the end of the scan data wherever the chunks end', () => {
    const image = join(SOI, DQT, SOS, [1, 0xff, 0x00, 2, 3, 0xff, 0xd3, 4, 0xff, 0xff, 0x00, 5, 0xff, 0x00, 6], SOS, [7, 8, 9, 0xff, 0x00], EOI);

    for (let slack = 0; slack < image.length; slack = slack + 1) expect(publicJPEG(join(image, ascii(MARK)), slack)).toEqual(image);
  });

  it('reads on where the last bytes ended, and goes back only for half a marker', () => {
    const image = join(SOI, SOS, [1, 2, 3, 4, 5, 0xff, 0, 6, 7, 8], EOI);
    const scan = jpegLayout(image.length);
    let asked: readonly (readonly [at: number, length: number])[] = [];
    let step = scan.next(new Uint8Array(0));
    while (step.done !== true) {
      const { at, length } = step.value;
      asked = [...asked, [at, length]];
      step = scan.next(image.subarray(at, at + Math.max(length, 3)));
    }
    const start = SOI.length + SOS.length;

    // 1 2 3 | 4 5 FF | FF 00 6 | 7 8 FF | FF D9
    expect(asked.filter(([at]) => at >= start).map(([at]) => at - start)).toEqual([0, 3, 5, 8, 10, 10]);
    // The segment before it: its head, then no more than itself.
    expect(asked.filter(([at]) => at < start)).toEqual([
      [SOI.length, 4],
      [SOI.length, SOS.length],
    ]);
  });

  it('reads a view into a larger buffer', () => {
    const image = withSegments(exifSegment(tiff('MM', [{ tag: 0x0112, value: 3 }])));
    const view = join([9, 9, 9], image, [9, 9]).subarray(3, 3 + image.length);

    expect(publicJPEG(view)).toEqual(withSegments(orientationSegment(3)));
    expect(latin1(publicJPEG(view) ?? new Uint8Array())).not.toContain(MARK);
  });
});
