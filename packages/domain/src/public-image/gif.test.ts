import { describe, expect, it } from 'vitest';
import { cleanWith } from './clean-with.fixture';
import { gifLayout } from './gif';
import { ascii, join, MARK, subBlocks } from './image.fixture';

const screen = (packed: number, table: readonly number[]) => join(ascii('GIF89a'), [4, 0, 3, 0, packed, 0, 0], table);
/** A global table of two colours. */
const HEADER = screen(0x80, [1, 2, 3, 4, 5, 6]);
const IMAGE = join([0x2c, 0, 0, 0, 0, 4, 0, 3, 0, 0, 2], subBlocks([0x3b, 0x21, 0x2c]));
/** A local table of four colours. */
const LOCAL = join([0x2c, 0, 0, 0, 0, 4, 0, 3, 0, 0x81, ...Array.from({ length: 12 }, () => 0x3b), 2], subBlocks([7]));
const TRAILER = [0x3b];
const PLAIN = join(HEADER, IMAGE, TRAILER);

const application = (id: string, data: Uint8Array | readonly number[]) => join([0x21, 0xff, 11], ascii(id), subBlocks(data));

const publicGIF = cleanWith(gifLayout);

describe('gifLayout', () => {
  it.each([
    ['timing', join([0x21, 0xf9], subBlocks([4, 0, 0, 0]))],
    ['a loop count', application('NETSCAPE2.0', [1, 0, 0])],
    ['the other loop count', application('ANIMEXTS1.0', [1, 0, 0])],
    ['an image with its own table', LOCAL],
  ])('keeps %s', (_name, block) => {
    const image = join(HEADER, block, IMAGE, TRAILER);

    expect(publicGIF(image)).toEqual(image);
  });

  it.each([
    ['a comment', join([0x21, 0xfe], subBlocks(ascii(MARK)))],
    ['XMP', application('XMP DataXMP', ascii(MARK))],
    ['plain text', join([0x21, 0x01], subBlocks(ascii(MARK)))],
  ])('drops %s', (_name, block) => {
    expect(publicGIF(join(HEADER, block, IMAGE, TRAILER))).toEqual(PLAIN);
  });

  it('follows the blocks of data wherever the chunks end', () => {
    const comment = join([0x21, 0xfe], subBlocks(ascii(MARK)));
    const blocks = join([0x2c, 0, 0, 0, 0, 4, 0, 3, 0, 0, 2], [1, 9], [2, 8, 8], [3, 7, 7, 7], [0]);
    const image = join(HEADER, comment, LOCAL, comment, blocks, IMAGE, TRAILER);

    for (let slack = 0; slack < image.length; slack = slack + 1) expect(publicGIF(image, slack)).toEqual(join(HEADER, LOCAL, blocks, IMAGE, TRAILER));
  });

  it('drops what follows the trailer', () => {
    expect(publicGIF(join(PLAIN, ascii(MARK)))).toEqual(PLAIN);
  });

  it('keeps an image without a global table or a trailer', () => {
    const image = join(screen(0x07, []), IMAGE);

    expect(publicGIF(image)).toEqual(image);
  });

  it('keeps a header alone', () => {
    expect(publicGIF(HEADER)).toEqual(HEADER);
  });

  it.each([
    ['a cut table', HEADER.subarray(0, HEADER.length - 1)],
    ['a cut header', ascii('GIF89a')],
    ['an unknown block', join(HEADER, [0x00], IMAGE, TRAILER)],
    ['blocks with no end', join(HEADER, [0x21, 0xfe, 3, 1, 2, 3])],
    ['a block past the end', join(HEADER, [0x21, 0xfe, 9, 1, 2])],
    ['a cut image', join(HEADER, [0x2c, 0, 0])],
  ])('refuses %s', (_name, image) => {
    expect(publicGIF(image)).toBeUndefined();
  });
});
