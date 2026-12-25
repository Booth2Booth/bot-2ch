import { MAX_RENDER_CHARS } from '@bot-2ch/domain/markdown-policy';
import type { ThreadID } from '@bot-2ch/domain/model';
import { threadIDSchema } from '@bot-2ch/domain/schemas';
import type { QueryClient } from '@tanstack/react-query';
import { type ApiClient, type ApiFetch, createApiClient, readPosts } from '../api/client';
import { createQueryClient } from '../api/query-client';
import { createShareApiFetch } from '../api/share-fetch';
import type { ShownThreadPosts } from '../../server/services/types';
import { type ThreadPostsData, threadPostsKey } from '../thread/cache';
import type { ViewPolicy } from './view-policy';

// The share page knows its token, not its thread: the share host answers for the token, and the head page names the
// thread. Its reads go through a cache of its own, so they never mix with the main host's.

/** Any ID: the share fetch drops the thread segment of the path. */
const UNNAMED_THREAD = threadIDSchema.parse('00000000000000000000000000');

export type SharedThread = { readonly threadID: ThreadID; readonly title: string; readonly head: ShownThreadPosts };

export const createShareClient = (token: string, fetch: ApiFetch): ApiClient => createApiClient(createShareApiFetch(token, fetch));

export const loadSharedThread = async (client: ApiClient): Promise<SharedThread> => {
  const head = await readPosts(client, UNNAMED_THREAD, { kind: 'head' }, MAX_RENDER_CHARS);
  return { threadID: head.thread.id, title: head.thread.title, head };
};

/** A new cache with the loader's head page where the thread view reads it (no read on hydration). */
export const sharedThreadCache = (shared: SharedThread): QueryClient => {
  const cache = createQueryClient();
  const data: ThreadPostsData = { pages: [shared.head], pageParams: [{ kind: 'head' }] };
  cache.setQueryData(threadPostsKey(shared.threadID), data);
  return cache;
};

export const sharePolicy = (token: string): ViewPolicy => ({
  fileURL: (id) => `/s/${encodeURIComponent(token)}/files/${id}`,
  tripLinks: false,
  live: false,
  publishControls: false,
  adminControls: false,
  backButton: false,
  digest: false,
  mayWithhold: true,
});
