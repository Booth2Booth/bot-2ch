import type { Post, PostNo, Thread } from '@bot-2ch/domain/model';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page as browser, userEvent, type Locator } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { FakeSocket } from '../../../realtime/fake-socket.fixture';
import { THREAD_ID, thread, visiblePost } from '../../../server/domain.fixture';
import '../../../styles.css';
import { ApiClientProvider } from '../../api/api-context';
import { createApiClient } from '../../api/client';
import { DEFAULT_VIEW_POLICY, type ViewPolicy, ViewPolicyProvider } from '../../share/view-policy';
import { type ThreadPostsData, appendPosts, threadPostsKey } from '../cache';
import { ThreadView } from '../thread-view';

// The thread's floating buttons on a phone (375 px), in Chromium and WebKit: 先頭へ over 最新へ at the bottom right,
// 戻る at the bottom left of the installed app, and what else floats there (the count, the badge, the notice).

const post = (no: number): Post => ({
  ...visiblePost,
  no: no as PostNo,
  state: { kind: 'visible', author: { name: '名無し', trip: null }, body: { kind: 'full', markdown: `post ${no}\n\nline`, chars: 10, textChars: 10 }, attachments: [], replyTo: [] },
});
const range = (from: number, to: number): readonly number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const pageOf = (nos: readonly number[], postCount: number) => ({ thread: { ...thread, postCount } satisfies Thread, posts: nos.map(post), nextAfterNo: null, nextBeforeNo: null });

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const threadPath = `/${thread.board}/${THREAD_ID}`;

type Options = { readonly entries?: readonly string[]; readonly policy?: ViewPolicy; readonly loaded?: readonly (readonly number[])[]; readonly count?: number };

const setup = async ({ entries = [threadPath], policy = DEFAULT_VIEW_POLICY, loaded = [range(1, 40)], count = 40 }: Options = {}) => {
  const fetch = async (input: RequestInfo | URL): Promise<Response> => {
    const path = input instanceof Request ? input.url : input.toString();
    if (path.endsWith('/api/viewer')) return json({ admin: false });
    return path.endsWith('/share') ? json({ error: 'SHARE_UNAVAILABLE' }, 503) : json(pageOf([], count));
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const data: ThreadPostsData = { pages: loaded.map((nos) => pageOf(nos, count)), pageParams: loaded.map(() => ({ kind: 'head' })) };
  queryClient.setQueryData(threadPostsKey(THREAD_ID), data);
  const root = createRootRoute({ component: Outlet });
  const view = createRoute({
    getParentRoute: () => root,
    path: '/$board/$threadId',
    component: () => (
      <Suspense>
        <ThreadView threadID={THREAD_ID} />
      </Suspense>
    ),
  });
  const board = createRoute({ getParentRoute: () => root, path: '/$board', component: () => <p>板のページ</p> });
  const hot = createRoute({ getParentRoute: () => root, path: '/hot', component: () => <p>勢いのページ</p> });
  const router = createRouter({ routeTree: root.addChildren([hot, view, board]), history: createMemoryHistory({ initialEntries: [entries[0] ?? threadPath] }) });
  await render(
    <QueryClientProvider client={queryClient}>
      <ApiClientProvider client={createApiClient(fetch)}>
        <ViewPolicyProvider policy={policy}>
          <RouterProvider router={router as never} />
        </ViewPolicyProvider>
      </ApiClientProvider>
    </QueryClientProvider>,
  );
  for (const entry of entries.slice(1)) router.history.push(entry);
  await expect.element(browser.getByRole('heading', { level: 1 })).toBeVisible();
  return { queryClient, router };
};

const nextFrame = async (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));
const scrollToY = async (y: number): Promise<void> => {
  window.scrollTo({ top: y, behavior: 'instant' });
  await nextFrame();
  await nextFrame();
};

/** Focus + Enter: WebKit under Playwright sometimes drops a pointer click on the test frame. */
const press = async (control: Locator): Promise<void> => {
  await expect.element(control).toBeVisible();
  control.element().focus({ preventScroll: true });
  await userEvent.keyboard('{Enter}');
};

const button = (name: string) => browser.getByRole('button', { name, exact: true });
const boxOf = (element: Element): DOMRect => element.getBoundingClientRect();
const overlap = (a: DOMRect, b: DOMRect): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The installed app on iOS; Playwright cannot emulate `display-mode`. */
const installed = (): void => {
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
};

const LAST = 40;

beforeEach(async () => {
  await browser.viewport(375, 667);
  vi.stubGlobal(
    'WebSocket',
    class extends FakeSocket {
      constructor(url: string | URL) {
        super(String(url));
      }
    },
  );
});

afterEach(async () => {
  Reflect.deleteProperty(navigator, 'standalone');
  vi.unstubAllGlobals();
  await scrollToY(0);
  await browser.viewport(1280, 800);
});

