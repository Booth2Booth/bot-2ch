import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { isRefused, isWaitingOut } from '../features/api/query-client';
import type { PullOutcome } from './stream-driver';

export type PulledQuery = { readonly queryKey: QueryKey; readonly exact?: boolean };

/** Any other failure stays in the query's state, where its view reads it. */
const refetch = async (queryClient: QueryClient, query: PulledQuery): Promise<void> => {
  try {
    await queryClient.invalidateQueries(query, { throwOnError: true });
  } catch (error) {
    if (isRefused(error)) throw error;
  }
};

/**
 * Reads the queries again, one after another. Fails when one is refused, and without reading any while one waits out
 * its refusal, so the stream's backoff pulls again: an idle stream would never get what it missed meanwhile.
 */
export const pullQueries = async (queryClient: QueryClient, queries: readonly PulledQuery[]): Promise<PullOutcome> => {
  const waiting = queries.flatMap((query) => queryClient.getQueryCache().findAll(query)).find(isWaitingOut);
  if (waiting !== undefined) throw waiting.state.error;
  for (const query of queries) await refetch(queryClient, query);
  return { hasMore: false };
};
