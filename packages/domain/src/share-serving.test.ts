import { describe, expect, it } from 'vitest';
import { isNeverShared, shareServingOf as servingOf } from './share-serving';

const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));
const ftyp = (size: number, brands: string) => Uint8Array.from([0, 0, 0, size, ...ascii(`ftyp${brands}`)]);
const NONE = new Uint8Array();
const OCTET_STREAM = 'application/octet-stream';
const SIZE = 1000;

const shareServingOf = (mime: string, head: Uint8Array) => servingOf(mime, head, SIZE);
/** Four bytes of size, then text. */
const box = (size: number, text: string) => Uint8Array.from([size >>> 24, (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff, ...ascii(text)]);

describe('shareServingOf', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const)('cleans %s, whatever kind it was stored as', (mime) => {
    expect(shareServingOf(mime, NONE)).toEqual({ kind: 'clean', mime });
  });

  it('withholds a QuickTime movie', () => {
    expect(shareServingOf('video/quicktime', NONE)).toEqual({ kind: 'withhold' });
  });

  it.each(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1', 'msf1', 'avif', 'avis', 'qt  '])('withholds an undetected file of the brand %s', (brand) => {
    expect(shareServingOf(OCTET_STREAM, ftyp(16, `${brand}\0\0\0\0`))).toEqual({ kind: 'withhold' });
  });

  it('finds the brand among the compatible ones, up to the end of the box', () => {
    expect(shareServingOf(OCTET_STREAM, ftyp(24, 'MiHE\0\0\0\0miafheic'))).toEqual({ kind: 'withhold' });
    expect(shareServingOf(OCTET_STREAM, ftyp(20, 'MiHE\0\0\0\0miafheic'))).toEqual({ kind: 'blank', container: 'mp4' });
  });

  it('finds the brand in a box longer than what was read', () => {
    const head = Uint8Array.from([0, 0, 1, 0, ...ascii('ftypMiHE\0\0\0\0miafheic')]);

    expect(shareServingOf(OCTET_STREAM, head)).toEqual({ kind: 'withhold' });
  });

  it('withholds a raw photo that is built like a movie', () => {
    expect(shareServingOf(OCTET_STREAM, ftyp(16, 'crx \0\0\0\0'))).toEqual({ kind: 'withhold' });
  });

  it.each([
    ['an MP4', 'video/mp4', 'mp4'],
    ['a WebM', 'video/webm', 'webm'],
    ['a Matroska file, the container of WebM', 'video/x-matroska', 'webm'],
  ] as const)('blanks %s', (_name, mime, container) => {
    expect(shareServingOf(mime, NONE)).toEqual({ kind: 'blank', container });
  });

  it('blanks an undetected file that starts like a Matroska file', () => {
    expect(shareServingOf(OCTET_STREAM, Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3, 0x80))).toEqual({ kind: 'blank', container: 'webm' });
  });

  it.each([
    ['a header of a damaged first byte', [0x1b, 0x45, 0xdf, 0xa3, 0x87, 0x42, 0x82, 0x84, ...ascii('webm')]],
    ['a header of a damaged first byte that says Matroska', [0, 0x42, 0x82, 0x88, ...ascii('matroska')]],
    ['a header of which one byte is damaged, and nothing else to know it by', [0x1a, 0x45, 0xdf, 0, 0x81]],
    ['a header that another byte of is damaged', [0x1a, 0, 0xdf, 0xa3, 0x81]],
    ['a damaged header that still says which version it is', [0x1a, 0, 0, 0, 1, 0x42, 0x86, 0x81, 1, 0x42, 0xf7, 0x81, 1]],
    ['a segment behind a damaged header', [0, 0, 0, 1, 0x9f, 0x42, 0x86, 0x18, 0x53, 0x80, 0x67]],
    ['no header but its segment', [0x18, 0x53, 0x80, 0x67, 0xff]],
    ['no header but a cluster', [0x1f, 0x43, 0xb6, 0x75, 0xff]],
  ])('withholds an undetected file with %s', (_name, head) => {
    expect(shareServingOf(OCTET_STREAM, Uint8Array.from(head))).toEqual({ kind: 'withhold' });
  });

  it.each([
    ['pdin', box(12, 'pdin\0\0\0\0')],
    ['sidx', box(44, 'sidx')],
    ['meta', box(200, 'meta')],
    ['moof', box(100, 'moof')],
    ['a name of one letter changed', box(24, 'ftyPisom')],
    ['a letter of ftyp that is no letter any more', box(24, 'ft\x1apisom')],
    ['another one', box(24, 'f\x01ypisom')],
    ['a name nobody knows', box(8, 'x-1 ')],
    ['a name that starts with a copyright sign', box(30, '\xa9xyz')],
    ['a box as long as the file', box(SIZE, 'abcd')],
    ['a box that runs to the end', box(0, 'abcd')],
    ['a 64-bit box', box(1, 'abcd')],
    ['a known box of a size that is not true', box(0x1fff_ffff, 'moof')],
    ['a movie behind a few other bytes', Uint8Array.from([1, 2, 3, ...ftyp(24, 'isom')])],
    ['an index behind a few other bytes', Uint8Array.from([...ascii('junk!'), ...box(24, 'moov')])],
  ])('withholds an undetected file that starts like a movie: %s', (_name, head) => {
    expect(shareServingOf(OCTET_STREAM, head)).toEqual({ kind: 'withhold' });
  });

  it.each(['image/heic', 'image/tiff', 'video/x-msvideo'])('withholds %s: nothing here can clean it', (mime) => {
    expect(shareServingOf(mime, NONE)).toEqual({ kind: 'withhold' });
  });

  it.each(['3gp5', 'M4A ', 'MSNV', 'f4v ', 'XAVC'])('blanks an undetected movie or recording of the brand %s', (brand) => {
    expect(shareServingOf(OCTET_STREAM, ftyp(16, `${brand}\0\0\0\0`))).toEqual({ kind: 'blank', container: 'mp4' });
  });

  it.each(['moov', 'mdat', 'wide', 'free', 'skip', 'pnot', 'styp', 'uuid'])('withholds an undetected movie that starts with %s, as old QuickTime ones do', (box) => {
    expect(shareServingOf(OCTET_STREAM, Uint8Array.from([0, 0, 0, 8, ...ascii(box)]))).toEqual({ kind: 'withhold' });
  });

  it('does not read the minor version as a brand', () => {
    expect(shareServingOf(OCTET_STREAM, ftyp(16, 'M4A heic'))).toEqual({ kind: 'blank', container: 'mp4' });
  });

  it.each([
    ['a document', 'application/pdf', NONE],
    ['a file that shares two bytes with a Matroska header', OCTET_STREAM, Uint8Array.of(0x1a, 0x45, 0, 0, 0x80)],
    ['an undetected file', OCTET_STREAM, box(16, 'da\0a\0\0\0\0')],
    ['a file whose first bytes are a size larger than it', OCTET_STREAM, box(SIZE + 1, 'data')],
    ['a file whose first bytes are a size smaller than a box', OCTET_STREAM, box(7, 'data')],
    ['a file whose first bytes are the number 2', OCTET_STREAM, box(2, 'data')],
    ['a text with the name of a box in its second line', OCTET_STREAM, Uint8Array.from(ascii('Entry\nis free'))],
    ['a size and a name that shares two letters with ftyp', OCTET_STREAM, box(24, 'f\x01y\x01isom')],
    ['a box cut in its name', OCTET_STREAM, box(16, 'dat')],
    ['a text that starts with an empty line', OCTET_STREAM, Uint8Array.from(ascii('\n\nimport x'))],
    ['a text about boxes', OCTET_STREAM, Uint8Array.from(ascii('The first box is ftyp, then moov, then mdat; webm matroska'))],
    ['a text with a box name in it', OCTET_STREAM, Uint8Array.from(ascii('How wide is it?'))],
    ['a text that starts with a space', OCTET_STREAM, Uint8Array.from(ascii('    wide'))],
    ['an empty file', OCTET_STREAM, NONE],
  ])('serves %s as it is', (_name, mime, head) => {
    expect(shareServingOf(mime, head)).toEqual({ kind: 'asIs' });
  });
});

describe('isNeverShared', () => {
  it('knows the types that nothing can clean, and leaves the rest to the bytes', () => {
    expect(['video/quicktime', 'image/heic'].map(isNeverShared)).toEqual([true, true]);
    expect(['video/mp4', 'image/png', 'application/pdf', OCTET_STREAM].map(isNeverShared)).toEqual([false, false, false, false]);
  });
});
