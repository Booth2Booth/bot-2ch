import type { FetchQueryOptions, QueryClient, QueryKey } from '@tanstack/react-query';
import type { HotSort } from '@bot-2ch/domain/hot';
import { homeHot } from '../home/home-layout';
import type { ApiClient } from './client';
import { sharesQueryOptions } from './queries';
import { boardActivityQueryOptions, hotQueryOptions } from './social';
import type { HotParams } from './social';

// Loaders of pages made of independent blocks (`/`, `/hot`, `/shared`): prefetchQuery warms the cache for SSR but never throws,
// so one failing block (a 429, D1 down) shows its own QueryBoundary instead of failing the whole page.

type LoaderContext = { readonly queryClient: QueryClient; readonly api: ApiClient; readonly preload: boolean };

/**
 * The router keeps this loader's preload as a success, so arrival does not run it again, and a suspense query throws a
 * failure it finds in the cache without reading. Forgetting a preload's failure makes the block read on arrival.
 */
const warmBlock = async <TData, TKey extends QueryKey>({ queryClient, preload }: LoaderContext, options: FetchQueryOptions<TData, Error, TData, TKey>): Promise<void> => {
  await queryClient.prefetchQuery(options);
  if (!preload) return;
  const { queryKey } = options;
  queryClient.removeQueries({ queryKey, exact: true, predicate: ({ state }) => state.status === 'error' && state.data === undefined });
};

export const loadHome = async (context: LoaderContext, sort: HotSort): Promise<void> => {
  await warmBlock(context, boardActivityQueryOptions(context.api));
  await warmBlock(context, hotQueryOptions(context.api, homeHot(sort)));
};

export const loadHot = async (context: LoaderContext, params: HotParams): Promise<void> => {
  await warmBlock(context, hotQueryOptions(context.api, params));
  await warmBlock(context, boardActivityQueryOptions(context.api));
};

export const loadShared = async (context: LoaderContext): Promise<void> => {
  await warmBlock(context, sharesQueryOptions(context.api));
};
