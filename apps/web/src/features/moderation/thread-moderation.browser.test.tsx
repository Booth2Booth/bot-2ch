import type { Post, PostNo, Thread } from '@bot-2ch/domain/model';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page as browser, userEvent, type Locator } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { FakeSocket } from '../../realtime/fake-socket.fixture';
import { THREAD_ID, thread, visiblePost } from '../../server/domain.fixture';
import '../../styles.css';
import { ApiClientProvider } from '../api/api-context';
import { createApiClient } from '../api/client';
import { DEFAULT_VIEW_POLICY, type ViewPolicy, ViewPolicyProvider } from '../share/view-policy';
import { type ThreadPostsData, markThreadDeleted, threadPostsKey } from '../thread/cache';
import { ThreadView } from '../thread/thread-view';

// An admin deletes the thread or one of its posts from the thread page, in Chromium and WebKit: who sees the controls,
// what is sent, where the reader ends up, and where the focus goes.

const post = (no: number): Post => ({
  ...visiblePost,
  no: no as PostNo,
  state: { kind: 'visible', author: { name: '名無し', trip: null }, body: { kind: 'full', markdown: `post ${no}`, chars: 10, textChars: 10 }, attachments: [], replyTo: [], correctedBy: [] },
});
const current: Thread = { ...thread, postCount: 5 };
const cached: ThreadPostsData = { pages: [{ thread: current, posts: [1, 2, 3, 4, 5].map(post), nextAfterNo: null, nextBeforeNo: null }], pageParams: [{ kind: 'head' }] };

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

type Sent = { readonly path: string; readonly body: unknown };
type Options = { readonly admin?: boolean; readonly policy?: ViewPolicy; readonly answer?: () => Promise<Response> };

