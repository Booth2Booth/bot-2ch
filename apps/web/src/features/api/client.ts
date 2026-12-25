import type { Board, BoardSlug, EpochMillis, Page, PageCursor, ShownPost, PostNo, Thread, ThreadID, ThreadSort } from '@bot-2ch/domain/model';
import type { Topic, TopicDays, TopicID } from '@bot-2ch/domain/thread-topic';
import { hc } from 'hono/client';
import { z } from 'zod';
import type { AppType } from '../../server/app';
import { CSRF_HEADER } from '../../server/csrf-header';
import type { PostChunk, PublishedThreads, SearchPage, ShareLink, ShownThreadPosts } from '../../server/services/types';

// Typed REST client for the UI (design spec §3.1 /api/*). The fetch is injected: the browser's
// fetch, or during SSR the in-process one that server.ts passes through the Start request context.

export type ApiFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** A non-2xx answer; `code` is the body's `error` (a DomainErrorCode, NOT_FOUND, …) or `UNKNOWN`. */
export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    readonly status: number,
    readonly code: string,
    /** The seconds of `Retry-After`: how long a refused (429) reader should wait. */
    readonly retryAfterSeconds?: number,
  ) {
    super(`API request failed: ${status} ${code}`);
  }
}

export const createApiClient = (fetch: ApiFetch) => hc<AppType>('/', { fetch });

export type ApiClient = ReturnType<typeof createApiClient>;

/**
 * The posts a read of the thread view asks for: head (the first page from >>1) and after (a forward gap read bounded
 * by `until`, or the realtime pull) ascending; tail and before (backward gap reads, Latest) newest first.
 */
export type PostsWindow =
  | { readonly kind: 'head' }
  | { readonly kind: 'tail' }
  | { readonly kind: 'before'; readonly before: PostNo }
  | { readonly kind: 'after'; readonly after: PostNo; readonly until?: PostNo };

/** Posts per page of the thread view. */
export const POSTS_PAGE_SIZE = 50;

type Answer = { readonly status: number; readonly headers: Headers; json(): Promise<unknown> };

const ErrorBodySchema = z.object({ error: z.string() });

const bodyOf = async (response: Answer): Promise<unknown> => {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
};

const errorCode = async (response: Answer): Promise<string> => {
  const parsed = ErrorBodySchema.safeParse(await bodyOf(response));
  return parsed.success ? parsed.data.error : 'UNKNOWN';
};

/** The longest wait a page keeps: setTimeout overflows after 24 days, and fires at once. */
const MAX_RETRY_AFTER_SECONDS = 86_400;

/** Our server sends whole seconds; the header's other form, a date, names no wait here. */
const retryAfterSeconds = (headers: Headers): number | undefined => {
  const value = headers.get('retry-after');
  return value !== null && /^\d+$/.test(value) ? Math.min(Number(value), MAX_RETRY_AFTER_SECONDS) : undefined;
};

/** The query boundary: TanStack Query wants a throw, so a failed answer becomes an ApiError. */
export const failure = async (response: Answer): Promise<ApiError> => new ApiError(response.status, await errorCode(response), retryAfterSeconds(response.headers));

const windowQuery = (window: PostsWindow, maxChars: number) => {
  const common = { limit: String(POSTS_PAGE_SIZE), max_chars: String(maxChars) };
  switch (window.kind) {
    case 'head':
      return common;
    case 'tail':
      return { ...common, tail: '1' as const, order: 'desc' as const };
    case 'before':
      return { ...common, before: String(window.before), order: 'desc' as const };
    case 'after':
      return window.until === undefined ? { ...common, after: String(window.after) } : { ...common, after: String(window.after), until: String(window.until) };
    default: {
      const _exhaustive: never = window;
      return _exhaustive;
    }
  }
};

export const listBoards = async (client: ApiClient, cursor?: PageCursor): Promise<Page<Board>> => {
  const response = await client.api.boards.$get({ query: { cursor } });
  switch (response.status) {
    case 200:
      return response.json();
    default:
      throw await failure(response);
  }
};

export const getBoard = async (client: ApiClient, slug: BoardSlug): Promise<Board> => {
  const response = await client.api.boards[':slug'].$get({ param: { slug } });
  switch (response.status) {
    case 200:
      return response.json();
    default:
      throw await failure(response);
  }
};

