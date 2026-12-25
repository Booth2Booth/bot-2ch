import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import type { PostNo, ShownAttachment, ShownPost, Thread } from '@bot-2ch/domain/model';
import type { ThreadDigest } from '@bot-2ch/domain/thread-digest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { type ReactNode, Suspense } from 'react';
import { RouterProvider as LinkProvider } from 'react-aria-components';
import { expect } from 'vitest';
import { page as browser } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { BareLayout } from '../../../components/bare-layout';
import { SiteHeader } from '../../../components/site-layout';
import * as siteStyles from '../../../components/site-layout/styles.css';
import { THREAD_ID, deletedPost, thread, visiblePost } from '../../../server/domain.fixture';
import '../../../styles.css';
import { ApiClientProvider } from '../../api/api-context';
import { createApiClient } from '../../api/client';
import { threadShareQueryOptions, viewerQueryOptions } from '../../api/queries';
import { threadDigestQueryOptions } from '../../api/thread-digest';
import { noPush } from '../../push/push-deps.fixture';
import { routerLinks } from '../../route/router-href';
import { DEFAULT_VIEW_POLICY, type ViewPolicy, ViewPolicyProvider } from '../../share/view-policy';
import { type ThreadPostsData, threadPostsKey } from '../cache';
import { ThreadView } from './index';
import { cx } from '#styled/css';

// The thread page with every control it can have: on a phone, in the installed app, as an admin of a published thread.

/** No WebSocket: WebKit holds the next file's connection behind one still connecting. */
const STILL: ViewPolicy = { ...DEFAULT_VIEW_POLICY, live: false };
export const LAST = 40;
const CORRECTED = 3;
const WIDE = `| ${Array.from({ length: 8 }, (_, i) => `長い見出し ${i}`).join(' | ')} |\n|${' --- |'.repeat(8)}\n| ${Array.from({ length: 8 }, () => '折り返さない文章').join(' | ')} |`;
const TABLES = `${WIDE}\n\n\`\`\`ui\n${JSON.stringify(UI_KIND_BY_TYPE.Table.example)}\n\`\`\``;

const DELETED = 7;

const post = (no: number): ShownPost => {
  if (no === DELETED) return { ...deletedPost, no: no as PostNo };
  const markdown = no === 2 ? TABLES : `post ${no}`;
  return {
    ...visiblePost,
    no: no as PostNo,
    state: {
      kind: 'visible',
      author: { name: '名無し', trip: null },
      body: { kind: 'full', markdown, chars: markdown.length, textChars: markdown.length },
      attachments: [],
      replyTo: [],
      correctedBy: no === CORRECTED ? [(LAST - 1) as PostNo] : [],
    },
  };
};
const current: Thread = { ...thread, postCount: LAST };
const cached: ThreadPostsData = {
  pages: [{ thread: current, posts: Array.from({ length: LAST }, (_, i) => post(i + 1)), nextAfterNo: null, nextBeforeNo: null }],
  pageParams: [{ kind: 'head' }],
};

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const shareOf = (isPublished: boolean) => (isPublished ? { url: 'https://share.example/s/token' } : null);

/** Post 4 of the cached thread, carrying `attachments`. */
const withAttachments = (shown: ShownPost, attachments: readonly ShownAttachment[]): ShownPost =>
  shown.no === 4 && shown.state.kind === 'visible' ? { ...shown, state: { ...shown.state, attachments } } : shown;

export type ThreadPageOptions = {
  readonly title?: string;
  readonly isAdmin?: boolean;
  readonly isPublished?: boolean;
  /** Without it /share answers 503, which the loader cannot put in the cache. */
  readonly hasShareHost?: boolean;
  /** The route loader's reads of the share status and the viewer went through; they are in the cache at the first render. */
  readonly isLoaded?: boolean;
  /** Holds the browser's own reads of /share and /api/viewer back until it resolves. */
  readonly held?: Promise<void>;
  /** What the loader read; its text answers once `digestHeld` resolves. */
  readonly digest?: ThreadDigest;
  readonly digestHeld?: Promise<void>;
  /** Answers each read of the digest's text in place of the two above. */
  readonly digestAnswer?: () => Promise<Response>;
  /** Follows the thread and counts what arrives; the test stubs WebSocket. */
  readonly isLive?: boolean;
  /** Under the site's own header, as in the app. */
  readonly hasSiteHeader?: boolean;
  /** What the share page lets the reader do: 共有 alone. */
  readonly isShared?: boolean;
  /** Post 4 carries these. */
  readonly attachments?: readonly ShownAttachment[];
};