const setup = async ({ admin = true, policy = DEFAULT_VIEW_POLICY, answer = async () => json({ deleted: {} }) }: Options = {}) => {
  let sent: readonly Sent[] = [];
  let reads: readonly string[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const path = input instanceof Request ? input.url : input.toString();
    if (init?.method === 'DELETE') {
      sent = [...sent, { path, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined }];
      return answer();
    }
    reads = [...reads, path];
    return path.endsWith('/api/viewer') ? json({ admin }) : json({ error: 'SHARE_UNAVAILABLE' }, 503);
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(threadPostsKey(THREAD_ID), cached);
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
  const router = createRouter({ routeTree: root.addChildren([view, board]), history: createMemoryHistory({ initialEntries: [`/${thread.board}/${THREAD_ID}`] }) });
  await render(
    <QueryClientProvider client={queryClient}>
      <ApiClientProvider client={createApiClient(fetch)}>
        <ViewPolicyProvider policy={policy}>
          <RouterProvider router={router as never} />
        </ViewPolicyProvider>
      </ApiClientProvider>
    </QueryClientProvider>,
  );
  await expect.element(browser.getByRole('heading', { level: 1 })).toBeVisible();
  return { queryClient, router, sent: () => sent, reads: () => reads };
};

/** Focus + Enter: WebKit under Playwright sometimes drops a pointer click on the test frame. */
const press = async (control: Locator): Promise<void> => {
  await expect.element(control).toBeVisible();
  control.element().focus();
  await userEvent.keyboard('{Enter}');
};

const menuButton = (no: number) => browser.getByRole('button', { name: `レス ${no} の操作` });
const threadMenu = () => browser.getByRole('button', { name: 'スレの操作' });
const openThreadDialog = async (): Promise<void> => {
  await press(threadMenu());
  await press(browser.getByRole('menuitem', { name: 'スレを削除' }));
};
const dialog = () => browser.getByRole('alertdialog');
const submit = () => browser.getByRole('button', { name: '削除する' });

const openPostDialog = async (no: number): Promise<void> => {
  await expect.element(threadMenu()).toBeVisible();
  await press(menuButton(no));
  await press(browser.getByRole('menuitem', { name: 'このレスを削除' }));
  await expect.element(dialog()).toBeVisible();
};

const writeReason = async (): Promise<void> => browser.getByRole('textbox', { name: '削除の理由' }).fill('荒らし');

beforeEach(() => {
  vi.stubGlobal(
    'WebSocket',
    class extends FakeSocket {
      constructor(url: string | URL) {
        super(String(url));
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('who sees the delete controls', () => {
  it('hides them from a reader who is not an admin', async () => {
    const { reads } = await setup({ admin: false });
    await expect.poll(() => reads().some((path) => path.endsWith('/api/viewer'))).toBe(true);

    await press(menuButton(3));
    await expect.element(browser.getByRole('menuitem', { name: 'このレスのリンクをコピー' })).toBeVisible();

    expect(browser.getByRole('menuitem').elements()).toHaveLength(1);
    expect(threadMenu().query()).toBeNull();
  });

  it('never shows them, nor asks who the reader is, where the page has no admin controls', async () => {
    const { reads } = await setup({ policy: { ...DEFAULT_VIEW_POLICY, live: false, publishControls: false, adminControls: false, backButton: false } });

    await press(menuButton(3));
    await expect.element(browser.getByRole('menuitem', { name: 'このレスのリンクをコピー' })).toBeVisible();

    expect(browser.getByRole('menuitem').elements()).toHaveLength(1);
    expect(threadMenu().query()).toBeNull();
    expect(reads()).toEqual([]);
  });
});

describe('deleting a post', () => {
  it('asks for a reason alone, then shows the post as deleted in place', async () => {
    const { sent, router } = await setup();
    await openPostDialog(3);
    await expect.element(browser.getByRole('alertdialog', { name: 'レス 3 を削除' })).toBeVisible();
    await expect.element(submit()).toBeDisabled();

    await writeReason();
    await press(submit());

    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.poll(() => document.getElementById('res-3')?.dataset['state']).toBe('deleted');
    expect(sent()).toEqual([{ path: `/api/threads/${THREAD_ID}/posts/3`, body: { reason: '荒らし' } }]);
    expect(router.state.location.pathname).toBe(`/${thread.board}/${THREAD_ID}`);
    await expect.poll(() => document.activeElement).toBe(menuButton(3).element());
    // The link stays; there is nothing left to delete.
    await press(menuButton(3));
    await expect.element(browser.getByRole('menuitem', { name: 'このレスのリンクをコピー' })).toBeVisible();
    expect(browser.getByRole('menuitem').elements()).toHaveLength(1);
  });

  it('gives focus back to ⋯ when the admin changes their mind', async () => {
    const { sent } = await setup();
    await openPostDialog(2);

    await userEvent.keyboard('{Escape}');

    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.poll(() => document.activeElement).toBe(menuButton(2).element());
    expect(sent()).toEqual([]);
  });

  it('keeps the dialog and the reason when it fails, and deletes on the next press', async () => {
    let left = [json({ error: 'STORAGE_UNAVAILABLE' }, 503), json({ deleted: {} })];
    const { sent } = await setup({
      answer: async () => {
        const [next = json({}, 500), ...rest] = left;
        left = rest;
        return next;
      },
    });
    await openPostDialog(4);
    await writeReason();
    await press(submit());

    await expect.element(browser.getByRole('alert')).toHaveTextContent('レスを削除できませんでした。少し待ってから、もう一度押してください。');
    await expect.element(browser.getByRole('textbox', { name: '削除の理由' })).toHaveValue('荒らし');
    expect(dialog().element().contains(document.activeElement)).toBe(true);
    await press(submit());

    await expect.poll(() => document.getElementById('res-4')?.dataset['state']).toBe('deleted');
    expect(sent()).toHaveLength(2);
  });

  it('sends one request however often the button is pressed', async () => {
    let answer: (response: Response) => void = () => undefined;
    const { sent } = await setup({ answer: async () => new Promise((resolve) => (answer = resolve)) });
    await openPostDialog(3);
    await writeReason();
    submit().element().focus();
    await userEvent.keyboard('{Enter}{Enter}{Enter}');

    await expect.poll(() => sent().length).toBe(1);
    await userEvent.keyboard('{Enter}');
    answer(json({ deleted: {} }));

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(sent()).toHaveLength(1);
  });
});

describe('deleting the thread', () => {
  it('names the thread and how many posts go, then moves to its board', async () => {
    const { sent, router } = await setup();
    await openThreadDialog();
    await expect.element(browser.getByRole('alertdialog', { name: `スレ「${thread.title}」を削除` })).toBeVisible();
    await expect.element(browser.getByText(/^5 件のレスと添付ファイル/)).toBeVisible();

    await writeReason();
    await press(submit());

    await expect.element(browser.getByText('板のページ')).toBeVisible();
    expect(router.state.location.pathname).toBe(`/${thread.board}`);
    expect(sent()).toEqual([{ path: `/api/threads/${THREAD_ID}`, body: { reason: '荒らし' } }]);
  });

  it('gives focus back to the button on cancel', async () => {
    await setup();
    await openThreadDialog();
    await expect.element(dialog()).toBeVisible();

    await userEvent.keyboard('{Escape}');

    await expect.poll(() => document.activeElement).toBe(threadMenu().element());
  });

  it('still moves to the board when the room says the thread is deleted before our own answer', async () => {
    let answer: (response: Response) => void = () => undefined;
    const { queryClient, router } = await setup({ answer: async () => new Promise((resolve) => (answer = resolve)) });
    await openThreadDialog();
    await writeReason();
    await press(submit());

    queryClient.setQueryData<ThreadPostsData>(threadPostsKey(THREAD_ID), (data) => (data === undefined ? data : markThreadDeleted(data, 1)));
    await expect.element(browser.getByText('This thread was deleted.')).toBeInTheDocument();
    answer(json({ deleted: {} }));

    await expect.poll(() => router.state.location.pathname).toBe(`/${thread.board}`);
  });
});
