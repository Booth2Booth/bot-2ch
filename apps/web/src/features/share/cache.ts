import type { FetchQueryOptions, Query, QueryClient } from '@tanstack/react-query';
import type { PublishedThreads } from '../../server/services/types';
import { tryOnce } from '../api/query-client';

// The cache entry of the published threads page (/shared).

/** `unavailable`: this deployment has no share host, so there is nothing to list. */
export type SharesAnswer = ({ readonly kind: 'listed' } & PublishedThreads) | { readonly kind: 'unavailable' };

export const sharesKey = ['shares'] as const;

const withoutShare = (answer: SharesAnswer | undefined, url: string): SharesAnswer | undefined =>
  answer?.kind === 'listed' ? { ...answer, shares: answer.shares.filter((share) => share.url !== url) } : answer;

/**
 * After a revoke. A read that left before it is cancelled first: its answer would bring the row back,
 * and a row waiting for it reads again (it rejects, where the default revert would resolve it with the old list).
 */
export const forgetShare = async (queryClient: QueryClient, url: string): Promise<void> => {
  await queryClient.cancelQueries({ queryKey: sharesKey }, { revert: false });
  queryClient.setQueryData<SharesAnswer>(sharesKey, (answer) => withoutShare(answer, url));
  void queryClient.invalidateQueries({ queryKey: sharesKey });
};

/** The failure stays in the query's state, and goes to whoever waits for the read. */
const readAgain = async (query: Query): Promise<void> => {
  try {
    await query.fetch();
  } catch {
    return;
  }
};

/**
 * After a publish or revoke outside the list, answered or not: the list may miss the new link or still hold the ended one.
 * So may a read already out: it is replaced, and whoever waits for it (a route loader) gets the new answer (`silent`).
 */
export const outdateShares = (queryClient: QueryClient): void => {
  const query = queryClient.getQueryCache().find({ queryKey: sharesKey });
  if (query === undefined || query.state.fetchStatus === 'idle') {
    void queryClient.invalidateQueries({ queryKey: sharesKey });
    return;
  }
  void query.cancel({ revert: true, silent: true });
  void readAgain(query);
};

type SharesQuery = FetchQueryOptions<SharesAnswer, Error, SharesAnswer, typeof sharesKey>;

/**
 * Reads the list again after a revoke of `url` got no answer: the link if it is still listed, else null. A read already
 * out may be older than the revoke, so it is replaced; whoever waits for that one gets the new answer (`silent`).
 */
export const rereadShare = async (queryClient: QueryClient, options: SharesQuery, url: string): Promise<{ readonly url: string } | null> => {
  void queryClient.cancelQueries({ queryKey: sharesKey }, { silent: true });
  const answer = await queryClient.fetchQuery(tryOnce(options));
  return answer.kind === 'listed' && answer.shares.some((share) => share.url === url) ? { url } : null;
};
