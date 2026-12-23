import type { StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { ResultAsync } from 'neverthrow';
import { type FontSlice, parseSlices } from '../services/og-image/slices';
import { fromStorage } from './d1';
import coverage from './og-font-coverage.json';

// LINE Seed JP Bold for the og:image card, as static assets: the build emits every slice and a render reads a few.

export const FONT_SLICES: readonly FontSlice[] = parseSlices(coverage);

// `japanese` is the unsliced font (1.9 MB).
const FILES = import.meta.glob<string>(['../../../node_modules/@fontsource/line-seed-jp/files/line-seed-jp-*-700-normal.woff', '!**/line-seed-jp-japanese-700-normal.woff'], {
  eager: true,
  import: 'default',
  query: '?url&no-inline',
});

const URLS = new Map(Object.entries(FILES).map(([path, url]) => [path.replace(/^.*\/line-seed-jp-(.+)-700-normal\.woff$/, '$1'), url]));

/** The binding ignores the host, but fetch wants an absolute URL. */
const ASSETS_ORIGIN = 'https://assets.invalid';

export class FontSliceError extends Error {
  override readonly name = 'FontSliceError';
}

const readSlice = async (assets: Fetcher | undefined, id: string): Promise<ArrayBuffer> => {
  if (assets === undefined) throw new FontSliceError('the ASSETS binding is not configured');
  const url = URLS.get(id);
  if (url === undefined) throw new FontSliceError(`no font file for slice ${id}`);
  const response = await assets.fetch(new URL(url, ASSETS_ORIGIN).href);
  if (response.status !== 200) throw new FontSliceError(`font slice ${id} answered ${response.status}`);
  return response.arrayBuffer();
};

export const createSliceLoader =
  (assets: Fetcher | undefined) =>
  (id: string): ResultAsync<ArrayBuffer, StorageUnavailableError> =>
    fromStorage(readSlice(assets, id));
