import type { PostNo } from '@bot-2ch/domain/model';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Suspense } from 'react';
import { RouterProvider } from 'react-aria-components';
import { afterEach, describe, expect, it } from 'vitest';
import { page as browser, userEvent, type Locator } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { THREAD_ID, thread, visiblePost } from '../../../server/domain.fixture';
import type { ThreadPosts } from '../../../server/services/types';
import '../../../styles.css';
import { ApiClientProvider } from '../../api/api-context';
import { createApiClient } from '../../api/client';
import { threadShareQueryOptions } from '../../api/queries';
import { routerHref, routerNavigate } from '../../route/router-href';
import { threadPostsKey, type ThreadPostsData } from '../cache';
import { ThreadView } from '../thread-view';
import { DEFAULT_VIEW_POLICY, type ViewPolicy, ViewPolicyProvider } from '../../share/view-policy';

/**
 * The main host's page without the thread's WebSocket: the test server never answers its handshake, and WebKit holds
 * every later WebSocket to the same host (the next test file's connection to vitest) behind one still connecting.
 */
const STILL: ViewPolicy = { ...DEFAULT_VIEW_POLICY, live: false };

// The publish control in the real thread header (Panda stylesheet, Chromium and WebKit): a phone-width row, the
// confirm dialog over the fixed Latest button, and where focus goes when one set of buttons replaces the other.

const URL_ = 'https://share.example/s/token';
const LONG_TITLE = '長いスレタイ'.repeat(6);

const json = (body: unknown): Response => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

const head: ThreadPosts = {
  thread: { ...thread, title: LONG_TITLE, postCount: 1 },
  posts: [{ ...visiblePost, no: 1 as PostNo }],
  nextAfterNo: null,
  nextBeforeNo: null,
};

const useHref = (href: string): string => routerHref(href, (to) => `/news/abc/${to}`);
const navigate = async (href: string): Promise<void> =>
  routerNavigate(href, async (to) => {
    throw new Error(`unexpected route change to ${to}`);
  });

const NOW: Promise<void> = Promise.resolve();

/** What an earlier visit left in the cache, and when the read that checks it answers. */
type Cached = { readonly share: { readonly url: string } | null; readonly beforeCheck: Promise<void> };

/** A share endpoint that remembers publish and revoke, starting from `initial`; it publishes after `beforePublish`. */
const setup = async (initial: string | null, beforePublish: Promise<void> = NOW, cached?: Cached) => {
  let share = initial;
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith('/api/viewer')) return json({ admin: false });
    if (!url.endsWith('/share')) return json(head);
    if (init?.method === 'POST') {
      await beforePublish;
      share = URL_;
    }
    if (init?.method === 'DELETE') share = null;
    if (init?.method === undefined || init.method === 'GET') await cached?.beforeCheck;
    return json({ share: share === null ? null : { url: share } });
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const data: ThreadPostsData = { pages: [head], pageParams: [{ kind: 'head' }] };
  queryClient.setQueryData(threadPostsKey(THREAD_ID), data);
  if (cached !== undefined) queryClient.setQueryData(threadShareQueryOptions(createApiClient(fetch), THREAD_ID).queryKey, cached.share);
  await render(
    <RouterProvider navigate={navigate} useHref={useHref}>
      <QueryClientProvider client={queryClient}>
        <ApiClientProvider client={createApiClient(fetch)}>
          <ViewPolicyProvider policy={STILL}>
            <Suspense>
              <ThreadView threadID={THREAD_ID} />
            </Suspense>
          </ViewPolicyProvider>
        </ApiClientProvider>
      </QueryClientProvider>
    </RouterProvider>,
  );
};

// WebKit under Playwright sometimes drops a pointer click on the test frame: focus + Enter reaches the control directly.
const press = async (control: Locator): Promise<void> => {
  await expect.element(control).toBeVisible();
  control.element().focus();
  await userEvent.keyboard('{Enter}');
};

/** The computed z-index, `auto` (or an invalid value the browser dropped) as 0. */
const zOf = (element: Element): number => {
  const value = Number(getComputedStyle(element).zIndex);
  return Number.isNaN(value) ? 0 : value;
};

/** The fixed scrim the dialog sits in (react-aria's ModalOverlay). */
const overlayOf = (element: Element): Element | null => {
  const parent = element.parentElement;
  if (parent === null || getComputedStyle(parent).position === 'fixed') return parent;
  return overlayOf(parent);
};