/** What the page may show this viewer: only whether the admin controls appear (the server still checks). */
export type Viewer = { readonly admin: boolean };

export const getViewer = async (client: ApiClient): Promise<Viewer> => {
  const response = await client.api.viewer.$get();
  switch (response.status) {
    case 200:
      return response.json();
    default:
      throw await failure(response);
  }
};

/** The browser adds the Origin; the header and the JSON body make it a request a cross-site form cannot send. */
export const deleteBoard = async (client: ApiClient, slug: BoardSlug, reason: string): Promise<void> => {
  const response = await client.api.boards[':slug'].$delete({ param: { slug }, json: { reason } }, { headers: { [CSRF_HEADER]: '1' } });
  switch (response.status) {
    case 200:
      return;
    default:
      throw await failure(response);
  }
};

/** Admins only, like deleteBoard: the thread with its posts. */
export const deleteThread = async (client: ApiClient, threadID: ThreadID, reason: string): Promise<void> => {
  const response = await client.api.threads[':id'].$delete({ param: { id: threadID }, json: { reason } }, { headers: { [CSRF_HEADER]: '1' } });
  switch (response.status) {
    case 200:
      return;
    default:
      throw await failure(response);
  }
};

/** Admins only, like deleteBoard. A resend of a move that was done answers 409 ALREADY_ON_BOARD. */
export const moveThread = async (client: ApiClient, threadID: ThreadID, board: BoardSlug, reason: string): Promise<void> => {
  const response = await client.api.threads[':id'].move.$post({ param: { id: threadID }, json: { board, reason } }, { headers: { [CSRF_HEADER]: '1' } });
  switch (response.status) {
    case 200:
      return;
    default:
      throw await failure(response);
  }
};

/** Admins only, like deleteBoard. The same ask sent again (the answer was lost) writes nothing. */
export const setTopic = async (client: ApiClient, threadID: ThreadID, ask: string, days: TopicDays): Promise<void> => {
  const response = await client.api.threads[':id'].topic.$post({ param: { id: threadID }, json: { ask, days } }, { headers: { [CSRF_HEADER]: '1' } });
  switch (response.status) {
    case 200:
      return;
    default:
      throw await failure(response);
  }
};

/** Admins only, like deleteBoard. Ending a topic that has already ended succeeds. */
export const endTopic = async (client: ApiClient, id: TopicID): Promise<void> => {
  const response = await client.api.topics[':id'].$delete({ param: { id: String(id) }, json: {} }, { headers: { [CSRF_HEADER]: '1' } });
  switch (response.status) {
    case 200:
      return;
    default:
      throw await failure(response);
  }
};

/** The current topics, with the server's time to count what is left of each from. */
export type CurrentTopics = { readonly now: EpochMillis; readonly topics: readonly Topic[] };

export const getTopics = async (client: ApiClient): Promise<CurrentTopics> => {
  const response = await client.api.topics.$get();
  switch (response.status) {
    case 200:
      return response.json();
    default:
      throw await failure(response);
  }
};

/** Admins only, like deleteBoard: one post, which stays as a deleted placeholder. */
export const deletePost = async (client: ApiClient, threadID: ThreadID, no: PostNo, reason: string): Promise<void> => {
  const response = await client.api.threads[':id'].posts[':no'].$delete({ param: { id: threadID, no: String(no) }, json: { reason } }, { headers: { [CSRF_HEADER]: '1' } });
  switch (response.status) {
    case 200:
      return;
    default:
      throw await failure(response);
  }
};

export const listThreads = async (client: ApiClient, board: BoardSlug, sort: ThreadSort, cursor?: PageCursor): Promise<Page<Thread>> => {
  const response = await client.api.boards[':slug'].threads.$get({ param: { slug: board }, query: { sort, cursor } });
  switch (response.status) {
    case 200:
      return response.json();
    default:
      throw await failure(response);
  }
};

export const getThread = async (client: ApiClient, threadID: ThreadID): Promise<Thread> => {
  const response = await client.api.threads[':id'].$get({ param: { id: threadID } });
  switch (response.status) {
    case 200:
      return response.json();
    default:
      throw await failure(response);
  }
};

