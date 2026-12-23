import type { QueryClient } from '@tanstack/react-query';
import type { PublishedThreads } from '../../server/services/types';

// The cache entry of the published threads page (/shared).

/** `unavailable`: this deployment has no share host, so there is nothing to list. */
export type SharesAnswer = ({ readonly kind: 'listed' } & PublishedThreads) | { readonly kind: 'unavailable' };

export const sharesKey = ['shares'] as const;

const withoutShare = (answer: SharesAnswer | undefined, url: string): SharesAnswer | undefined =>
  answer?.kind === 'listed' ? { ...answer, shares: answer.shares.filter((share) => share.url !== url) } : answer;

/** After a revoke. A read that left before it is cancelled first: its answer would bring the row back. */
export const forgetShare = async (queryClient: QueryClient, url: string): Promise<void> => {
  await queryClient.cancelQueries({ queryKey: sharesKey });
  queryClient.setQueryData<SharesAnswer>(sharesKey, (answer) => withoutShare(answer, url));
  void queryClient.invalidateQueries({ queryKey: sharesKey });
};
