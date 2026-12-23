import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import type { Post, PostNo, Thread } from '@bot-2ch/domain/model';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { Suspense } from 'react';
import { RouterProvider as LinkProvider } from 'react-aria-components';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page as browser, server, userEvent, type Locator } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { lowerThan, ringsOf, touch } from '../../../components/site-layout/controls.fixture';
import { THREAD_ID, thread, visiblePost } from '../../../server/domain.fixture';
import '../../../styles.css';
import { ApiClientProvider } from '../../api/api-context';
import { createApiClient } from '../../api/client';
import { routerLinks } from '../../route/router-href';
import { DEFAULT_VIEW_POLICY, type ViewPolicy, ViewPolicyProvider } from '../../share/view-policy';
import { type ThreadPostsData, threadPostsKey } from '../cache';
import { ThreadView } from './index';

// Every control of the thread page at once, on a phone, in the installed app, as an admin of a published thread:
// what the design system asks of each (touch target, keyboard ring, a name on focus), in Chromium and WebKit.

/** No WebSocket: WebKit holds the next file's connection behind one still connecting. */
const STILL: ViewPolicy = { ...DEFAULT_VIEW_POLICY, live: false };
const LAST = 40;
const CORRECTED = 3;
const WIDE = `| ${Array.from({ length: 8 }, (_, i) => `長い見出し ${i}`).join(' | ')} |\n|${' --- |'.repeat(8)}\n| ${Array.from({ length: 8 }, () => '折り返さない文章').join(' | ')} |`;
const TABLES = `${WIDE}\n\n\`\`\`ui\n${JSON.stringify(UI_KIND_BY_TYPE.Table.example)}\n\`\`\``;

