import type { BoardSlug, Post, PostNo, Thread } from '@bot-2ch/domain/model';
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
import { BOARD_ACTIVITY_KEY } from '../api/social';
import { DEFAULT_VIEW_POLICY, type ViewPolicy, ViewPolicyProvider } from '../share/view-policy';
import { type ThreadPostsData, appendPosts, latestThread, markThreadDeleted, relocateThread, threadPostsKey } from '../thread/cache';
import { ThreadView } from '../thread/thread-view';

// An admin deletes or moves the thread, or deletes a post, from the thread page, in Chromium and WebKit: who sees the controls,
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
type Options = {
  readonly admin?: boolean;
  readonly policy?: ViewPolicy;
  readonly answer?: () => Promise<Response>;
  readonly entry?: string;
  readonly boards?: () => Promise<Response>;
  readonly topics?: () => Promise<Response>;
};

const boardOf = (slug: string, title: string) => ({ board: { slug, title, description: '', createdAt: 1, lastPostedAt: 1 }, threadCount: 1 });
const BOARDS = [boardOf(thread.board, 'ニュース'), boardOf('dev', '開発'), boardOf('chat', '雑談')];

const topicOn = (threadID: string) => ({ id: 7, threadID, board: thread.board, title: thread.title, ask: '聞きたい', startedAt: 1, endsAt: 9_000_000_000_000, postCount: 5 });
const topicsOf = (...topics: readonly ReturnType<typeof topicOn>[]): Response => json({ now: 1, topics });

