import { describe, expect, it } from 'vitest';
import { ascii, DQT, EOI, join, latin1, MARK, PNG_SIGNATURE, pngChunk, riffChunk, segment, SOI, subBlocks, webp } from './image.fixture';
import { publicImage } from './public-image';

const jpeg = join(SOI, segment(0xfe, ascii(MARK)), DQT, EOI);
const png = join(PNG_SIGNATURE, pngChunk('tEXt', ascii(MARK)), pngChunk('IEND', []));
const webP = webp(riffChunk('EXIF', ascii(MARK)), riffChunk('VP8 ', [1, 2]));
const gif = join(ascii('GIF89a'), [1, 0, 1, 0, 0, 0, 0], [0x21, 0xfe], subBlocks(ascii(MARK)), [0x3b]);

describe('publicImage', () => {
  it.each([
    ['image/jpeg', jpeg],
    ['image/png', png],
    ['image/webp', webP],
    ['image/gif', gif],
  ] as const)('cleans %s', (mime, bytes) => {
    const cleaned = publicImage(mime, bytes) ?? new Uint8Array();

    expect(latin1(bytes)).toContain(MARK);
    expect(cleaned.length).toBe(bytes.length - (mime === 'image/webp' ? 8 : mime === 'image/png' ? 12 : 4) - MARK.length);
    expect(latin1(cleaned)).not.toContain(MARK);
  });

  it('refuses bytes of another format', () => {
    expect(publicImage('image/jpeg', png)).toBeUndefined();
  });
});
