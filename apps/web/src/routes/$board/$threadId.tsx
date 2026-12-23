import type { ThreadID } from '@bot-2ch/domain/model';
import { boardSlugSchema, threadIDSchema } from '@bot-2ch/domain/schemas';
import { createFileRoute } from '@tanstack/react-router';
import { useMemo } from 'react';
import { PageMain } from '../../components/page-main';
import { QueryBoundary } from '../../components/query-boundary';
import { threadPostsQueryOptions, threadShareQueryOptions, viewerQueryOptions } from '../../features/api/queries';
import { tryOnce } from '../../features/api/query-client';
import { threadDigestQueryOptions } from '../../features/api/thread-digest';
import { createCodeHighlighter } from '../../features/markdown/highlight/highlighter';
import { once } from '../../features/markdown/highlight/once';
import { createPostShiki } from '../../features/markdown/highlight/shiki';
import { CodeHighlighterProvider } from '../../features/markdown/highlight-context';
import { pageTitle, parseOrNotFound, rethrowNotFound } from '../../features/route/page';
import { latestThread } from '../../features/thread/cache';
import { ThreadSkeleton, ThreadView } from '../../features/thread/thread-view';
import type { RouterContext } from '../../router';

/** One highlighter per isolate (SSR) or page (browser), made when a thread is first rendered; it holds no request data. */
const postHighlighter = once(() => createCodeHighlighter(createPostShiki()));

// key: the follow driver is built from the first render's posts, so another thread gets a fresh view.
const ThreadPage = () => {
  const { threadId } = Route.useParams();
  const resetKeys = useMemo(() => [threadId], [threadId]);
  return (
    <PageMain>
      <CodeHighlighterProvider highlighter={postHighlighter()}>
        <QueryBoundary fallback={<ThreadSkeleton />} resetKeys={resetKeys}>
          <ThreadView key={threadId} threadID={threadId} />
        </QueryBoundary>
      </CodeHighlighterProvider>
    </PageMain>
  );
};

const loadTitle = async (context: RouterContext, threadID: ThreadID): Promise<{ readonly title: string | undefined }> => {
  try {
    const data = await context.queryClient.ensureQueryData(tryOnce(threadPostsQueryOptions(context.api, threadID)));
    return { title: latestThread(data)?.title };
  } catch (error) {
    return rethrowNotFound(error);
  }
};

/** The public link, the viewer (admin or not) and what the digest covers are read beside the posts for the header; prefetchQuery never throws, so they cannot fail the page. */
const loadThread = async (context: RouterContext, threadID: ThreadID): Promise<{ readonly title: string | undefined }> => {
  const shareRead = context.queryClient.prefetchQuery(threadShareQueryOptions(context.api, threadID));
  const viewerRead = context.queryClient.prefetchQuery(tryOnce(viewerQueryOptions(context.api)));
  const digestRead = context.queryClient.prefetchQuery(threadDigestQueryOptions(context.api, threadID));
  const page = await loadTitle(context, threadID);
  await shareRead;
  await viewerRead;
  await digestRead;
  return page;
};

export const Route = createFileRoute('/$board/$threadId')({
  params: {
    parse: (raw) => ({ board: parseOrNotFound(boardSlugSchema, raw.board), threadId: parseOrNotFound(threadIDSchema, raw.threadId) }),
    stringify: ({ board, threadId }) => ({ board, threadId }),
  },
  loader: async ({ context, params }) => loadThread(context, params.threadId),
  // The document carries the public URL (SSR), as GET /api/threads/:id/share does.
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: ({ loaderData }) => ({ meta: [{ title: pageTitle(loaderData?.title) }] }),
  component: ThreadPage,
});
