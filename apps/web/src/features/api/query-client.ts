import { QueryClient, isServer } from '@tanstack/react-query';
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

/** The milliseconds a refused reader still has to wait from the refusal; 0 for any other failure. */
export const refusalMs = (error: unknown): number => (isRefused(error) ? (error.retryAfterSeconds ?? 0) * 1000 : 0);

type FailedQuery = { readonly state: { readonly error: unknown; readonly errorUpdatedAt: number } };

export const isWaitingOut = ({ state }: FailedQuery): boolean => Date.now() < state.errorUpdatedAt + refusalMs(state.error);

/** Whether a refetch nobody asked for (focus, a timer, a signal) may go out now. */
export const refetchUnlessWaiting = (query: FailedQuery): boolean => !isWaitingOut(query);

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