const readsOf =
  ({ title = thread.title, isAdmin = true, isPublished = true, hasShareHost = true, held = Promise.resolve(), digest, digestHeld, digestAnswer }: ThreadPageOptions) =>
  async (input: RequestInfo | URL): Promise<Response> => {
    const path = input instanceof Request ? input.url : input.toString();
    const isStatus = path.endsWith('/api/viewer') || path.endsWith('/share');
    if (isStatus) await held;
    if (path.endsWith('/api/viewer')) return json({ admin: isAdmin });
    if (path.endsWith('/api/topics')) return json({ now: 1, topics: [] });
    if (path.includes('/digest/')) {
      if (digestAnswer !== undefined) return digestAnswer();
      await digestHeld;
      return json({ digest });
    }
    if (path.endsWith('/share')) return hasShareHost ? json({ share: shareOf(isPublished) }) : json({ error: 'SHARE_UNAVAILABLE' }, 503);
    return json({ thread: { ...current, title }, posts: [], nextAfterNo: null, nextBeforeNo: null });
  };

/** Every write fails. */
const fetchOf = (options: ThreadPageOptions) => {
  const read = readsOf(options);
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => (init?.method === 'POST' ? json({ error: 'INTERNAL' }, 500) : read(input));
};

const SHARED: ViewPolicy = { ...STILL, publishControls: false, adminControls: false, backButton: false };

const policyOf = ({ isLive = false, isShared = false }: ThreadPageOptions): ViewPolicy => {
  if (isShared) return SHARED;
  return isLive ? DEFAULT_VIEW_POLICY : STILL;
};

export const button = (name: string) => browser.getByRole('button', { name, exact: true });

type SiteProps = Pick<ThreadPageOptions, 'hasSiteHeader' | 'isShared'> & { readonly children: ReactNode };

/** The page column: the share page's own, or the site's with its header or without one. */
const Site = ({ hasSiteHeader = false, isShared = false, children }: SiteProps) => {
  if (isShared) return <BareLayout>{children}</BareLayout>;
  return hasSiteHeader ? (
    <div className={cx(siteStyles.root, siteStyles.headed)}>
      <SiteHeader makePushDeps={noPush} />
      {children}
    </div>
  ) : (
    <div className={siteStyles.root}>{children}</div>
  );
};

export const openThreadPage = async (options: ThreadPageOptions = {}) => {
  const { isAdmin = true, isPublished = true, hasShareHost = true, isLoaded = true } = options;
  const client = createApiClient(fetchOf(options));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  const pages = cached.pages.map((page) => ({
    ...page,
    posts: page.posts.map((shown) => withAttachments(shown, options.attachments ?? [])),
    thread: { ...current, title: options.title ?? thread.title },
  }));
  queryClient.setQueryData(threadPostsKey(THREAD_ID), { ...cached, pages });
  if (isLoaded) queryClient.setQueryData(viewerQueryOptions(client).queryKey, { admin: isAdmin });
  if (isLoaded && hasShareHost) queryClient.setQueryData(threadShareQueryOptions(client, THREAD_ID).queryKey, shareOf(isPublished));
  if (options.digest !== undefined) queryClient.setQueryData(threadDigestQueryOptions(client, THREAD_ID).queryKey, options.digest);
  const root = createRootRoute({
    component: () => (
      <LinkProvider {...routerLinks(router as never)}>
        <Site hasSiteHeader={options.hasSiteHeader} isShared={options.isShared}>
          <Outlet />
        </Site>
      </LinkProvider>
    ),
  });
  const view = createRoute({
    getParentRoute: () => root,
    path: '/$board/$threadId',
    component: () => (
      <Suspense>
        <ThreadView threadID={THREAD_ID} />
      </Suspense>
    ),
  });
  const router = createRouter({ routeTree: root.addChildren([view]), history: createMemoryHistory({ initialEntries: [`/${thread.board}/${THREAD_ID}`] }) });
  await render(
    <QueryClientProvider client={queryClient}>
      <ApiClientProvider client={client}>
        <ViewPolicyProvider policy={policyOf(options)}>
          <RouterProvider router={router as never} />
        </ViewPolicyProvider>
      </ApiClientProvider>
    </QueryClientProvider>,
  );
  return { router, queryClient };
};

/** Call installedPhone first: 戻る is only in the installed app. */
export const setupThreadPage = async () => {
  const { router } = await openThreadPage();
  await expect.element(browser.getByText('公開中')).toBeVisible();
  await expect.element(button('スレの操作')).toBeVisible();
  await expect.element(button('戻る')).toBeVisible();
  window.scrollTo({ top: 400, behavior: 'instant' });
  await expect.element(button('先頭へ')).toBeVisible();
  return { router };
};

/** The installed app on iOS (Playwright cannot emulate `display-mode`), at a phone's width. */
export const installedPhone = async (width = 375): Promise<void> => {
  await browser.viewport(width, 667);
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
};

export const leavePhone = async (): Promise<void> => {
  Reflect.deleteProperty(navigator, 'standalone');
  window.scrollTo({ top: 0, behavior: 'instant' });
  await browser.viewport(1280, 800);
};