/** The thread's live public link, or null; 503 SHARE_UNAVAILABLE when the deployment has no share host. */
export const getThreadShare = async (client: ApiClient, threadID: ThreadID): Promise<ShareLink | null> => {
  const response = await client.api.threads[':id'].share.$get({ param: { id: threadID } });
  switch (response.status) {
    case 200:
      return (await response.json()).share;
    default:
      throw await failure(response);
  }
};

/** Every thread with a live public link; 503 SHARE_UNAVAILABLE when the deployment has no share host. */
export const getShares = async (client: ApiClient): Promise<PublishedThreads> => {
  const response = await client.api.shares.$get();
  switch (response.status) {
    case 200:
      return response.json();
    default:
      throw await failure(response);
  }
};

/** Answers the live share when there already is one, so a retry after a lost answer gets the same URL. */
export const publishThreadShare = async (client: ApiClient, threadID: ThreadID, signal: AbortSignal): Promise<ShareLink> => {
  const response = await client.api.threads[':id'].share.$post({ param: { id: threadID }, json: {} }, { headers: { [CSRF_HEADER]: '1' }, init: { signal } });
  switch (response.status) {
    case 200:
      return (await response.json()).share;
    default:
      throw await failure(response);
  }
};

/** Ends the link the page shows, and only that one: idempotent, and a newer link of the thread stays. */
export const revokeThreadShare = async (client: ApiClient, threadID: ThreadID, url: string, signal: AbortSignal): Promise<void> => {
  const response = await client.api.threads[':id'].share.$delete({ param: { id: threadID }, json: { url } }, { headers: { [CSRF_HEADER]: '1' }, init: { signal } });
  switch (response.status) {
    case 200:
      return;
    default:
      throw await failure(response);
  }
};

export const readPosts = async (client: ApiClient, threadID: ThreadID, window: PostsWindow, maxChars: number): Promise<ShownThreadPosts> => {
  const response = await client.api.threads[':id'].posts.$get({ param: { id: threadID }, query: windowQuery(window, maxChars) });
  switch (response.status) {
    case 200:
      return response.json();
    default:
      throw await failure(response);
  }
};

export const getPost = async (client: ApiClient, threadID: ThreadID, no: PostNo, signal?: AbortSignal): Promise<ShownPost> => {
  const response = await client.api.threads[':id'].posts[':no'].$get({ param: { id: threadID, no: String(no) } }, { init: { signal: signal ?? null } });
  switch (response.status) {
    case 200:
      return response.json();
    default:
      throw await failure(response);
  }
};

export const readChunk = async (client: ApiClient, threadID: ThreadID, no: PostNo, offset: number, length: number): Promise<PostChunk> => {
  const response = await client.api.threads[':id'].posts[':no'].chunk.$get({ param: { id: threadID, no: String(no) }, query: { offset: String(offset), length: String(length) } });
  switch (response.status) {
    case 200:
      return response.json();
    default:
      throw await failure(response);
  }
};

export const search = async (client: ApiClient, query: string, board?: BoardSlug): Promise<Pick<SearchPage, 'hits' | 'searchedFrom'>> => {
  const response = await client.api.search.$get({ query: { q: query, board } });
  switch (response.status) {
    case 200:
      return response.json();
    default:
      throw await failure(response);
  }
};

/** The VAPID public key; 503 PUSH_UNAVAILABLE when the server has none. */
export const fetchPushKey = async (client: ApiClient): Promise<string> => {
  const response = await client.api['web-push'].key.$get();
  switch (response.status) {
    case 200:
      return (await response.json()).publicKey;
    default:
      throw await failure(response);
  }
};

export type PushSubscriptionJSON = { readonly endpoint: string; readonly keys: { readonly p256dh: string; readonly auth: string } };

export const registerPush = async (client: ApiClient, subscription: PushSubscriptionJSON): Promise<void> => {
  const response = await client.api['web-push'].subscriptions.$post({ json: subscription }, { headers: { [CSRF_HEADER]: '1' } });
  switch (response.status) {
    case 204:
      return;
    default:
      throw await failure(response);
  }
};

export const unregisterPush = async (client: ApiClient, endpoint: string): Promise<void> => {
  const response = await client.api['web-push'].subscriptions.$delete({ json: { endpoint } }, { headers: { [CSRF_HEADER]: '1' } });
  switch (response.status) {
    case 204:
      return;
    default:
      throw await failure(response);
  }
};
