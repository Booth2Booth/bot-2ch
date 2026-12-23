import { env } from 'cloudflare:workers';
import type { BoardSlug } from '@bot-2ch/domain/model';
import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { err, okAsync, type ResultAsync } from 'neverthrow';
import { describe, expect, it } from 'vitest';
import { fromStorage } from '../../src/server/repositories/d1';
import { drawCard } from '../../src/server/repositories/og-draw';
import { createSliceLoader, FONT_SLICES } from '../../src/server/repositories/og-fonts';
import { createOGImageService, type OGImageDeps } from '../../src/server/services/og-image';
import { cardText } from '../../src/server/services/og-image/card';
import { pickSlices } from '../../src/server/services/og-image/slices';

// The real WASM and font files in workerd. satori draws a glyph it cannot find as an empty box without an error, so
// these compare images: titles of one length look the same only when both are boxes.

const board = 'dev' as BoardSlug;
const load = createSliceLoader(env.ASSETS);
const cache: OGImageDeps['cache'] = { get: () => okAsync(null), put: () => okAsync(undefined) };
const FIXED_SLICES = new Set(pickSlices(FONT_SLICES, cardText({ title: '', board, postCount: 128 })).map(({ id }) => id));

const serviceWith = (loadSlice: OGImageDeps['loadSlice']) =>
  createOGImageService({ slices: FONT_SLICES, loadSlice, draw: (card, fonts) => fromStorage(drawCard(card, fonts)), cache, defer: () => undefined });

const render = async (title: string, loadSlice: OGImageDeps['loadSlice'] = load): Promise<Uint8Array> => (await serviceWith(loadSlice).render({ title, board, postCount: 128 }))._unsafeUnwrap();

/** The title's own slices are swapped for one without its glyphs: what a lost font looks like. */
const loadFixedOnly = (id: string): ResultAsync<ArrayBuffer, StorageUnavailableError> => load(FIXED_SLICES.has(id) ? id : 'latin');

const ownSlices = (title: string): readonly string[] =>
  pickSlices(FONT_SLICES, title)
    .map(({ id }) => id)
    .filter((id) => !FIXED_SLICES.has(id));

const KANJI = '動的生成';
const OTHER_KANJI = '憂鬱薔薇';

describe('the og:image in workerd', () => {
  it('is a 1200x630 PNG', async () => {
    const png = await render('og:image を動的に生成したいスレ');
    const view = new DataView(png.buffer);

    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([1200, 630]);
  });

  it('draws the characters of every slice: titles of one length from different slices differ', async () => {
    expect(ownSlices(KANJI).length).toBeGreaterThan(1);
    expect(ownSlices(OTHER_KANJI).filter((id) => ownSlices(KANJI).includes(id))).toEqual([]);

    expect(await render(KANJI)).not.toEqual(await render(OTHER_KANJI));
    expect(await render(KANJI)).toEqual(await render(KANJI));
  });

  it('differs from the empty boxes of a title whose slices are missing', async () => {
    const boxes = await render(KANJI, loadFixedOnly);

    expect(await render(OTHER_KANJI, loadFixedOnly)).toEqual(boxes);
    expect(await render(KANJI)).not.toEqual(boxes);
    expect(await render(OTHER_KANJI)).not.toEqual(boxes);
  });

  it.each(Array.from(KANJI))('draws %s, not a box', async (char) => {
    expect(await render(char)).not.toEqual(await render(char, loadFixedOnly));
  });

  it('leaves out what the font has no glyph for', async () => {
    expect(await render(`🚀 ${KANJI} 𠮷`)).toEqual(await render(KANJI));
  });

  it('draws half-width kana with voicing marks as the full-width kana, which are not boxes', async () => {
    expect(await render('ﾃﾞﾌﾟﾛｲ (ﾟoﾟ)')).toEqual(await render('デプロイ (゜o゜)'));
    expect(await render('ﾟ')).not.toEqual(await render('ﾟ', loadFixedOnly));
  });

  it('fails as an error without the ASSETS binding', async () => {
    expect(await serviceWith(createSliceLoader(undefined, new Map())).render({ title: KANJI, board, postCount: 1 })).toEqual(err(new StorageUnavailableError()));
  });
});
