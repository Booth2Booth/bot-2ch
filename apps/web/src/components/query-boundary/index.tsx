import { ErrorFallback } from '@bot-2ch/ui/error-fallback';
import { useQueryErrorResetBoundary } from '@tanstack/react-query';
import { type ReactNode, Suspense } from 'react';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { refusedWords } from '../../features/api/query-client';

export type QueryBoundaryProps = {
  /** A hook-free skeleton the size of the content. */
  readonly fallback: ReactNode;
  /** Values that reset the boundary when they change (route params). */
  readonly resetKeys: readonly unknown[];
  readonly children: ReactNode;
};

/** What ErrorFallback prints for a refused read: the words alone, no stack trace. */
class RefusedNotice extends Error {
  override readonly stack = '';
}

const Failure = ({ error, resetErrorBoundary }: FallbackProps) => {
  const refused = refusedWords(error);
  return <ErrorFallback error={refused === undefined ? error : new RefusedNotice(refused)} resetErrorBoundary={resetErrorBoundary} />;
};

/** ErrorBoundary + Suspense for one suspending region; a retry also resets the failed queries. */
export const QueryBoundary = ({ fallback, resetKeys, children }: QueryBoundaryProps) => {
  const { reset } = useQueryErrorResetBoundary();
  return (
    <ErrorBoundary FallbackComponent={Failure} onReset={reset} resetKeys={resetKeys as unknown[]}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </ErrorBoundary>
  );
};
