import { useRouter } from '@tanstack/react-router';
import type { ErrorComponentProps } from '@tanstack/react-router';
import { useCallback } from 'react';
import { Button, Link } from 'react-aria-components';
import { refusedWords } from '../../features/api/query-client';
import { PageMain } from '../page-main';
import * as styles from './styles.css';

// The router's not-found and error screens (root route and createRouter defaults), in the site's own layout instead
// of TanStack's built-in ones.

export const NotFound = () => (
  <PageMain>
    <h1 lang="en">Page not found</h1>
    <p lang="en">
      The board or thread was deleted, or the URL is wrong. <Link href="/">Back to the boards</Link>
    </p>
  </PageMain>
);

/** `reset` alone would throw the failed loader's error again; invalidating runs the loader and resets the boundary too. */
export const RouteError = ({ error }: ErrorComponentProps) => {
  const router = useRouter();
  const handleRetry = useCallback(async () => {
    try {
      await router.invalidate();
    } catch (failure) {
      console.error('[route] try again', failure);
    }
  }, [router]);
  const refused = refusedWords(error);
  return (
    <PageMain>
      <h1 lang="en">Could not load this page</h1>
      {refused === undefined ? <p lang="en">Wait a moment and try again.</p> : <p lang="ja">{refused}</p>}
      <Button className={styles.retry} onPress={handleRetry} lang="en">
        Try again
      </Button>
    </PageMain>
  );
};
