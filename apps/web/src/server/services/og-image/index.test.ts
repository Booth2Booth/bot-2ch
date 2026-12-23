import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { BoardSlug } from '@bot-2ch/domain/model';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeExecutionContext } from '../../env.fixture';
import { cacheKeyOf } from './cache-key';
import { cardOf } from './card';
import { createOGImageService, type OGImageDeps } from './index';
import { parseSlices } from './slices';
import { MAX_TITLE_SLICES } from './title';

const slices = parseSlices({ kanji: 'U+4e00-9fff', kana: 'U+3041-30ff', latin: 'U+20-7e,U+2026', cyrillic: 'U+400-4ff' });
const subject = { title: '動的 🚀 スレ', board: 'dev' as BoardSlug, postCount: 128 };
const drawn = { ...subject, title: '動的 スレ' };
const PNG = new Uint8Array([1, 2, 3]);
const CACHED = new Uint8Array([9]);
const fontData = (id: string): ArrayBuffer => new TextEncoder().encode(id).buffer;

const setup = (overrides: Partial<OGImageDeps> = {}) => {
  const ctx = fakeExecutionContext();
  const deps = {
    slices,
    loadSlice: vi.fn<OGImageDeps['loadSlice']>((id) => okAsync(fontData(id))),
    draw: vi.fn<OGImageDeps['draw']>(() => okAsync(PNG)),
    cache: { get: vi.fn<OGImageDeps['cache']['get']>(() => okAsync(null)), put: vi.fn<OGImageDeps['cache']['put']>(() => okAsync(undefined)) },
    defer: vi.fn<OGImageDeps['defer']>((promise) => ctx.waitUntil(promise)),
  };
  return { deps, deferred: ctx.waited, service: createOGImageService({ ...deps, ...overrides }) };
};

const failure = (message: string) => new StorageUnavailableError({ cause: new Error(message) });
const logged = vi.spyOn(console, 'error');

beforeEach(() => {
  logged.mockReset().mockImplementation(() => undefined);
});

afterEach(() => {
  logged.mockReset();
});

describe('ogImage.render', () => {
  it('draws the card with only the slices it needs, each under a family name of its own', async () => {
    const { deps, service } = setup();

    expect(await service.render(subject)).toEqual(ok(PNG));

    const families = ['og-kanji', 'og-kana', 'og-latin'];
    expect(deps.loadSlice.mock.calls).toEqual([['kanji'], ['kana'], ['latin']]);
    expect(deps.draw.mock.calls).toEqual([[cardOf(drawn, families), families.map((name) => ({ name, data: fontData(name.slice(3)) }))]]);
    expect(logged).not.toHaveBeenCalled();
  });

  it('stores what it drew after the response, under the key of what is drawn', async () => {
    const { deps, deferred, service } = setup();

    await service.render(subject);

    const key = await cacheKeyOf(drawn);
    expect(deps.cache.get.mock.calls).toEqual([[key]]);
    expect(deps.cache.put.mock.calls).toEqual([[key, PNG]]);
    expect(deferred()).toHaveLength(1);
    expect(await deferred()[0]).toBeUndefined();
  });

  it('answers a cached image without loading a font, drawing or storing', async () => {
    const { deps, service } = setup({ cache: { get: () => okAsync(CACHED), put: () => errAsync(failure('unused')) } });

    expect(await service.render(subject)).toEqual(ok(CACHED));
    expect([deps.loadSlice.mock.calls, deps.draw.mock.calls, deps.defer.mock.calls]).toEqual([[], [], []]);
  });

  it('draws the site name when the font covers nothing of the title', async () => {
    const { deps, service } = setup();

    await service.render({ ...subject, title: '🚀' });

    expect(deps.draw.mock.calls[0]?.[0]).toEqual(cardOf({ ...subject, title: 'bot-2ch' }, ['og-kana', 'og-latin']));
  });

  it('cuts a title that needs too many fonts', async () => {
    const many = parseSlices(Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`s${index}`, `U+${(0x4e00 + index).toString(16)}`])));
    const { deps, service } = setup({ slices: many });
    const title = Array.from({ length: 60 }, (_, index) => String.fromCodePoint(0x4e00 + index)).join('');

    await service.render({ ...subject, title });

    expect(deps.loadSlice).toHaveBeenCalledTimes(MAX_TITLE_SLICES);
  });

  it('still draws when the cache cannot be read, and logs why', async () => {
    const { service } = setup({ cache: { get: () => errAsync(failure('cache down')), put: () => okAsync(undefined) } });

    expect(await service.render(subject)).toEqual(ok(PNG));
    expect(logged.mock.calls).toEqual([['[og-image] cache read failed', new Error('cache down')]]);
  });

  it('answers the image when it cannot be stored, and logs why', async () => {
    const { deferred, service } = setup({ cache: { get: () => okAsync(null), put: () => errAsync(failure('cache full')) } });

    expect(await service.render(subject)).toEqual(ok(PNG));
    await deferred()[0];
    expect(logged.mock.calls).toEqual([['[og-image] cache write failed', new Error('cache full')]]);
  });

  it.each([
    ['a font', { loadSlice: () => errAsync(failure('no font')) }, 'no font'],
    ['the drawing', { draw: () => errAsync(failure('no wasm')) }, 'no wasm'],
  ])('fails as unavailable when %s fails, stores nothing and logs the cause', async (_name, overrides: Partial<OGImageDeps>, message) => {
    const { deps, service } = setup(overrides);

    const result = await service.render(subject);

    expect(result).toEqual(err(new StorageUnavailableError()));
    expect(deps.defer).not.toHaveBeenCalled();
    expect(logged.mock.calls).toEqual([['[og-image] render failed', new Error(message)]]);
  });
});