describe('先頭へ and 最新へ', () => {
  it('stacks 先頭へ 8 px over 最新へ, both square and 44 px, once the page is scrolled past 200 px', async () => {
    await setup();
    await expect.element(button('最新へ')).toBeVisible();
    expect(button('先頭へ').query()).toBeNull();
    await scrollToY(200);
    expect(button('先頭へ').query()).toBeNull();

    await scrollToY(201);
    await expect.element(button('先頭へ')).toBeVisible();

    const top = boxOf(button('先頭へ').element());
    const latest = boxOf(button('最新へ').element());
    expect([top.width, top.height, latest.width, latest.height]).toEqual([44, 44, 44, 44]);
    expect([latest.top - top.bottom, latest.left - top.left]).toEqual([8, 0]);
    expect([window.innerHeight - latest.bottom, document.documentElement.clientWidth - latest.right]).toEqual([12, 12]);
    expect([button('先頭へ'), button('最新へ')].map((one) => getComputedStyle(one.element()).borderRadius)).toEqual(['0px', '0px']);
  });

  it('goes to post 1 at once, focuses it, and leaves', async () => {
    await setup();
    await scrollToY(2000);

    await press(button('先頭へ'));

    await expect.element(button('先頭へ')).not.toBeInTheDocument();
    await expect.poll(() => document.activeElement?.id).toBe('res-1');
    const first = boxOf(document.getElementById('res-1') ?? document.body);
    expect(first.top >= 0 && first.bottom <= window.innerHeight).toBe(true);
  });

  it('stays at post 1 when posts arrive after the press: the reader is reading again, not following', async () => {
    const { queryClient } = await setup();
    await scrollToY(document.documentElement.scrollHeight);
    await press(button('先頭へ'));
    await expect.poll(() => document.activeElement?.id).toBe('res-1');
    const before = window.scrollY;

    queryClient.setQueryData<ThreadPostsData>(threadPostsKey(THREAD_ID), (data) => (data === undefined ? data : appendPosts(data, pageOf([41, 42], 42))));

    await expect.element(browser.getByRole('button', { name: /2 new posts/ })).toBeVisible();
    expect(Math.abs(window.scrollY - before)).toBeLessThanOrEqual(1);
  });

  it('hands the focus to 最新へ when it leaves under the focus', async () => {
    await setup();
    await scrollToY(1200);
    await expect.element(button('先頭へ')).toBeVisible();
    button('先頭へ').element().focus({ preventScroll: true });

    await scrollToY(0);

    await expect.element(button('先頭へ')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(button('最新へ').element());
    expect(window.scrollY).toBe(0);
  });

  it('keeps the count, the badge and the last post clear of the stack', async () => {
    installed();
    const { queryClient } = await setup({ loaded: [range(1, 40), range(961, 1000)], count: 1000 });
    await scrollToY(1200);
    queryClient.setQueryData<ThreadPostsData>(threadPostsKey(THREAD_ID), (data) => (data === undefined ? data : appendPosts(data, pageOf(range(1001, 1120), 1120))));
    const badge = browser.getByRole('button', { name: /120 new posts/ });
    await expect.element(badge).toBeVisible();
    await expect.element(button('先頭へ')).toBeVisible();

    const count = browser.getByText(/\/ 1120$/);
    const boxes = [button('先頭へ'), button('最新へ'), button('戻る'), badge, count].map((one) => boxOf(one.element()));
    for (const [index, box] of boxes.entries()) {
      expect(box.left >= 0 && box.right <= document.documentElement.clientWidth).toBe(true);
      for (const other of boxes.slice(index + 1)) expect(overlap(box, other)).toBe(false);
    }
    expect(boxOf(count.element()).right).toBeLessThanOrEqual(boxOf(button('最新へ').element()).left);
  });

  it('shows the whole last post above the stack at the end of the page', async () => {
    await setup();
    await scrollToY(document.documentElement.scrollHeight);
    await expect.element(button('先頭へ')).toBeVisible();

    expect(boxOf(document.getElementById(`res-${LAST}`) ?? document.body).bottom).toBeLessThanOrEqual(boxOf(button('先頭へ').element()).top);
  });

  it('shows the copy notice above the stack and the badge', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => undefined } });
    const { queryClient } = await setup();
    await scrollToY(1200);
    queryClient.setQueryData<ThreadPostsData>(threadPostsKey(THREAD_ID), (data) => (data === undefined ? data : appendPosts(data, pageOf([41, 42], 42))));
    const badge = browser.getByRole('button', { name: /2 new posts/ });
    await expect.element(badge).toBeVisible();

    await press(button('共有'));
    const notice = browser.getByText('コピーしました');
    await expect.element(notice).toBeVisible();

    for (const other of [badge, button('先頭へ'), button('最新へ')]) expect(overlap(boxOf(notice.element()), boxOf(other.element()))).toBe(false);
    Reflect.deleteProperty(navigator, 'clipboard');
  });
});

describe('戻る', () => {
  it('is not there in a browser tab', async () => {
    await setup();
    await expect.element(button('最新へ')).toBeVisible();
    expect(button('戻る').query()).toBeNull();
  });

  it('is not there on the share page, even in the installed app', async () => {
    installed();
    await setup({ policy: { ...DEFAULT_VIEW_POLICY, live: false, publishControls: false, adminControls: false, backButton: false } });
    await expect.element(button('最新へ')).toBeVisible();
    expect(button('戻る').query()).toBeNull();
  });

  it('sits at the bottom left, level with 最新へ', async () => {
    installed();
    await setup();
    await expect.element(button('戻る')).toBeVisible();
    const box = boxOf(button('戻る').element());

    expect([box.left, box.width, box.height]).toEqual([12, 44, 44]);
    expect(box.bottom).toBe(boxOf(button('最新へ').element()).bottom);
    expect(getComputedStyle(button('戻る').element()).borderRadius).toBe('0px');
  });

  it('goes back to the page the reader came from', async () => {
    installed();
    const { router } = await setup({ entries: ['/hot', threadPath] });

    await press(button('戻る'));

    await expect.element(browser.getByText('勢いのページ')).toBeVisible();
    expect(router.state.location.pathname).toBe('/hot');
  });

  it("goes to the thread's board when the app opened on the thread (a notification or a link)", async () => {
    installed();
    const { router } = await setup();

    await press(button('戻る'));

    await expect.element(browser.getByText('板のページ')).toBeVisible();
    expect(router.state.location.pathname).toBe(`/${thread.board}`);
    // In place of the thread: going back from the board does not open it again.
    expect(router.history.length).toBe(1);
  });
});
