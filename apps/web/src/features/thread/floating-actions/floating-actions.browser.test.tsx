import type { Post, PostNo, Thread } from '@bot-2ch/domain/model';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet, type RouterHistory, RouterProvider, createBrowserHistory, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page as browser, userEvent, type Locator } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { FakeSocket } from '../../../realtime/fake-socket.fixture';
import { THREAD_ID, thread, visiblePost } from '../../../server/domain.fixture';
import { SiteHeader } from '../../../components/site-layout';
import * as siteStyles from '../../../components/site-layout/styles.css';
import '../../../styles.css';
import { ApiClientProvider } from '../../api/api-context';
import { createApiClient } from '../../api/client';
import { DEFAULT_VIEW_POLICY, type ViewPolicy, ViewPolicyProvider } from '../../share/view-policy';
import { type ThreadPostsData, appendPosts, threadPostsKey } from '../cache';
import { noPush } from '../../push/push-deps.fixture';
import { routerLinks } from '../../route/router-href';
import { RouterProvider as LinkProvider } from 'react-aria-components';
import { ThreadView } from '../thread-view';
import { cx } from '#styled/css';

// The thread's floating buttons on a phone (375 px), in Chromium and WebKit: 先頭へ over 最新へ at the bottom right,
// 戻る at the bottom left of the installed app, and what else floats there (the count, the badge, the notice).

const post = (no: number): Post => ({
  ...visiblePost,
  no: no as PostNo,
  state: { kind: 'visible', author: { name: '名無し', trip: null }, body: { kind: 'full', markdown: `post ${no}\n\nline`, chars: 10, textChars: 10 }, attachments: [], replyTo: [], correctedBy: [] },
});
const range = (from: number, to: number): readonly number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const saying = (one: Post, markdown: string): Post => ({
  ...one,
  state: { kind: 'visible', author: { name: '名無し', trip: null }, body: { kind: 'full', markdown, chars: 10, textChars: 10 }, attachments: [], replyTo: [], correctedBy: [] },
});
const pageOf = (nos: readonly number[], postCount: number, title: string = thread.title) => ({
  thread: { ...thread, title, postCount } satisfies Thread,
  posts: nos.map(post),
  nextAfterNo: null,
  nextBeforeNo: null,
});

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const threadPath = `/${thread.board}/${THREAD_ID}`;

type Options = {
  readonly entries?: readonly string[];
  readonly policy?: ViewPolicy;
  readonly loaded?: readonly (readonly number[])[];
  readonly count?: number;
  readonly title?: string;
  readonly history?: RouterHistory;
  readonly third?: string;
};

