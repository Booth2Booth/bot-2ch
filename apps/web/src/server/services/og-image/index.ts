import type { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { okAsync, ResultAsync } from 'neverthrow';
import { SITE_NAME } from '../../../config/site-name';
import type { OGImageService } from '../types';
import { cacheKeyOf } from './cache-key';
import { type CardContent, type CardNode, cardOf, cardText } from './card';
import { type FontSlice, pickSlices } from './slices';
import { drawableTitle, fitSlices } from './title';

// The share page's og:image (docs/superpowers/plans/2026-12-23-share-og-image.md).

type Storage<T> = ResultAsync<T, StorageUnavailableError>;

/** satori uses only the first of the fonts that share a name, so every slice has a name of its own. */
export type CardFont = { readonly name: string; readonly data: ArrayBuffer };

export type OGImageDeps = {
  readonly slices: readonly FontSlice[];
  readonly loadSlice: (id: string) => Storage<ArrayBuffer>;
  readonly draw: (card: CardNode, fonts: readonly CardFont[]) => Storage<Uint8Array<ArrayBuffer>>;
  /** Best effort: a failure costs a render, never the answer. */
  readonly cache: {
    readonly get: (key: string) => Storage<Uint8Array<ArrayBuffer> | null>;
    readonly put: (key: string, png: Uint8Array<ArrayBuffer>) => Storage<void>;
  };
  readonly defer: (promise: Promise<unknown>) => void;
};

const logCause =
  (label: string) =>
  (error: StorageUnavailableError): void =>
    console.error(`[og-image] ${label}`, error.cause);

const loadFont = (deps: OGImageDeps, { id }: FontSlice): Storage<CardFont> => deps.loadSlice(id).map((data) => ({ name: `og-${id}`, data }));

const drawCard = (deps: OGImageDeps, content: CardContent): Storage<Uint8Array<ArrayBuffer>> =>
  ResultAsync.combine(pickSlices(deps.slices, cardText(content)).map((slice) => loadFont(deps, slice))).andThen((fonts) =>
    deps.draw(
      cardOf(
        content,
        fonts.map(({ name }) => name),
      ),
      fonts,
    ),
  );

const readCache = (deps: OGImageDeps, key: string): Storage<Uint8Array<ArrayBuffer> | null> =>
  deps.cache
    .get(key)
    .orTee(logCause('cache read failed'))
    .orElse(() => okAsync(null));

const drawAndStore = (deps: OGImageDeps, key: string, content: CardContent): Storage<Uint8Array<ArrayBuffer>> =>
  drawCard(deps, content)
    .orTee(logCause('render failed'))
    .andTee((png) => deps.defer(deps.cache.put(key, png).match(() => undefined, logCause('cache write failed'))));

export const createOGImageService = (deps: OGImageDeps): OGImageService => ({
  render: (subject) => {
    const content = { ...subject, title: fitSlices(deps.slices, drawableTitle(deps.slices, subject.title, SITE_NAME)) };
    return ResultAsync.fromSafePromise<string, StorageUnavailableError>(cacheKeyOf(content)).andThen((key) =>
      readCache(deps, key).andThen((cached) => (cached === null ? drawAndStore(deps, key, content) : okAsync(cached))),
    );
  },
});
