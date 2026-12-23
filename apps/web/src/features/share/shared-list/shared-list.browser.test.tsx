import type { BoardSlug, ThreadID } from '@bot-2ch/domain/model';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { page as browser, userEvent, type Locator } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { QueryBoundary } from '../../../components/query-boundary';
import type { PublishedThread } from '../../../server/services/types';
import '../../../styles.css';
import { ApiClientProvider } from '../../api/api-context';
import { createApiClient } from '../../api/client';
import { SharedList, SharedListSkeleton } from './index';

// The published list with the real stylesheet (Chromium and WebKit): a phone-width row, and where the focus goes when
// a revoke takes the row that had it.

const share = (id: string, title: string): PublishedThread => ({
  threadID: id as ThreadID,
  board: 'a-board-with-quite-a-long-slug' as BoardSlug,
  title,
  url: `https://share.example/s/${id}`,
  publishedAt: Date.UTC(2025, 11, 18, 19, 1, 0),
});

const SHORT = share('t1', '雑談スレ');
const LONG = share('t2', '長いスレタイ'.repeat(12));
const UNBROKEN = share('t3', 'x'.repeat(120));

const json = (body: unknown): Response => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

const NO_KEYS: readonly unknown[] = [];

/** A server that lists what is left after each revoke; with `isAnswerLost`, the revoke's answer never arrives. */
const setup = async (initial: readonly PublishedThread[], isAnswerLost = false) => {
  let shares = initial;
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input instanceof Request ? input.url : input);
    if (init?.method !== 'DELETE') return json({ shares, truncated: false });
    shares = shares.filter((row) => url !== `/api/threads/${row.threadID}/share`);
    return isAnswerLost ? new Response(JSON.stringify({ error: 'STORAGE_UNAVAILABLE' }), { status: 503 }) : json({ share: null });
  };
  const rootRoute = createRootRoute({ component: Outlet });
  const list = () => (
    <QueryBoundary fallback={<SharedListSkeleton />} resetKeys={NO_KEYS}>
      <SharedList />
    </QueryBoundary>
  );
  const router = createRouter({
    routeTree: rootRoute.addChildren([createRoute({ getParentRoute: () => rootRoute, path: '/', component: list })]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ApiClientProvider client={createApiClient(fetch)}>
        <RouterProvider router={router} />
      </ApiClientProvider>
    </QueryClientProvider>,
  );
};

// WebKit under Playwright sometimes drops a pointer click on the test frame: focus + Enter reaches the control directly.
const press = async (control: Locator): Promise<void> => {
  await expect.element(control).toBeVisible();
  control.element().focus();
  await userEvent.keyboard('{Enter}');
};

const rowOf = (title: string): Locator => browser.getByRole('listitem').filter({ hasText: title });
const list = (): Locator => browser.getByRole('region', { name: '公開中のスレ' });

/** From the row's ⋯ menu. */
const openRevoke = async (title: string): Promise<void> => {
  await press(rowOf(title).getByRole('button', { name: 'スレの操作' }));
  await press(browser.getByRole('menuitem', { name: '公開をやめる' }));
};

const revoke = async (title: string): Promise<void> => {
  await openRevoke(title);
  await expect.element(browser.getByRole('button', { name: 'キャンセル' })).toHaveFocus();
  await press(browser.getByRole('alertdialog').getByRole('button', { name: '公開をやめる' }));
};

/** Past react-aria's own restore, which runs a frame after the dialog is gone. */
const frames = async (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

afterEach(async () => {
  await browser.viewport(1280, 800);
});

describe('SharedList', () => {
  it.each([1280, 360])('keeps the buttons beside the text at %i px, with nothing scrolling sideways', async (width) => {
    await browser.viewport(width, 740);
    await setup([SHORT, LONG, UNBROKEN]);

    for (const { title } of [SHORT, LONG, UNBROKEN]) {
      const row = rowOf(title);
      await expect.element(row).toBeVisible();
      const link = row.getByRole('link').element().getBoundingClientRect();
      const copy = row.getByRole('button', { name: '公開URLをコピー' }).element().getBoundingClientRect();
      const stop = row.getByRole('button', { name: 'スレの操作' }).element().getBoundingClientRect();
      const time = row.element().querySelector('time')?.getBoundingClientRect();
      expect(copy.left).toBeGreaterThanOrEqual(link.right);
      expect(copy.left).toBeGreaterThanOrEqual(time?.right ?? Number.NaN);
      expect(copy.top).toBeLessThan(link.bottom);
      expect(stop.top).toBe(copy.top);
      expect(stop.left).toBeGreaterThanOrEqual(copy.right);
      expect(stop.right).toBeLessThanOrEqual(width);
      expect([copy.width, copy.height, stop.width, stop.height]).toEqual([24, 24, 24, 24]);
    }
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth);
  });

  it('keeps a dialog that names a long title inside a phone', async () => {
    await browser.viewport(360, 740);
    await setup([UNBROKEN]);

    await openRevoke(UNBROKEN.title);

    const dialog = browser.getByRole('alertdialog', { name: UNBROKEN.title });
    await expect.element(dialog).toBeVisible();
    expect(dialog.element().scrollWidth).toBeLessThanOrEqual(dialog.element().clientWidth);
    expect(dialog.element().getBoundingClientRect().right).toBeLessThanOrEqual(360);
  });

  it('moves the focus to the list when a revoke removes the row, and to the same place when it was the last one', async () => {
    await setup([SHORT, LONG]);

    await revoke(SHORT.title);
    await expect.element(list()).toHaveFocus();
    // The preset draws the keyboard ring on ::after; an outline of its own would be a second one.
    expect(getComputedStyle(list().element()).outlineStyle).toBe('none');

    await frames();
    await expect.element(list()).toHaveFocus();
    expect(browser.getByRole('listitem').elements()).toHaveLength(1);
    // The next Tab goes on from the list, to what is left of it.
    await userEvent.tab();
    expect(list().element().contains(document.activeElement)).toBe(true);

    await revoke(LONG.title);
    await expect.element(browser.getByText('公開中のスレはありません', { exact: false })).toBeVisible();
    await frames();
    await expect.element(list()).toHaveFocus();
  });

  it('moves the focus to the list when the dialog of a revoke without an answer is cancelled, and the link turns out to be gone', async () => {
    await setup([SHORT, LONG], true);
    await revoke(SHORT.title);
    await expect.element(browser.getByRole('alert')).toBeVisible();

    await press(browser.getByRole('button', { name: 'キャンセル' }));

    await expect.element(rowOf(SHORT.title)).not.toBeInTheDocument();
    await expect.element(list()).toHaveFocus();
    await frames();
    await expect.element(list()).toHaveFocus();
    expect(browser.getByRole('listitem').elements()).toHaveLength(1);
  });

  it('gives the focus back to the menu button when the dialog is cancelled', async () => {
    await setup([SHORT, LONG]);
    const menu = rowOf(SHORT.title).getByRole('button', { name: 'スレの操作' });

    await openRevoke(SHORT.title);
    await expect.element(browser.getByRole('button', { name: 'キャンセル' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');

    await expect.element(menu).toHaveFocus();
    await expect.element(menu).toHaveAccessibleDescription(SHORT.title);
  });

  it("keeps the title as the focused button's description while its tooltip is up", async () => {
    await setup([SHORT]);
    const copy = rowOf(SHORT.title).getByRole('button', { name: '公開URLをコピー' });
    await expect.element(copy).toBeVisible();
    rowOf(SHORT.title).getByRole('link').element().focus();

    await userEvent.tab();

    await expect.element(browser.getByRole('tooltip')).toBeVisible();
    await expect.element(copy).toHaveAccessibleDescription(SHORT.title);
  });
});
