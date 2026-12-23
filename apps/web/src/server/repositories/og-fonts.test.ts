import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { err, ok } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { readFontCoverage } from '../../../scripts/og-font-coverage';
import { covers } from '../services/og-image/slices';
import coverage from './og-font-coverage.json';
import { createSliceLoader, FONT_SLICES, FontSliceError } from './og-fonts';

const fakeAssets = (answer: () => Promise<Response>) => {
  const fetch = vi.fn<(url: string) => Promise<Response>>(answer);
  return { fetch, assets: { fetch } as unknown as Fetcher };
};
const bytes = new Uint8Array([1, 2, 3]);

describe('FONT_SLICES', () => {
  it('matches the glyphs of the installed font (after an upgrade: pnpm -C apps/web og-fonts:coverage)', () => {
    expect(coverage).toEqual(readFontCoverage());
  });

  it('covers Japanese and ASCII, and not what the font only claims in unicode.json', () => {
    expect(Array.from('鬱あア々Az0…').filter((char) => !covers(FONT_SLICES, char))).toEqual([]);
    expect(Array.from('𠮷🚀한拖').filter((char) => covers(FONT_SLICES, char))).toEqual([]);
  });

  it('has a file for every slice', async () => {
    const { assets } = fakeAssets(async () => new Response(bytes));
    const load = createSliceLoader(assets);

    for (const { id } of FONT_SLICES) expect([id, (await load(id)).isOk()]).toEqual([id, true]);
  });
});

describe('createSliceLoader', () => {
  it('reads the slice’s woff from the static assets', async () => {
    const { assets, fetch } = fakeAssets(async () => new Response(bytes));

    expect(await createSliceLoader(assets)('latin')).toEqual(ok(bytes.buffer));
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]?.[0]).toMatch(/^https:\/\/assets\.invalid\/.*line-seed-jp-latin-700-normal\.woff/);
  });

  it.each([
    ['an answer that is not 200', async () => new Response('missing', { status: 404 })],
    ['a failing read', async () => Promise.reject(new Error('down'))],
  ])('fails as unavailable for %s', async (_name, answer) => {
    expect(await createSliceLoader(fakeAssets(answer).assets)('latin')).toEqual(err(new StorageUnavailableError()));
  });

  it.each(['nope', 'japanese'])('fails as unavailable for %s, which is no slice (japanese is the whole font), before any read', async (id) => {
    const { assets, fetch } = fakeAssets(async () => new Response(bytes));

    expect(await createSliceLoader(assets)(id)).toEqual(err(new StorageUnavailableError()));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fails as unavailable without the ASSETS binding', async () => {
    const result = await createSliceLoader(undefined)('latin');

    expect(result.mapErr((error) => [error.name, error.cause])).toEqual(err(['StorageUnavailableError', new FontSliceError('the ASSETS binding is not configured')]));
  });
});