const centreOf = (rect: DOMRect): number => rect.top + rect.height / 2;

/** The h1's first line of text: the first box of a range over its contents. */
const firstLineOf = (heading: Element): DOMRect => {
  const range = document.createRange();
  range.selectNodeContents(heading);
  const [first] = range.getClientRects();
  if (first === undefined) throw new Error('the title has no text');
  return first;
};

const titleLine = (): DOMRect => firstLineOf(browser.getByRole('heading', { level: 1 }).element());

const rectOf = (locator: Locator): DOMRect => locator.element().getBoundingClientRect();

afterEach(async () => {
  await browser.viewport(1280, 800);
});

describe('ShareControl in the thread header', () => {
  it('fits a phone-width header: the row wraps, the title keeps its width, nothing scrolls sideways', async () => {
    await browser.viewport(360, 740);
    await setup(URL_);

    await expect.element(browser.getByRole('button', { name: '公開をやめる' })).toBeVisible();
    await expect.element(browser.getByText('公開中')).toBeVisible();
    const title = browser.getByRole('heading', { level: 1 }).element().getBoundingClientRect();
    expect(title.width).toBeGreaterThan(200);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth);
    for (const name of ['共有', '公開URLをコピー', '公開をやめる']) {
      expect(browser.getByRole('button', { name }).element().getBoundingClientRect().right).toBeLessThanOrEqual(360);
    }
  });

  it('hands the focus to 公開URLをコピー once the thread is published', async () => {
    await setup(null);

    await press(browser.getByRole('button', { name: '外部に公開' }));

    await expect.element(browser.getByRole('button', { name: '公開URLをコピー' })).toHaveFocus();
  });

  it.each([
    ['published', null, URL_, '外部に公開', '公開URLをコピー'],
    ['revoked', { url: URL_ }, null, '公開URLをコピー', '外部に公開'],
    ['revoked', { url: URL_ }, null, '公開をやめる', '外部に公開'],
  ])('hands the focus on when the thread turns out to be %s elsewhere and the button that had it is replaced (%#)', async (_name, share, now, held, next) => {
    let answer: () => void = () => undefined;
    const beforeCheck = new Promise<void>((resolve) => (answer = resolve));
    await setup(now, NOW, { share, beforeCheck });
    const button = browser.getByRole('button', { name: held });
    await expect.element(button).toBeVisible();
    button.element().focus();
    await expect.element(button).toHaveFocus();

    answer();

    await expect.element(browser.getByRole('button', { name: next })).toHaveFocus();
  });

  it.each(['共有', undefined])('leaves the focus where it is when the replaced button did not have it (%s)', async (held) => {
    let answer: () => void = () => undefined;
    const beforeCheck = new Promise<void>((resolve) => (answer = resolve));
    await setup(URL_, NOW, { share: null, beforeCheck });
    await expect.element(browser.getByRole('button', { name: '外部に公開' })).toBeVisible();
    // The reader was on 外部に公開 before, and left it.
    browser.getByRole('button', { name: '外部に公開' }).element().focus();
    browser.getByRole('button', { name: '外部に公開' }).element().blur();
    if (held !== undefined) browser.getByRole('button', { name: held }).element().focus();
    const before = document.activeElement;

    answer();

    await expect.element(browser.getByRole('button', { name: '公開URLをコピー' })).toBeVisible();
    expect(document.activeElement).toBe(before);
  });

  it('covers Latest with the dialog, focuses キャンセル, and hands the focus to 外部に公開 after the revoke', async () => {
    await setup(URL_);

    await press(browser.getByRole('button', { name: '公開をやめる' }));
    const dialog = browser.getByRole('alertdialog');
    await expect.element(dialog).toBeVisible();
    await expect.element(browser.getByRole('button', { name: 'キャンセル' })).toHaveFocus();
    const latest = document.querySelector('button[aria-label="最新へ"]')?.getBoundingClientRect();
    const top = latest === undefined ? null : document.elementFromPoint(latest.x + latest.width / 2, latest.y + latest.height / 2);
    expect(top?.closest('button[aria-label="最新へ"]')).toBeNull();
    // Above Latest in any layout, not only in this one: the scrim's z-index outranks the fixed button's.
    const scrim = overlayOf(dialog.element());
    const latestButton = document.querySelector('button[aria-label="最新へ"]');
    expect(scrim === null ? Number.NaN : zOf(scrim)).toBeGreaterThan(latestButton === null ? Number.NaN : zOf(latestButton));

    await press(dialog.getByRole('button', { name: '公開をやめる' }));

    await expect.element(browser.getByRole('button', { name: '外部に公開' })).toHaveFocus();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });
  /** 公開中 on the title's first line, right after the title: not under it. */
  const expectBadgeOnFirstLine = (): void => {
    const badge = rectOf(browser.getByText('公開中'));
    const line = titleLine();
    expect(Math.abs(centreOf(badge) - centreOf(line))).toBeLessThanOrEqual(2);
    expect(badge.left).toBeGreaterThanOrEqual(rectOf(browser.getByRole('heading', { level: 1 })).right);
    expect(badge.top).toBeLessThan(line.bottom);
  };

  it("centres 公開中 and 共有 on the title's first line on a wide screen", async () => {
    await setup(URL_);

    await expect.element(browser.getByText('公開中')).toBeVisible();

    expectBadgeOnFirstLine();
    expect(Math.abs(centreOf(rectOf(browser.getByRole('button', { name: '共有' }))) - centreOf(titleLine()))).toBeLessThanOrEqual(2);
  });

  it('moves the buttons, still one row, under the title on a phone, with 公開中 on its first line', async () => {
    await browser.viewport(360, 740);
    await setup(URL_);

    await expect.element(browser.getByRole('button', { name: '公開をやめる' })).toBeVisible();
    const tops = ['共有', '公開URLをコピー', '公開をやめる'].map((name) => rectOf(browser.getByRole('button', { name })).top);
    const titleBottom = rectOf(browser.getByRole('heading', { level: 1 })).bottom;

    for (const top of tops) {
      expect(Math.abs(top - (tops[0] ?? Number.NaN))).toBeLessThanOrEqual(1);
      expect(top).toBeGreaterThanOrEqual(titleBottom);
    }
    expectBadgeOnFirstLine();
  });

  it("centres 外部に公開 on the title's first line", async () => {
    await setup(null);

    const publish = browser.getByRole('button', { name: '外部に公開' });
    await expect.element(publish).toBeVisible();

    expect(Math.abs(centreOf(rectOf(publish)) - centreOf(titleLine()))).toBeLessThanOrEqual(2);
  });

  it('draws the header buttons as squares of at least 44 px', async () => {
    await setup(URL_);

    await expect.element(browser.getByRole('button', { name: '公開をやめる' })).toBeVisible();
    for (const name of ['共有', '公開URLをコピー', '公開をやめる']) {
      const rect = rectOf(browser.getByRole('button', { name }));
      expect(rect.width).toBeGreaterThanOrEqual(44);
      expect(rect.height).toBe(rect.width);
    }
  });

  it('names the focused icon in a tooltip', async () => {
    await setup(URL_);
    const share = browser.getByRole('button', { name: '共有' });
    await expect.element(share).toBeVisible();
    browser.getByRole('button', { name: '最新へ' }).element().focus();

    await userEvent.tab();

    await expect.element(share).toHaveFocus();
    await expect.element(browser.getByRole('tooltip')).toHaveTextContent('共有');
    await userEvent.tab();
    await expect.element(browser.getByRole('tooltip')).toHaveTextContent('公開URLをコピー');
  });

  it('starts the clipboard write inside the press, while the publish is still on its way', async () => {
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    let written: readonly { readonly active: boolean; readonly text: string }[] = [];
    // Only a real activation lets the write through: the state is read where the browser would judge it.
    const write = async ([item]: readonly ClipboardItem[]): Promise<void> => {
      const active = navigator.userActivation.isActive;
      answer();
      const blob = await item?.getType('text/plain');
      written = [...written, { active, text: (await blob?.text()) ?? '' }];
    };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write, writeText: async () => Promise.reject(new Error('late')) } });
    try {
      await setup(null, answered);
      await press(browser.getByRole('button', { name: '外部に公開' }));

      await expect.element(browser.getByText('公開中')).toBeVisible();
      await expect.element(browser.getByText('コピーしました')).toBeVisible();
      expect(written).toEqual([{ active: true, text: URL_ }]);
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });
});
