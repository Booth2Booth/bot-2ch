import type { BoardSlug, ThreadID } from '@bot-2ch/domain/model';
import { boardSlugSchema, threadIDSchema } from '@bot-2ch/domain/schemas';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMemo } from 'react';
import { PageMain } from '../../components/page-main';
import { QueryBoundary } from '../../components/query-boundary';
import { getThread } from '../../features/api/client';
import { threadPostsQueryOptions, threadShareQueryOptions, viewerQueryOptions } from '../../features/api/queries';
import { tryOnce } from '../../features/api/query-client';
import { threadDigestQueryOptions } from '../../features/api/thread-digest';
import { createCodeHighlighter } from '../../features/markdown/highlight/highlighter';
import { once } from '../../features/markdown/highlight/once';
import { createPostShiki } from '../../features/markdown/highlight/shiki';
import { CodeHighlighterProvider } from '../../features/markdown/highlight-context';
import { canonicalBoard } from '../../features/route/canonical-board';
import { pageTitle, parseOrNotFound, rethrowNotFound } from '../../features/route/page';
import { latestThread, relocateThread, type ThreadPostsData, threadPostsKey } from '../../features/thread/cache';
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

const cachedBoard = (context: RouterContext, threadID: ThreadID): BoardSlug | undefined => {
  const data = context.queryClient.getQueryData<ThreadPostsData>(threadPostsKey(threadID));
  return data === undefined ? undefined : latestThread(data)?.board;
};

/** The thread's board as the server has it now, written into the loaded posts: a refetch would drop the ranges read. */
const readBoard = async (context: RouterContext, threadID: ThreadID): Promise<BoardSlug> => {
  const { board } = await getThread(context.api, threadID);
  context.queryClient.setQueryData<ThreadPostsData>(threadPostsKey(threadID), (data) => (data === undefined ? data : relocateThread(data, board)));
  return board;
};

const movedTo = async (context: RouterContext, threadID: ThreadID, board: BoardSlug): Promise<BoardSlug | undefined> => {
  try {
    return await canonicalBoard({ cached: cachedBoard(context, threadID), read: async () => readBoard(context, threadID) }, board);
  } catch (error) {
    return rethrowNotFound(error);
  }
};

/** A moved thread answers its old URL with its new one. 307, never cached: it can be moved back. */
const loadOnItsBoard = async (context: RouterContext, board: BoardSlug, threadID: ThreadID): Promise<{ readonly title: string | undefined }> => {
  const page = await loadThread(context, threadID);
  const current = await movedTo(context, threadID, board);
  if (current === undefined) return page;
  // Values, not functions: Start refuses functional search and hash during SSR.
  throw redirect({
    to: '/$board/$threadId',
    params: { board: current, threadId: threadID },
    search: true,
    hash: true,
    replace: true,
    statusCode: 307,
    headers: { 'Cache-Control': 'private, no-store' },
  });
};

export const Route = createFileRoute('/$board/$threadId')({
  params: {
    parse: (raw) => ({ board: parseOrNotFound(boardSlugSchema, raw.board), threadId: parseOrNotFound(threadIDSchema, raw.threadId) }),
    stringify: ({ board, threadId }) => ({ board, threadId }),
  },
  loader: async ({ context, params }) => loadOnItsBoard(context, params.board, params.threadId),
  // The document carries the public URL (SSR), as GET /api/threads/:id/share does.
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: ({ loaderData }) => ({ meta: [{ title: pageTitle(loaderData?.title) }] }),
  component: ThreadPage,
});