const setup = async ({
  admin = true,
  policy = DEFAULT_VIEW_POLICY,
  answer = async () => json({ deleted: {} }),
  entry = `/${thread.board}/${THREAD_ID}`,
  boards = async () => json({ boards: BOARDS }),
  topics = async () => topicsOf(),
}: Options = {}) => {
  let sent: readonly Sent[] = [];
  let reads: readonly string[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const path = input instanceof Request ? input.url : input.toString();
    if (init?.method === 'DELETE' || init?.method === 'POST') {
      sent = [...sent, { path, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined }];
      return answer();
    }
    reads = [...reads, path];
    if (path.endsWith('/api/activity/boards')) return boards();
    if (path.endsWith('/api/topics')) return topics();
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
  const router = createRouter({ routeTree: root.addChildren([view, board]), history: createMemoryHistory({ initialEntries: [entry] }), scrollRestoration: true });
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

const moveItem = () => browser.getByRole('menuitem', { name: '板を移動' });
const moveDialog = () => browser.getByRole('dialog', { name: `スレ「${thread.title}」を移動` });
const destination = () => browser.getByRole('button', { name: '移動先' });
const moveSubmit = () => browser.getByRole('button', { name: '移動する' });
const optionNames = () =>
  browser
    .getByRole('option')
    .elements()
    .map((one) => one.textContent);
const boardInCache = (queryClient: QueryClient) => {
  const data = queryClient.getQueryData<ThreadPostsData>(threadPostsKey(THREAD_ID));
  return data === undefined ? undefined : latestThread(data)?.board;
};

const openMoveDialog = async (): Promise<void> => {
  await expect.element(threadMenu()).toBeVisible();
  threadMenu().element().focus({ preventScroll: true });
  await userEvent.keyboard('{Enter}');
  await press(moveItem());
  await expect.element(moveDialog()).toBeVisible();
};

const choose = async (name: string): Promise<void> => {
  await press(destination());
  await press(browser.getByRole('option', { name }));
  await expect.element(browser.getByRole('listbox')).not.toBeInTheDocument();
};

const fillMove = async (): Promise<void> => {
  await openMoveDialog();
  await choose('開発 /dev/');
  await browser.getByRole('textbox', { name: '移動の理由' }).fill(' 板違い ');
};

const held = () => {
  let release: (response: Response) => void = () => undefined;
  const answer = async () => new Promise<Response>((resolve) => (release = resolve));
  return { answer, release: (response: Response) => release(response) };
};

/** Until what the queries last told React is on screen; they tell it in a later task. */
const painted = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  await new Promise((resolve) => requestAnimationFrame(resolve));
};

describe('moving the thread', () => {
  afterEach(async () => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    await browser.viewport(1280, 800);
  });

  it('asks for another board and a reason, and reads the boards only then', async () => {
    const { reads } = await setup();
    await expect.element(threadMenu()).toBeVisible();
    expect(reads().filter((path) => path.endsWith('/api/activity/boards'))).toEqual([]);

    await openMoveDialog();

    await expect.element(moveDialog().getByText('ニュース /news/')).toBeVisible();
    await expect.element(moveSubmit()).toBeDisabled();
    await press(destination());
    await expect.poll(optionNames).toEqual(['開発 /dev/', '雑談 /chat/']);
  });

  // The router treats a URL with a hash and one without in different ways.
  it.each([
    ['a link to a post', 'res-4'],
    ['the thread itself', ''],
  ])('opened from %s: takes the URL to the new board without moving the page, and is ready to move again', async (_from, hash) => {
    await browser.viewport(1280, 360);
    const { sent, router, queryClient } = await setup({ entry: `/${thread.board}/${THREAD_ID}?q=kept${hash === '' ? '' : `#${hash}`}` });
    await expect.element(threadMenu()).toBeVisible();
    // The jump to the linked post comes first: the reader scrolls on from there.
    await expect.poll(() => window.scrollY > 0).toBe(hash !== '');
    await fillMove();
    window.scrollTo({ top: 30, behavior: 'instant' });
    const heading = browser.getByRole('heading', { level: 1 }).element();
    const places = () => [heading, threadMenu().element()].map((element) => JSON.stringify(element.getBoundingClientRect()));
    const before = places();

    await press(moveSubmit());

    await expect.poll(() => router.state.location.pathname).toBe(`/dev/${THREAD_ID}`);
    await expect.element(moveDialog()).not.toBeInTheDocument();
    await expect.poll(() => router.state.status).toBe('idle');
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(window.scrollY).toBe(30);
    expect(router.state.location.searchStr).toBe('?q=kept');
    expect(router.state.location.hash).toBe(hash);
    expect(browser.getByRole('heading', { level: 1 }).element()).toBe(heading);
    expect(places()).toEqual(before);
    expect(boardInCache(queryClient)).toBe('dev');
    expect(sent()).toEqual([{ path: `/api/threads/${THREAD_ID}/move`, body: { board: 'dev', reason: '板違い' } }]);
    await expect.poll(() => document.activeElement).toBe(threadMenu().element());

    await openMoveDialog();
    await expect.element(moveDialog().getByText('開発 /dev/')).toBeVisible();
    await press(destination());
    await expect.poll(optionNames).toEqual(['ニュース /news/', '雑談 /chat/']);
  });

  it('replaces the old URL in the history', async () => {
    const { router } = await setup();
    const length = router.history.length;
    await fillMove();

    await press(moveSubmit());

    await expect.poll(() => router.state.location.pathname).toBe(`/dev/${THREAD_ID}`);
    expect(router.history.length).toBe(length);
  });

  it('ends the same way when a pull shows the new board before our own answer', async () => {
    const { answer, release } = held();
    const { queryClient, router } = await setup({ answer });
    await fillMove();
    await press(moveSubmit());
    queryClient.setQueryData<ThreadPostsData>(threadPostsKey(THREAD_ID), (data) => (data === undefined ? data : relocateThread(data, 'dev' as BoardSlug)));
    await expect.element(moveDialog().getByText('ニュース /news/')).toBeVisible();

    release(json({ moved: {} }));

    await expect.poll(() => router.state.location.pathname).toBe(`/dev/${THREAD_ID}`);
    await expect.element(moveDialog()).not.toBeInTheDocument();
    expect(boardInCache(queryClient)).toBe('dev');
  });

  // A pull sent before the move can land after it and put the old board back until the next one.
  it('puts the cache right from the menu when a late pull wrote the old board back', async () => {
    let left = [json({ moved: {} }), json({ error: 'ALREADY_ON_BOARD' }, 409)];
    const { queryClient, router, sent } = await setup({
      answer: async () => {
        const [next = json({}, 500), ...rest] = left;
        left = rest;
        return next;
      },
    });
    await fillMove();
    await press(moveSubmit());
    await expect.poll(() => router.state.location.pathname).toBe(`/dev/${THREAD_ID}`);
    const heading = browser.getByRole('heading', { level: 1 }).element();

    queryClient.setQueryData<ThreadPostsData>(threadPostsKey(THREAD_ID), (data) =>
      data === undefined ? data : appendPosts(data, { thread: current, posts: [], nextAfterNo: null, nextBeforeNo: null }),
    );
    expect(boardInCache(queryClient)).toBe(thread.board);
    expect(router.state.location.pathname).toBe(`/dev/${THREAD_ID}`);
    expect(browser.getByRole('heading', { level: 1 }).element()).toBe(heading);

    await openMoveDialog();
    await expect.element(moveDialog().getByText('ニュース /news/')).toBeVisible();
    await choose('開発 /dev/');
    await browser.getByRole('textbox', { name: '移動の理由' }).fill('板違い');
    await press(moveSubmit());

    await expect.element(moveDialog()).not.toBeInTheDocument();
    await expect.poll(() => boardInCache(queryClient)).toBe('dev');
    expect(router.state.location.pathname).toBe(`/dev/${THREAD_ID}`);
    expect(sent()).toHaveLength(2);
  });

  it('takes "already on that board" as done: an earlier answer was lost', async () => {
    const { router } = await setup({ answer: async () => json({ error: 'ALREADY_ON_BOARD' }, 409) });
    await fillMove();

    await press(moveSubmit());

    await expect.poll(() => router.state.location.pathname).toBe(`/dev/${THREAD_ID}`);
    await expect.element(moveDialog()).not.toBeInTheDocument();
  });

  it('says why it failed, keeping what was written and the URL', async () => {
    const { router } = await setup({ answer: async () => json({ error: 'BOARD_NOT_FOUND' }, 404) });
    await fillMove();

    await press(moveSubmit());

    await expect.element(browser.getByRole('alert')).toHaveTextContent('移動先の板は削除されています。別の板を選んでください。');
    await expect.element(browser.getByRole('textbox', { name: '移動の理由' })).toHaveValue('板違い');
    expect(router.state.location.pathname).toBe(`/${thread.board}/${THREAD_ID}`);
  });

  it('says it is reading the boards, then that it could not, and reads them again when opened again', async () => {
    const gate = held();
    let reading = gate.answer;
    const { sent } = await setup({ boards: async () => reading() });
    await openMoveDialog();
    await expect.element(destination()).toHaveTextContent('板を読み込んでいます…');
    await expect.element(browser.getByRole('alert')).not.toBeInTheDocument();

    gate.release(json({ error: 'STORAGE_UNAVAILABLE' }, 503));

    await expect.element(browser.getByRole('alert')).toHaveTextContent('板の一覧を読めませんでした。閉じてから、もう一度開いてください。');
    await expect.element(destination()).toHaveTextContent('板を選ぶ');
    await expect.element(moveSubmit()).toBeDisabled();
    await expect.element(moveDialog().getByText('/news/')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(moveDialog()).not.toBeInTheDocument();
    await expect.poll(() => document.activeElement).toBe(threadMenu().element());

    reading = async () => json({ boards: BOARDS });
    await openMoveDialog();

    await press(destination());
    await expect.poll(optionNames).toEqual(['開発 /dev/', '雑談 /chat/']);
    expect(browser.getByRole('alert').query()).toBeNull();
    expect(sent()).toEqual([]);
  });

  it('leaves the error as it is, not announced again, while it tries to read the boards again', async () => {
    const gate = held();
    let reading = async () => json({ error: 'STORAGE_UNAVAILABLE' }, 503);
    const { queryClient, reads } = await setup({ boards: async () => reading() });
    const boardReads = () => reads().filter((path) => path.endsWith('/api/activity/boards')).length;
    const failures = () => queryClient.getQueryState(BOARD_ACTIVITY_KEY)?.errorUpdateCount;
    await openMoveDialog();
    await expect.element(browser.getByRole('alert')).toBeVisible();
    const alert = browser.getByRole('alert').element();

    reading = gate.answer;
    void queryClient.refetchQueries({ queryKey: BOARD_ACTIVITY_KEY });
    await expect.poll(boardReads).toBe(2);
    await painted();
    expect(browser.getByRole('alert').query()).toBe(alert);

    gate.release(json({ error: 'STORAGE_UNAVAILABLE' }, 503));
    await expect.poll(failures).toBe(2);
    await painted();
    expect(browser.getByRole('alert').query()).toBe(alert);

    reading = async () => json({ boards: BOARDS });
    void queryClient.refetchQueries({ queryKey: BOARD_ACTIVITY_KEY });
    await expect.element(browser.getByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps to the boards it has, saying nothing, when reading them again fails', async () => {
    let reading = async () => json({ boards: BOARDS });
    const { reads } = await setup({ boards: async () => reading() });
    await openMoveDialog();
    await expect.element(moveDialog().getByText('ニュース /news/')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(moveDialog()).not.toBeInTheDocument();
    reading = async () => json({ error: 'STORAGE_UNAVAILABLE' }, 503);

    await openMoveDialog();

    await expect.poll(() => reads().filter((path) => path.endsWith('/api/activity/boards')).length).toBe(2);
    await press(destination());
    await expect.poll(optionNames).toEqual(['開発 /dev/', '雑談 /chat/']);
    expect(browser.getByRole('alert').query()).toBeNull();
  });

  it('says there is no other board to move to', async () => {
    await setup({ boards: async () => json({ boards: [boardOf(thread.board, 'ニュース')] }) });

    await openMoveDialog();

    await expect.element(destination()).toHaveTextContent('移せる板がほかにありません。');
    await expect.element(moveSubmit()).toBeDisabled();
  });

  it('reads the boards again when the destination is gone, and will not send to it', async () => {
    let boards = BOARDS;
    const { sent } = await setup({ boards: async () => json({ boards }), answer: async () => json({ error: 'BOARD_NOT_FOUND' }, 404) });
    await fillMove();
    boards = BOARDS.filter((one) => one.board.slug !== 'dev');

    await press(moveSubmit());

    await expect.element(browser.getByRole('alert')).toHaveTextContent('移動先の板は削除されています。別の板を選んでください。');
    await expect.element(destination()).toHaveTextContent('板を選ぶ');
    await expect.element(moveSubmit()).toBeDisabled();
    await press(destination());
    await expect.poll(optionNames).toEqual(['雑談 /chat/']);
    expect(sent()).toHaveLength(1);
  });
});

const setItem = () => browser.getByRole('menuitem', { name: '議題にする' });
const endItem = () => browser.getByRole('menuitem', { name: '議題を終える' });
const setDialog = () => browser.getByRole('dialog', { name: '議題にする' });
const endDialog = () => browser.getByRole('alertdialog', { name: '議題を終えますか？' });
const askField = () => browser.getByRole('textbox', { name: '聞きたいこと' });
const setSubmit = () => setDialog().getByRole('button', { name: '議題にする' });
const endSubmit = () => endDialog().getByRole('button', { name: '議題を終える' });
const topicReads = (reads: readonly string[]) => reads.filter((path) => path.endsWith('/api/topics'));

const openMenu = async (): Promise<void> => {
  await expect.element(threadMenu()).toBeVisible();
  threadMenu().element().focus({ preventScroll: true });
  await userEvent.keyboard('{Enter}');
  await expect.element(browser.getByRole('menu')).toBeVisible();
};
const closeMenu = async (): Promise<void> => {
  await userEvent.keyboard('{Escape}');
  await expect.element(browser.getByRole('menu')).not.toBeInTheDocument();
};
const itemNames = () =>
  browser
    .getByRole('menuitem')
    .elements()
    .map((one) => one.textContent);

/** Waits for the topics to be read: the item comes with them. */
const openTopicDialog = async (item: () => Locator): Promise<void> => {
  await openMenu();
  await press(item());
};

/** A server that has a topic on this thread, or none, and whose writes answer in turn. */
const topicServer = (hasTopic: boolean, ...answers: readonly (() => Promise<Response>)[]) => {
  let isSet = hasTopic;
  let left = answers;
  return {
    topics: async () => (isSet ? topicsOf(topicOn(THREAD_ID)) : topicsOf()),
    answer: async () => {
      const [next, ...rest] = left;
      left = rest;
      isSet = !hasTopic;
      return next === undefined ? json({}) : next();
    },
  };
};
const lost = async (): Promise<Response> => {
  throw new TypeError('the answer was lost');
};

describe('who sees the topic items', () => {
  it('offers an admin 議題にする above 板を移動, on a thread without a topic', async () => {
    await setup({ topics: async () => topicsOf(topicOn('another-thread')) });
    await openMenu();

    await expect.poll(itemNames).toEqual(['議題にする', '板を移動', 'スレを削除']);
  });

  it('offers 議題を終える on a thread with one', async () => {
    await setup({ topics: async () => topicsOf(topicOn(THREAD_ID)) });
    await openMenu();

    await expect.poll(itemNames).toEqual(['議題を終える', '板を移動', 'スレを削除']);
  });

  it('offers neither while the topics cannot be read, and keeps the rest', async () => {
    const { reads } = await setup({ topics: async () => json({ error: 'STORAGE_UNAVAILABLE' }, 503) });
    await openMenu();
    await expect.poll(() => topicReads(reads()).length).toBe(1);
    await painted();

    expect(itemNames()).toEqual(['板を移動', 'スレを削除']);
  });

  it('does not read the topics for a reader who is not an admin', async () => {
    const { reads } = await setup({ admin: false });
    await expect.poll(() => reads().some((path) => path.endsWith('/api/viewer'))).toBe(true);
    await painted();

    expect(topicReads(reads())).toEqual([]);
  });
});

describe('setting a topic', () => {
  it('sends the ask and the period, then offers to end it without a reload', async () => {
    const { sent, reads } = await setup(topicServer(false));
    await openTopicDialog(setItem);
    await expect.element(setSubmit()).toBeDisabled();
    await askField().fill(' 実測を聞きたい ');
    await setDialog().getByText('7日').click();

    await press(setSubmit());

    await expect.element(setDialog()).not.toBeInTheDocument();
    expect(sent()).toEqual([{ path: `/api/threads/${THREAD_ID}/topic`, body: { ask: '実測を聞きたい', days: 7 } }]);
    await expect.poll(() => document.activeElement).toBe(threadMenu().element());
    await expect.poll(() => topicReads(reads()).length).toBe(2);
    await openMenu();
    await expect.element(endItem()).toBeVisible();
    expect(setItem().query()).toBeNull();
  });

  it('sends one request however often it is pressed', async () => {
    const { answer, release } = held();
    const { sent } = await setup({ answer });
    await openTopicDialog(setItem);
    await askField().fill('実測を聞きたい');
    setSubmit().element().focus();
    await userEvent.keyboard('{Enter}{Enter}{Enter}');

    await expect.poll(() => sent().length).toBe(1);
    await userEvent.keyboard('{Enter}');
    release(json({ topic: {} }));

    await expect.element(setDialog()).not.toBeInTheDocument();
    expect(sent()).toHaveLength(1);
  });

  it('ends as a success when the answer was lost and the admin presses again', async () => {
    const { sent } = await setup(topicServer(false, lost, async () => json({ topic: {} })));
    await openTopicDialog(setItem);
    await askField().fill('実測を聞きたい');
    await press(setSubmit());
    await expect.element(browser.getByRole('alert')).toHaveTextContent('うまくいきませんでした。もう一度試してください。');

    await press(setSubmit());

    await expect.element(setDialog()).not.toBeInTheDocument();
    expect(sent()).toHaveLength(2);
    expect(sent()[1]).toEqual(sent()[0]);
  });

  it('reads the topics again after a lost answer, under the dialog that keeps what was written', async () => {
    const { reads } = await setup(topicServer(false, lost));
    await openTopicDialog(setItem);
    await askField().fill('実測を聞きたい');

    await press(setSubmit());

    await expect.poll(() => topicReads(reads()).length).toBe(2);
    await expect.element(browser.getByRole('alert')).toHaveTextContent('うまくいきませんでした。もう一度試してください。');
    await expect.element(askField()).toHaveValue('実測を聞きたい');
    await userEvent.keyboard('{Escape}');
    await expect.element(setDialog()).not.toBeInTheDocument();
    await openMenu();
    await expect.element(endItem()).toBeVisible();
    await closeMenu();
  });

  it.each([
    ['TOPIC_LIMIT', '議題は3件までです。どれかを終えてから出してください。'],
    ['THREAD_FULL', 'このスレにはもう書き込めないので、議題にできません。'],
  ])('says why %s refused it, keeping what was written', async (error, message) => {
    await setup({ answer: async () => json({ error }, 409) });
    await openTopicDialog(setItem);
    await askField().fill('実測を聞きたい');

    await press(setSubmit());

    await expect.element(browser.getByRole('alert')).toHaveTextContent(message);
    await expect.element(askField()).toHaveValue('実測を聞きたい');
  });

  it('sends nothing on cancel, and gives the focus back to ⋯', async () => {
    const { sent } = await setup();
    await openTopicDialog(setItem);
    await expect.element(setDialog()).toBeVisible();

    await userEvent.keyboard('{Escape}');

    await expect.element(setDialog()).not.toBeInTheDocument();
    await expect.poll(() => document.activeElement).toBe(threadMenu().element());
    expect(sent()).toEqual([]);
  });
});

describe('ending a topic', () => {
  it('asks only to confirm, ends that topic, then offers to set one', async () => {
    const { sent } = await setup(topicServer(true));
    await openTopicDialog(endItem);
    await expect.element(endDialog().getByText('スレはそのまま残ります。')).toBeVisible();
    expect(browser.getByRole('textbox').query()).toBeNull();

    await press(endSubmit());

    await expect.element(endDialog()).not.toBeInTheDocument();
    expect(sent()).toEqual([{ path: '/api/topics/7', body: {} }]);
    await openMenu();
    await expect.element(setItem()).toBeVisible();
    await closeMenu();
  });

  it('offers to set one once the reread after a lost answer shows the topic is gone', async () => {
    const { reads } = await setup(topicServer(true, lost));
    await openTopicDialog(endItem);

    await press(endSubmit());

    await expect.poll(() => topicReads(reads()).length).toBe(2);
    await expect.element(browser.getByRole('alert')).toHaveTextContent('うまくいきませんでした。もう一度試してください。');
    await userEvent.keyboard('{Escape}');
    await expect.element(endDialog()).not.toBeInTheDocument();
    await openMenu();
    await expect.element(setItem()).toBeVisible();
    expect(endItem().query()).toBeNull();
    await closeMenu();
  });

  it('ends as a success when the topic is already gone', async () => {
    await setup(topicServer(true, async () => json({ error: 'TOPIC_NOT_FOUND' }, 404)));
    await openTopicDialog(endItem);

    await press(endSubmit());

    await expect.element(endDialog()).not.toBeInTheDocument();
    await openMenu();
    await expect.element(setItem()).toBeVisible();
  });
});
