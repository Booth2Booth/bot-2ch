import { describe, expect, it } from 'vitest';
import { shareServingOf } from './share-serving';

const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));
const ftyp = (size: number, brands: string) => Uint8Array.from([0, 0, 0, size, ...ascii(`ftyp${brands}`)]);
const NONE = new Uint8Array();
const OCTET_STREAM = 'application/octet-stream';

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
    expect(shareServingOf(OCTET_STREAM, ftyp(20, 'MiHE\0\0\0\0miafheic'))).toEqual({ kind: 'asIs' });
  });

  it('finds the brand in a box longer than what was read', () => {
    const head = Uint8Array.from([0, 0, 1, 0, ...ascii('ftypMiHE\0\0\0\0miafheic')]);

    expect(shareServingOf(OCTET_STREAM, head)).toEqual({ kind: 'withhold' });
  });

  it.each(['moov', 'mdat', 'wide'])('withholds an undetected movie that starts with %s, as old QuickTime ones do', (box) => {
    expect(shareServingOf(OCTET_STREAM, Uint8Array.from([0, 0, 0, 8, ...ascii(box)]))).toEqual({ kind: 'withhold' });
  });

  it('does not read the minor version as a brand', () => {
    expect(shareServingOf(OCTET_STREAM, ftyp(16, 'M4A heic'))).toEqual({ kind: 'asIs' });
  });

  it.each([
    ['a video', 'video/mp4', NONE],
    ['a document', 'application/pdf', NONE],
    ['an undetected file', OCTET_STREAM, Uint8Array.from(ascii('\0\0\0\x10freeheic\0\0\0\0'))],
    ['a text with a box name in it', OCTET_STREAM, Uint8Array.from(ascii('How wide is it?'))],
    ['a text that starts with a space', OCTET_STREAM, Uint8Array.from(ascii('    wide'))],
    ['an empty file', OCTET_STREAM, NONE],
  ])('serves %s as it is', (_name, mime, head) => {
    expect(shareServingOf(mime, head)).toEqual({ kind: 'asIs' });
  });
});