/** Under the site header, as in the app. `third`: what post 3 says. */
const setup = async ({ entries = [threadPath], policy = DEFAULT_VIEW_POLICY, loaded = [range(1, 40)], count = 40, title = thread.title, history, third }: Options = {}) => {
  const fetch = async (input: RequestInfo | URL): Promise<Response> => {
    const path = input instanceof Request ? input.url : input.toString();
    if (path.endsWith('/api/viewer')) return json({ admin: false });
    return path.endsWith('/share') ? json({ error: 'SHARE_UNAVAILABLE' }, 503) : json(pageOf([], count));
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const data: ThreadPostsData = {
    pages: loaded.map((nos) => pageOf(nos, count, title)).map((one) => (third === undefined ? one : { ...one, posts: one.posts.map((each) => (each.no === 3 ? saying(each, third) : each)) })),
    pageParams: loaded.map(() => ({ kind: 'head' })),
  };
  queryClient.setQueryData(threadPostsKey(THREAD_ID), data);
  const root = createRootRoute({
    component: () => (
      <LinkProvider {...routerLinks(router as never)}>
        <div className={cx(siteStyles.root, siteStyles.headed)}>
          <SiteHeader makePushDeps={noPush} />
          <Outlet />
        </div>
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
  const board = createRoute({ getParentRoute: () => root, path: '/$board', component: () => <p>板のページ</p> });
  const hot = createRoute({ getParentRoute: () => root, path: '/hot', component: () => <p>勢いのページ</p> });
  const router = createRouter({ routeTree: root.addChildren([hot, view, board]), scrollRestoration: true, history: history ?? createMemoryHistory({ initialEntries: [entries[0] ?? threadPath] }) });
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
const SHARE_POLICY: ViewPolicy = { ...DEFAULT_VIEW_POLICY, live: false, publishControls: false, adminControls: false, backButton: false };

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
  it('stacks 先頭へ over 最新へ, both 28 px under a mouse and spacing.3 from each other and from the edges, once the page is scrolled past 200 px', async () => {
    await setup();
    await expect.element(button('最新へ')).toBeVisible();
    expect(button('先頭へ').query()).toBeNull();
    await scrollToY(200);
    expect(button('先頭へ').query()).toBeNull();

    await scrollToY(201);
    await expect.element(button('先頭へ')).toBeVisible();

    const top = boxOf(button('先頭へ').element());
    const latest = boxOf(button('最新へ').element());
    expect([top.width, top.height, latest.width, latest.height]).toEqual([28, 28, 28, 28]);
    expect([latest.top - top.bottom, latest.left - top.left]).toEqual([11.25, 0]);
    expect([window.innerHeight - latest.bottom, document.documentElement.clientWidth - latest.right]).toEqual([11.25, 11.25]);
    expect([button('先頭へ'), button('最新へ')].map((one) => getComputedStyle(one.element()).borderRadius)).toEqual(['0px', '0px']);
  });

  it.each([
    ['a short title', thread.title],
    ['a title of 200 full-width characters, taller than the 200 px', '題'.repeat(200)],
  ])('goes to the top of the page at once under %s, focuses post 1, and leaves', async (_, title) => {
    await setup({ title });
    await scrollToY(2000);

    await press(button('先頭へ'));

    await expect.element(button('先頭へ')).not.toBeInTheDocument();
    await expect.poll(() => document.activeElement?.id).toBe('res-1');
    await nextFrame();
    await nextFrame();
    expect(window.scrollY).toBe(0);
    const site = document.querySelector('header') ?? document.body;
    expect(boxOf(browser.getByRole('heading', { level: 1 }).element()).top).toBeGreaterThanOrEqual(boxOf(site).bottom);
  });

  it('stays at the top when posts arrive after the press: the reader is reading again, not following', async () => {
    const { queryClient } = await setup();
    await scrollToY(document.documentElement.scrollHeight);
    await press(button('先頭へ'));
    await expect.poll(() => document.activeElement?.id).toBe('res-1');
    const before = window.scrollY;

    queryClient.setQueryData<ThreadPostsData>(threadPostsKey(THREAD_ID), (data) => (data === undefined ? data : appendPosts(data, pageOf([41, 42], 42))));

    await expect.element(browser.getByRole('button', { name: /2 new posts/ })).toBeVisible();
    expect(Math.abs(window.scrollY - before)).toBeLessThanOrEqual(1);
  });

  it('draws the badge as high as the buttons beside it, and the copy notice spacing.2 above', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => undefined } });
    const { queryClient } = await setup();
    await scrollToY(1200);
    queryClient.setQueryData<ThreadPostsData>(threadPostsKey(THREAD_ID), (data) => (data === undefined ? data : appendPosts(data, pageOf([41, 42], 42))));
    const badge = browser.getByRole('button', { name: /2 new posts/ });
    await expect.element(badge).toBeVisible();
    await press(button('共有'));
    const notice = browser.getByText('コピーしました');
    await expect.element(notice).toBeVisible();

    const [badgeBox, top] = [badge, button('先頭へ')].map((one) => boxOf(one.element()));
    expect([badgeBox?.top, badgeBox?.height]).toEqual([top?.top, 28]);
    expect((badgeBox?.top ?? Number.NaN) - boxOf(notice.element()).bottom).toBeCloseTo(7.5, 0);
    Reflect.deleteProperty(navigator, 'clipboard');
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
    const [counted, latest] = [count, button('最新へ')].map((one) => boxOf(one.element()));
    expect(counted?.right).toBeLessThanOrEqual(latest?.left ?? 0);
    expect(Math.abs((counted?.bottom ?? Number.NaN) - (latest?.bottom ?? Number.NaN))).toBeLessThanOrEqual(0.5);
    expect(boxOf(badge.element()).bottom).toBe(boxOf(button('先頭へ').element()).bottom);
  });

  it.each([
    ['the thread page', 375, DEFAULT_VIEW_POLICY],
    ['the thread page', 1280, DEFAULT_VIEW_POLICY],
    ['the share page', 375, SHARE_POLICY],
    ['the share page', 1280, SHARE_POLICY],
  ])('stands the count on the same line as 最新へ on %s at %i px, with and without 先頭へ', async (_page, width, policy) => {
    await browser.viewport(width, 667);
    await setup({ policy });
    const count = browser.getByText(/\/ 40$/);
    const apart = () => Math.abs(boxOf(count.element()).bottom - boxOf(button('最新へ').element()).bottom);
    await expect.element(count).toBeVisible();
    expect(button('先頭へ').query()).toBeNull();
    expect(apart()).toBeLessThanOrEqual(0.5);

    await scrollToY(1200);

    await expect.element(button('先頭へ')).toBeVisible();
    expect(apart()).toBeLessThanOrEqual(0.5);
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
    await setup({ policy: SHARE_POLICY });
    await expect.element(button('最新へ')).toBeVisible();
    expect(button('戻る').query()).toBeNull();
  });

  it('sits at the bottom left, level with 最新へ', async () => {
    installed();
    await setup();
    await expect.element(button('戻る')).toBeVisible();
    const box = boxOf(button('戻る').element());

    expect([box.left, box.width, box.height]).toEqual([11.25, 28, 28]);
    expect(Math.abs(box.bottom - boxOf(button('最新へ').element()).bottom)).toBeLessThanOrEqual(0.5);
    expect(getComputedStyle(button('戻る').element()).borderRadius).toBe('0px');
  });

  it('goes back to the page the reader came from', async () => {
    installed();
    const { router } = await setup({ entries: ['/hot', threadPath] });

    await press(button('戻る'));

    await expect.element(browser.getByText('勢いのページ')).toBeVisible();
    expect(router.state.location.pathname).toBe('/hot');
  });

  describe("over the browser's own history", () => {
    let history: RouterHistory | undefined;
    const start = window.location.href;
    /** A jump keeps the page's query. */
    const FROM_HOT = `${threadPath}?from=hot`;

    /** /hot, then the thread, as entries of the tab. */
    const open = async (third: string) => {
      window.history.pushState(null, '', '/hot');
      history = createBrowserHistory();
      return setup({ entries: ['/hot', FROM_HOT], history, third });
    };

    afterEach(() => {
      history?.destroy();
      window.history.replaceState(null, '', start);
    });

    it.each([
      [
        'a >>N jump',
        '>>2',
        async () => {
          await press(browser.getByRole('button', { name: '>>2' }));
          await press(browser.getByRole('link', { name: 'Go to post 2' }));
        },
      ],
      ["a post's own link to a fragment", '[二つめ](#res-2)', async () => press(browser.getByRole('link', { name: '二つめ' }))],
    ] as const)('undoes %s first, then goes back to the page the reader came from', async (_, third, jump) => {
      installed();
      const { router } = await open(third);
      await jump();
      await expect.poll(() => window.location.href).toBe(new URL(`${FROM_HOT}#res-2`, start).href);

      await press(button('戻る'));
      await expect.poll(() => window.location.href).toBe(new URL(FROM_HOT, start).href);
      expect(browser.getByText('板のページ').query()).toBeNull();

      await press(button('戻る'));
      await expect.element(browser.getByText('勢いのページ')).toBeVisible();
      expect(router.state.location.pathname).toBe('/hot');
    });

    it("goes to the thread's board when the app opened on the thread (a notification or a link)", async () => {
      installed();
      window.history.replaceState(null, '', threadPath);
      history = createBrowserHistory();
      const { router } = await setup({ history });
      const entries = window.history.length;

      await press(button('戻る'));

      await expect.element(browser.getByText('板のページ')).toBeVisible();
      expect(router.state.location.pathname).toBe(`/${thread.board}`);
      // In place of the thread: going back from the board does not open it again.
      expect([window.history.length, router.history.canGoBack()]).toEqual([entries, false]);
    });

    it('leaves the reader on the post a >>N jump went to', async () => {
      await open('>>30');
      await press(browser.getByRole('button', { name: '>>30' }));
      await press(browser.getByRole('link', { name: 'Go to post 30' }));

      await expect.poll(() => document.activeElement?.id).toBe('res-30');
      for (let frame = 0; frame < 10; frame += 1) await nextFrame();
      const target = document.getElementById('res-30') ?? document.body;
      expect(Math.abs(boxOf(target).top - Number.parseFloat(getComputedStyle(target).scrollMarginTop))).toBeLessThanOrEqual(1);
    });
  });
});