const post = (no: number): Post => {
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

const json = (body: unknown): Response => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
const fetch = async (input: RequestInfo | URL): Promise<Response> => {
  const path = input instanceof Request ? input.url : input.toString();
  if (path.endsWith('/api/viewer')) return json({ admin: true });
  if (path.endsWith('/share')) return json({ share: { url: 'https://share.example/s/token' } });
  return json({ thread: current, posts: [], nextAfterNo: null, nextBeforeNo: null });
};

const button = (name: string) => browser.getByRole('button', { name, exact: true });

const setup = async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(threadPostsKey(THREAD_ID), cached);
  const root = createRootRoute({
    component: () => (
      <LinkProvider {...routerLinks(router as never)}>
        <Outlet />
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
      <ApiClientProvider client={createApiClient(fetch)}>
        <ViewPolicyProvider policy={STILL}>
          <RouterProvider router={router as never} />
        </ViewPolicyProvider>
      </ApiClientProvider>
    </QueryClientProvider>,
  );
  await expect.element(button('スレを削除')).toBeVisible();
  await expect.element(button('公開をやめる')).toBeVisible();
  await expect.element(button('戻る')).toBeVisible();
  window.scrollTo({ top: 400, behavior: 'instant' });
  await expect.element(button('先頭へ')).toBeVisible();
  return { router };
};

/** Focus + Enter: WebKit under Playwright sometimes drops a pointer click on the test frame. */
const press = async (control: Locator): Promise<void> => {
  await expect.element(control).toBeVisible();
  control.element().focus({ preventScroll: true });
  await userEvent.keyboard('{Enter}');
};

/** `>>N` sits in a line of text, which WCAG 2.5.8 leaves out of the target sizes. */
const buttons = (within: Document | Element = document): readonly HTMLElement[] =>
  [...within.querySelectorAll<HTMLElement>('button')].filter((one) => one.checkVisibility({ visibilityProperty: true }) && !one.textContent.startsWith('>>'));

const DIALOGS: readonly (readonly [string, () => Promise<void>])[] = [
  ['公開をやめる', async () => press(button('公開をやめる'))],
  ['スレを削除', async () => press(button('スレを削除'))],
];

beforeEach(async () => {
  await browser.viewport(375, 667);
  // The installed app on iOS; Playwright cannot emulate `display-mode`.
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
});

afterEach(async () => {
  Reflect.deleteProperty(navigator, 'standalone');
  window.scrollTo({ top: 0, behavior: 'instant' });
  await browser.viewport(1280, 800);
});

describe.runIf(server.browser === 'chromium')('under a finger', () => {
  beforeEach(async () => touch(true));
  afterEach(async () => touch(false));

  it('has no button lower than 44 px, and does not scroll sideways', async () => {
    await setup();
    expect(buttons().length).toBeGreaterThan(LAST);
    expect(lowerThan(44, buttons())).toEqual([]);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
  });

  it.each(DIALOGS)('opens %s with buttons of at least 44 px', async (_name, open) => {
    await setup();
    await open();
    await expect.element(browser.getByRole('alertdialog')).toBeVisible();
    const inside = buttons(browser.getByRole('alertdialog').element());
    expect(inside).toHaveLength(2);
    expect(lowerThan(44, inside)).toEqual([]);
  });

  it('opens a post’s menu with items of at least 44 px', async () => {
    await setup();
    await press(button('レス 5 の操作'));
    await expect.element(browser.getByRole('menuitem', { name: 'このレスを削除' })).toBeVisible();
    expect(lowerThan(44, browser.getByRole('menuitem').elements())).toEqual([]);
  });
});

describe('under a mouse', () => {
  it('keeps a post’s ⋯ at 32 px', async () => {
    await setup();
    const { width, height } = button('レス 5 の操作').element().getBoundingClientRect();
    expect([width, height]).toEqual([32, 32]);
  });
});

describe('keyboard focus', () => {
  it('shows exactly one ring on every control of the page', async () => {
    await setup();
    await userEvent.tab();
    const boxes = [...document.querySelectorAll<HTMLElement>('[tabindex="0"]:not(button)')];
    const { checked, wrong } = await ringsOf([...buttons().filter((one) => !/^レス (?!5 )/.test(one.getAttribute('aria-label') ?? '')), ...boxes]);
    expect(checked).toBeGreaterThan(8);
    expect(wrong).toEqual([]);
  });

  it.each(DIALOGS)('shows exactly one ring on both buttons of %s', async (name, open) => {
    await setup();
    await userEvent.tab();
    await open();
    await expect.element(browser.getByRole('alertdialog')).toBeVisible();
    if (name === 'スレを削除') await userEvent.fill(browser.getByRole('textbox'), '荒らし');
    const { checked, wrong } = await ringsOf(buttons(browser.getByRole('alertdialog').element()));
    expect(checked).toBe(2);
    expect(wrong).toEqual([]);
  });

  it.each(['先頭へ', '最新へ', '戻る'])('says %s in a tooltip that stays on the screen', async (name) => {
    await setup();
    await userEvent.tab();
    button(name).element().focus({ preventScroll: true });
    await expect.element(browser.getByRole('tooltip')).toHaveTextContent(name);
    const { left, right } = browser.getByRole('tooltip').element().getBoundingClientRect();
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(375);
  });
});

describe('beside the other streams', () => {
  it('jumps from Corrected by >>N through the router, like any other >>N', async () => {
    const { router } = await setup();
    const before = router.history.length;
    const note = browser.getByText(/^Corrected by/);
    await press(note.getByRole('button', { name: `>>${LAST - 1}` }));
    await press(browser.getByRole('dialog').getByRole('link', { name: `Go to post ${LAST - 1}` }));
    await expect.poll(() => router.state.location.hash).toBe(`res-${LAST - 1}`);
    expect(router.history.length).toBe(before + 1);
    await expect.element(browser.getByText(`post ${LAST - 1}`, { exact: true })).toBeInViewport();
  });

  it('gives a Markdown table and a ui Table one scroll box each', async () => {
    await setup();
    const boxesOf = (element: Element | null): number =>
      element === null || element === document.body ? 0 : boxesOf(element.parentElement) + (/auto|scroll/.test(getComputedStyle(element).overflowX) ? 1 : 0);
    const tables = [...document.querySelectorAll('table')];
    expect(tables).toHaveLength(2);
    expect(tables.map((table) => boxesOf(table.parentElement))).toEqual([1, 1]);
  });
});
