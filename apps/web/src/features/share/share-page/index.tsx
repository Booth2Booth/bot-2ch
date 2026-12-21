import { QueryClientProvider } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { PageMain } from '../../../components/page-main';
import { QueryBoundary } from '../../../components/query-boundary';
import { ApiClientProvider } from '../../api/api-context';
import type { ApiFetch } from '../../api/client';
import { createCodeHighlighter } from '../../markdown/highlight/highlighter';
import { once } from '../../markdown/highlight/once';
import { createPostShiki } from '../../markdown/highlight/shiki';
import { CodeHighlighterProvider } from '../../markdown/highlight-context';
import { ThreadSkeleton, ThreadView } from '../../thread/thread-view';
import { type SharedThread, createShareClient, sharePolicy, sharedThreadCache } from '../share-thread';
import { ViewPolicyProvider } from '../view-policy';

/** One highlighter per isolate (SSR) or page (browser); it holds no request data. */
const postHighlighter = once(() => createCodeHighlighter(createPostShiki()));

export type SharePageProps = {
  readonly token: string;
  /** The loader's read: the thread it names and its head page. */
  readonly shared: SharedThread;
  /** The page's fetch; the share client sends only the thread's reads through it. */
  readonly fetch: ApiFetch;
};

/** A shared thread, read only and as it is now: its own cache and client, files from the share path, no live updates. */
export const SharePage = ({ token, shared, fetch }: SharePageProps) => {
  const [cache] = useState(() => sharedThreadCache(shared));
  const client = useMemo(() => createShareClient(token, fetch), [token, fetch]);
  const policy = useMemo(() => sharePolicy(token), [token]);
  const resetKeys = useMemo(() => [token], [token]);
  return (
    <QueryClientProvider client={cache}>
      <ApiClientProvider client={client}>
        <ViewPolicyProvider policy={policy}>
          <PageMain>
            <CodeHighlighterProvider highlighter={postHighlighter()}>
              <QueryBoundary fallback={<ThreadSkeleton />} resetKeys={resetKeys}>
                <ThreadView threadID={shared.threadID} />
              </QueryBoundary>
            </CodeHighlighterProvider>
          </PageMain>
        </ViewPolicyProvider>
      </ApiClientProvider>
    </QueryClientProvider>
  );
};

/** An unknown token, a withdrawn share, or a deleted thread: all the same, and no link into the board. */
export const ShareNotFound = () => (
  <PageMain>
    <h1 lang="en">This link is not shared</h1>
    <p lang="en">The link is wrong, or the thread is no longer shared.</p>
  </PageMain>
);
