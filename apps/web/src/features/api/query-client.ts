import { QueryClient, isServer, notifyManager } from '@tanstack/react-query';
import type { QueryKey } from '@tanstack/react-query';
import { ApiError } from './client';

// How every query of the pages behaves when a read fails.

const MAX_RETRIES = 3;

/** The server turned the read away because this reader has read too much. */
export const isRefused = (error: unknown): error is ApiError => error instanceof ApiError && error.status === 429;

const isGone = (error: Error): boolean => error instanceof ApiError && error.status === 404;

/** TanStack Query's defaults (three retries in the browser, none during SSR), except for the answers a retry cannot change. */
export const retryUnlessFinal =
  (onServer: boolean) =>
  (failureCount: number, error: Error): boolean =>
    !onServer && !isGone(error) && !isRefused(error) && failureCount < MAX_RETRIES;

/** For a loader: the page waits for it, so a failed read shows at once instead of after its retries. */
export const tryOnce = <T extends object>(options: T): T & { readonly retry: false } => ({ ...options, retry: false });

/** The wait of a refusal that names none. */
const DEFAULT_WAIT_SECONDS = 60;

/** The milliseconds a refused reader still has to wait from the refusal; 0 for any other failure. */
export const refusalMs = (error: unknown): number => (isRefused(error) ? (error.retryAfterSeconds ?? DEFAULT_WAIT_SECONDS) * 1000 : 0);

type FailedQuery = { readonly state: { readonly error: unknown; readonly errorUpdatedAt: number } };

/** A refusal in the future means the clock was set back, which says nothing about the wait: it does not count. */
export const isWaitingOut = ({ state }: FailedQuery): boolean => {
  const elapsedMs = Date.now() - state.errorUpdatedAt;
  return elapsedMs >= 0 && elapsedMs < refusalMs(state.error);
};

/** Whether a refetch nobody asked for (focus, a timer, a signal) may go out now. */
export const refetchUnlessWaiting = (query: FailedQuery): boolean => !isWaitingOut(query);

/** Writes into an entry from outside its read. A plain write clears the failure, and with it the wait of a refused read. */
export const writeKeepingWait = <T>(queryClient: QueryClient, queryKey: QueryKey, update: (cached: T | undefined) => T | undefined): void =>
  notifyManager.batch(() => {
    const query = queryClient.getQueryCache().find({ queryKey });
    const before = query?.state;
    queryClient.setQueryData<T>(queryKey, update);
    if (query === undefined || before === undefined || !isWaitingOut({ state: before })) return;
    query.setState({ status: before.status, error: before.error, errorUpdatedAt: before.errorUpdatedAt });
  });

export const createQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: retryUnlessFinal(isServer), refetchOnWindowFocus: refetchUnlessWaiting, refetchOnReconnect: refetchUnlessWaiting },
    },
  });

const waitWords = (seconds: number | undefined): string => {
  if (seconds === undefined) return '少し';
  return seconds < 60 ? `${seconds} 秒ほど` : `${Math.ceil(seconds / 60)} 分ほど`;
};

/** What the page says of a refused read; undefined for any other failure. */
export const refusedWords = (error: unknown): string | undefined =>
  isRefused(error) ? `読み込みが多すぎます。${waitWords(error.retryAfterSeconds)}待ってから、もう一度読み込んでください。` : undefined;
