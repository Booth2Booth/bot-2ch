import type { ThreadID } from '@bot-2ch/domain/model';
import { hashKey, type QueryClient } from '@tanstack/react-query';

// A publish or revoke may be answered after its control left the page. It goes through the mutation cache, which all
// controls of the page share, so that the one on the page now hears that it is over and reads the status again.

/** One that is never answered would hold back every later write of the thread, a revoke of a live link included. */
const WRITE_LIMIT_MS = 15_000;

const writeKeyOf = (threadID: ThreadID) => ['share-write', threadID] as const;

/**
 * Sends a publish or revoke of the thread, once the one before it is over: the server handles them in the order pressed.
 * `ends` is the link a revoke names. Offline, it fails at once like any other request here, instead of waiting. The signal aborts the request at its time limit.
 */
export const writeShare = async <T>(queryClient: QueryClient, threadID: ThreadID, send: (signal: AbortSignal) => Promise<T>, ends?: string): Promise<T> =>
  queryClient
    .getMutationCache()
    .build<T, Error, void, unknown>(queryClient, {
      mutationKey: writeKeyOf(threadID),
      meta: { ends },
      mutationFn: async () => send(AbortSignal.timeout(WRITE_LIMIT_MS)),
      scope: { id: hashKey(writeKeyOf(threadID)) },
      networkMode: 'always',
      retry: false,
    })
    .execute();

/** Calls back when a publish or revoke of the thread is over, answered or not, just before its own control hears of it. `ended`: the link an answered revoke named. */
export const onShareWritten = (queryClient: QueryClient, threadID: ThreadID, listener: (ended: string | undefined) => void): (() => void) => {
  const key = hashKey(writeKeyOf(threadID));
  return queryClient.getMutationCache().subscribe((event) => {
    if (event.type !== 'updated' || (event.action.type !== 'success' && event.action.type !== 'error')) return;
    const { mutationKey, meta } = event.mutation.options;
    if (mutationKey === undefined || hashKey(mutationKey) !== key) return;
    listener(event.action.type === 'success' && typeof meta?.ends === 'string' ? meta.ends : undefined);
  });
};
