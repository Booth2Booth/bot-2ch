import { describe, expect, it } from 'vitest';
import { ascii, DQT, EOI, join, latin1, MARK, PNG_SIGNATURE, pngChunk, riffChunk, segment, SOI, subBlocks, webp } from './image.fixture';
import type { ImageMIME } from '../attachment-kind';
import { cleanWith } from './clean-with.fixture';
import { imageLayout, MAX_ASKED } from './public-image';

const publicImage = (mime: ImageMIME, bytes: Uint8Array, slack = 0) => cleanWith((size) => imageLayout(mime, size))(bytes, slack);

const jpeg = join(SOI, segment(0xfe, ascii(MARK)), DQT, EOI);
const png = join(PNG_SIGNATURE, pngChunk('tEXt', ascii(MARK)), pngChunk('IEND', []));
const webP = webp(riffChunk('EXIF', ascii(MARK)), riffChunk('VP8 ', [1, 2]));
const gif = join(ascii('GIF89a'), [1, 0, 1, 0, 0, 0, 0], [0x21, 0xfe], subBlocks(ascii(MARK)), [0x3b]);

describe('imageLayout', () => {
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

  it.each([
    ['image/jpeg', jpeg],
    ['image/png', png],
    ['image/webp', webP],
    ['image/gif', gif],
  ] as const)('reads %s the same however much it is given at a time', (mime, bytes) => {
    const whole = publicImage(mime, bytes, bytes.length);

    for (const slack of [0, 1, 2, 3, 5, 8, 13]) expect(publicImage(mime, bytes, slack)).toEqual(whole);
  });

  it('gives up on an image of too many tiny parts', () => {
    const filled = (count: number) => join(SOI, new Uint8Array(count).fill(0xff), DQT, EOI);

    expect(publicImage('image/jpeg', filled(MAX_ASKED - 100))).toEqual(join(SOI, DQT, EOI));
    expect(publicImage('image/jpeg', filled(MAX_ASKED))).toBeUndefined();
  });

  it('refuses bytes of another format', () => {
    expect(publicImage('image/jpeg', png)).toBeUndefined();
  });
});
