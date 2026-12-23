import type { BoardSlug, Post, PostNo, ThreadID } from '@bot-2ch/domain/model';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { type ApiClient, deleteBoard, deletePost, deleteThread } from '../../api/client';
import { boardQueryKey, postQueryKey } from '../../api/queries';
import { BOARD_ACTIVITY_KEY } from '../../api/social';
import { type ThreadPostsData, findLoadedPost, markThreadDeleted, replacePost, threadPostsKey } from '../../thread/cache';
import type { DeleteTarget, Deletion } from './machine';

// What deleting a board, a thread or a post means outside the dialog: the request, the caches, and the page to go to.

export const removeTarget = async (client: ApiClient, { target, reason }: Deletion): Promise<void> => {
  switch (target.kind) {
    case 'board':
      return deleteBoard(client, target.board, reason);
    case 'thread':
      return deleteThread(client, target.threadID, reason);
    case 'post':
      return deletePost(client, target.threadID, target.no, reason);
    default: {
      const _exhaustive: never = target;
      return _exhaustive;
    }
  }
};

/** Every 勢い ranking (hotQueryOptions keys start with it): `/` shows one. */
const HOT_KEY = ['hot'] as const;

/** Read again where they are next shown, not on the page that is going away. */
const staleLater = (cache: QueryClient, keys: readonly QueryKey[]): void => {
  for (const queryKey of keys) void cache.invalidateQueries({ queryKey, refetchType: 'none' });
};

const forgetThread = (cache: QueryClient, threadID: ThreadID, board: BoardSlug, now: number): void => {
  // Dropped, not stale: the board opens next and must not draw the thread once more.
  cache.removeQueries({ queryKey: [...boardQueryKey(board), 'threads'] });
  staleLater(cache, [HOT_KEY, BOARD_ACTIVITY_KEY]);
  cache.setQueryData<ThreadPostsData>(threadPostsKey(threadID), (data) => (data === undefined ? data : markThreadDeleted(data, now)));
};

const forgetPost = (cache: QueryClient, { threadID, no, reason }: { readonly threadID: ThreadID; readonly no: PostNo; readonly reason: string }, now: number): void => {
  const gone = (post: Post): Post => ({ ...post, state: { kind: 'deleted', deletedAt: now, reason } });
  cache.setQueryData<ThreadPostsData>(threadPostsKey(threadID), (data) => {
    const post = findLoadedPost(data, no);
    return data === undefined || post === undefined ? data : replacePost(data, gone(post));
  });
  cache.setQueryData<Post>(postQueryKey(threadID, no), (post) => (post === undefined ? post : gone(post)));
};

export const forgetDeleted = (cache: QueryClient, { target, reason }: Deletion, now: number): void => {
  switch (target.kind) {
    case 'board':
      staleLater(cache, [HOT_KEY, BOARD_ACTIVITY_KEY, boardQueryKey(target.board)]);
      return;
    case 'thread':
      forgetThread(cache, target.threadID, target.board, now);
      return;
    case 'post':
      forgetPost(cache, { threadID: target.threadID, no: target.no, reason }, now);
      return;
    default: {
      const _exhaustive: never = target;
      return _exhaustive;
    }
  }
};

export type PlaceAfter = { readonly to: '/' } | { readonly to: '/$board'; readonly params: { readonly board: BoardSlug } };

/** Where the reader goes when the target took its page with it; a post leaves them where they are. */
export const placeAfter = (target: DeleteTarget): PlaceAfter | undefined => {
  switch (target.kind) {
    case 'board':
      return { to: '/' };
    case 'thread':
      return { to: '/$board', params: { board: target.board } };
    case 'post':
      return undefined;
    default: {
      const _exhaustive: never = target;
      return _exhaustive;
    }
  }
};
