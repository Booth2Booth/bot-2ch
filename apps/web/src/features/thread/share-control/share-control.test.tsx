// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THREAD_ID } from '../../../server/domain.fixture';
import { ApiClientProvider } from '../../api/api-context';
import { type ApiFetch, createApiClient } from '../../api/client';
import { threadShareQueryOptions } from '../../api/queries';
import { LinkNoticeProvider } from '../link-notice';
import { PublicActions, PublishActions, PublishBadge, usePublishedControl, useShareControl } from './index';

const URL_ = 'https://share.example/s/token';
const SHARE_PATH = `/api/threads/${THREAD_ID}/share`;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const urlText = (input: RequestInfo | URL): string => (input instanceof Request ? input.url : String(input));
const bodyOf = (init: RequestInit | undefined): unknown => (typeof init?.body === 'string' ? JSON.parse(init.body) : undefined);

type Answers = { readonly get: () => Response; readonly post?: () => Response; readonly del?: (body: unknown) => Response };

const fakeAPI = ({ get, post = () => json({ share: { url: URL_ } }), del = () => json({ share: null }) }: Answers) =>
  vi.fn<ApiFetch>(async (input, init) => {
    if (urlText(input) !== SHARE_PATH) return json({ error: 'NOT_FOUND' }, 404);
    switch (init?.method) {
      case 'POST':
        return post();
      case 'DELETE':
        return del(bodyOf(init));
      default:
        return get();
    }
  });

const Harness = () => {
  const control = useShareControl(THREAD_ID);
  return (
    <header>
      <h1>雑談スレ</h1>
      <PublishBadge state={control.state} />
      <PublishActions state={control.state} dispatch={control.dispatch} />
    </header>
  );
};

const revoked = async (): Promise<void> => undefined;
const stillLive = async () => ({ url: URL_ });

/** A row of the published list. */
const ListedHarness = () => {
  const { state, dispatch } = usePublishedControl({ threadID: THREAD_ID, url: URL_, onRevoked: revoked, onCheck: stillLive });
  return <PublicActions state={state} dispatch={dispatch} />;
};

const newQueryClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

const appOf = (fetch: ApiFetch, queryClient: QueryClient, control = <Harness />) => (
  <QueryClientProvider client={queryClient}>
    <ApiClientProvider client={createApiClient(fetch)}>
      <LinkNoticeProvider>{control}</LinkNoticeProvider>
    </ApiClientProvider>
  </QueryClientProvider>
);

const setup = (fetch: ApiFetch, { strict = false, queryClient = newQueryClient() }: { readonly strict?: boolean; readonly queryClient?: QueryClient } = {}) => {
  const app = appOf(fetch, queryClient);
  render(strict ? <StrictMode>{app}</StrictMode> : app);
};

const methods = (fetch: ReturnType<typeof fakeAPI>) => fetch.mock.calls.map(([, init]) => init?.method ?? 'GET');

/** What a button draws: its words and its hidden icons. An icon-only one has no words; its name is the aria-label. */
const drawn = (button: HTMLElement) => ({ text: button.textContent, icons: button.querySelectorAll('svg[aria-hidden="true"]').length });

const ICON_ONLY = { text: '', icons: 1 };

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  // jsdom has no CSS.escape; react-aria's overlays use it.
  globalThis.CSS = { escape: (value: string) => value } as typeof CSS;
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});

afterEach(() => {
  cleanup();
});

describe('ShareControl', () => {
  it('publishes a private thread, shows it as public at once and copies its URL', async () => {
    const fetch = fakeAPI({ get: () => json({ share: null }) });
    setup(fetch);

    fireEvent.click(await screen.findByRole('button', { name: '外部に公開' }));

    expect(await screen.findByText('公開中')).toBeTruthy();
    expect(screen.getByRole('button', { name: '公開URLをコピー' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '公開をやめる' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '外部に公開' })).toBeNull();
    expect(methods(fetch)).toEqual(['GET', 'POST']);
    expect(await screen.findByText('コピーしました')).toBeTruthy();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(URL_);
  });

  it('stays public when only the copy fails, says so, and 公開URLをコピー still works', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    writeText.mockRejectedValueOnce(new Error('denied'));
    setup(fakeAPI({ get: () => json({ share: null }) }));

    fireEvent.click(await screen.findByRole('button', { name: '外部に公開' }));

    expect(await screen.findByText('コピーできませんでした')).toBeTruthy();
    expect(screen.getByText('公開中')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '公開URLをコピー' }));
    expect(await screen.findByText('コピーしました')).toBeTruthy();
  });

  it('says nothing about a copy when the publish fails', async () => {
    setup(fakeAPI({ get: () => json({ share: null }), post: () => json({ error: 'INTERNAL' }, 500) }));

    fireEvent.click(await screen.findByRole('button', { name: '外部に公開' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).not.toBe(''));
    expect(screen.queryByText(/コピー(しました|できませんでした)/)).toBeNull();
    expect(writeText).not.toHaveBeenCalled();
  });

  it('draws each action as an icon alone, named by its words', async () => {
    setup(fakeAPI({ get: () => json({ share: null }) }));

    expect(drawn(await screen.findByRole('button', { name: '外部に公開' }))).toEqual(ICON_ONLY);
    fireEvent.click(screen.getByRole('button', { name: '外部に公開' }));

    expect(drawn(await screen.findByRole('button', { name: '公開URLをコピー' }))).toEqual(ICON_ONLY);
    expect(drawn(screen.getByRole('button', { name: '公開をやめる' }))).toEqual(ICON_ONLY);
  });

  it('marks a public thread with a globe beside 公開中', async () => {
    setup(fakeAPI({ get: () => json({ share: { url: URL_ } }) }));

    const badge = await screen.findByText('公開中');

    expect(badge.textContent).toBe('公開中');
    expect(badge.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
  });

  it('reads the status once under StrictMode', async () => {
    const fetch = fakeAPI({ get: () => json({ share: null }) });
    setup(fetch, { strict: true });

    await screen.findByRole('button', { name: '外部に公開' });

    expect(methods(fetch)).toEqual(['GET']);
  });

  it('copies the public URL and says so', async () => {
    setup(fakeAPI({ get: () => json({ share: { url: URL_ } }) }));

    fireEvent.click(await screen.findByRole('button', { name: '公開URLをコピー' }));

    expect(await screen.findByText('コピーしました')).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(URL_);
  });

  it('revokes the link it shows after the confirm dialog and goes back to private', async () => {
    let live: string | null = URL_;
    const revoked = vi.fn<(body: unknown) => void>();
    const fetch = fakeAPI({
      get: () => json({ share: live === null ? null : { url: live } }),
      del: (body) => {
        revoked(body);
        live = null;
        return json({ revoked: { threadID: THREAD_ID } });
      },
    });
    setup(fetch);

    fireEvent.click(await screen.findByRole('button', { name: '公開をやめる' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('この URL は二度と開けなくなります');
    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));

    expect(await screen.findByRole('button', { name: '外部に公開' })).toBeTruthy();
    expect(screen.queryByText('公開中')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(methods(fetch)).toEqual(['GET', 'DELETE', 'GET']));
    expect(revoked).toHaveBeenCalledExactlyOnceWith({ url: URL_ });
  });

  it('names the link it shows, not the newer one, and then shows the newer one (issue #87)', async () => {
    const newer = 'https://share.example/s/newer';
    let live = URL_;
    const revoked = vi.fn<(body: unknown) => void>();
    setup(
      fakeAPI({
        get: () => json({ share: { url: live } }),
        del: (body) => {
          revoked(body);
          return json({ revoked: { threadID: THREAD_ID } });
        },
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: '公開をやめる' }));
    await screen.findByRole('alertdialog');

    live = newer;
    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    fireEvent.click(await screen.findByRole('button', { name: '公開URLをコピー' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(newer));
    expect(screen.getByText('公開中')).toBeTruthy();
    expect(revoked).toHaveBeenCalledExactlyOnceWith({ url: URL_ });
  });

  it('keeps the share when the dialog is cancelled', async () => {
    const fetch = fakeAPI({ get: () => json({ share: { url: URL_ } }) });
    setup(fetch);

    fireEvent.click(await screen.findByRole('button', { name: '公開をやめる' }));
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByText('公開中')).toBeTruthy();
    expect(methods(fetch)).toEqual(['GET']);
  });

  it('says a failed publish inline and publishes on the next press', async () => {
    let fail = true;
    const fetch = fakeAPI({ get: () => json({ share: null }), post: () => (fail ? json({ error: 'STORAGE_UNAVAILABLE' }, 503) : json({ share: { url: URL_ } })) });
    setup(fetch);

    fireEvent.click(await screen.findByRole('button', { name: '外部に公開' }));
    expect((await screen.findByRole('alert')).textContent).toBe('公開できませんでした。もう一度押してください');

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: '外部に公開' }));
    expect(await screen.findByText('公開中')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the dialog open with an alert when the revoke fails', async () => {
    setup(fakeAPI({ get: () => json({ share: { url: URL_ } }), del: () => json({ error: 'STORAGE_UNAVAILABLE' }, 503) }));

    fireEvent.click(await screen.findByRole('button', { name: '公開をやめる' }));
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));

    expect((await screen.findByRole('alert')).textContent).toBe('公開をやめられませんでした。もう一度押してください');
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it.each([
    ['no share host (503)', json({ error: 'SHARE_UNAVAILABLE' }, 503)],
    ['a deleted thread (404)', json({ error: 'THREAD_NOT_FOUND' }, 404)],
  ])('renders nothing for %s', async (_name, response) => {
    const fetch = fakeAPI({ get: () => response });
    setup(fetch);

    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await act(async () => Promise.resolve());

    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryByText('公開中')).toBeNull();
  });

  it('hides on a transient status failure and reads it again when the window regains focus', async () => {
    let fail = true;
    const fetch = fakeAPI({ get: () => (fail ? json({ error: 'INTERNAL' }, 500) : json({ share: null })) });
    setup(fetch);
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    await act(async () => Promise.resolve());
    expect(screen.queryAllByRole('button')).toEqual([]);

    fail = false;
    fireEvent.focus(window);

    expect(await screen.findByRole('button', { name: '外部に公開' })).toBeTruthy();
    expect(methods(fetch)).toEqual(['GET', 'GET']);
  });

  it('does not read the status again on focus when there is no share host', async () => {
    const fetch = fakeAPI({ get: () => json({ error: 'SHARE_UNAVAILABLE' }, 503) });
    setup(fetch);
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    await act(async () => Promise.resolve());

    fireEvent.focus(window);
    await act(async () => Promise.resolve());

    expect(fetch).toHaveBeenCalledOnce();
  });

  it('hides when the share became unavailable on publish', async () => {
    setup(fakeAPI({ get: () => json({ share: null }), post: () => json({ error: 'SHARE_UNAVAILABLE' }, 503) }));

    fireEvent.click(await screen.findByRole('button', { name: '外部に公開' }));

    await waitFor(() => expect(screen.queryAllByRole('button')).toEqual([]));
  });
});

describe('ShareControl after the route loader read the status', () => {
  /** The cache as the loader leaves it, with that read already counted out of `fetch`. */
  const loaded = async (fetch: ReturnType<typeof fakeAPI>) => {
    const queryClient = newQueryClient();
    await queryClient.prefetchQuery(threadShareQueryOptions(createApiClient(fetch), THREAD_ID));
    fetch.mockClear();
    return queryClient;
  };

  const statusOf = (queryClient: QueryClient) => queryClient.getQueryData(['thread', THREAD_ID, 'share']);

  it.each([
    ['private', null, ['外部に公開']],
    ['public', { url: URL_ }, ['公開URLをコピー', '公開をやめる']],
  ])('draws the buttons of a %s thread in the server HTML, hydrates them as they are and reads the status once more', async (_name, share, names) => {
    const fetch = fakeAPI({ get: () => json({ share }) });
    const queryClient = await loaded(fetch);
    const consoleError = vi.spyOn(console, 'error');
    const container = document.createElement('div');
    document.body.appendChild(container);
    container.innerHTML = renderToString(appOf(fetch, queryClient));
    const served = [...container.querySelectorAll('button')];
    expect(served.map((button) => button.getAttribute('aria-label'))).toEqual(names);
    expect(container.textContent?.includes('公開中')).toBe(share !== null);

    render(appOf(fetch, queryClient), { container, hydrate: true });
    await act(async () => Promise.resolve());

    expect([...container.querySelectorAll('button')]).toEqual(served);
    expect(consoleError).not.toHaveBeenCalled();
    expect(methods(fetch)).toEqual(['GET']);
    consoleError.mockRestore();
  });

  it('reads the status itself when the last read failed, even with an older answer in the cache', async () => {
    let fail = false;
    const fetch = fakeAPI({ get: () => (fail ? json({ error: 'INTERNAL' }, 500) : json({ share: { url: URL_ } })) });
    const queryClient = await loaded(fetch);
    fail = true;
    await queryClient.prefetchQuery(threadShareQueryOptions(createApiClient(fetch), THREAD_ID));
    fetch.mockClear();

    expect(renderToString(appOf(fetch, queryClient))).not.toContain('公開中');
    setup(fetch, { queryClient });

    await waitFor(() => expect(methods(fetch)).toEqual(['GET']));
  });

  it('keeps what a publish and a revoke answered, so the next visit does not start from the old status', async () => {
    const fetch = fakeAPI({ get: () => json({ share: null }) });
    const queryClient = await loaded(fetch);
    setup(fetch, { queryClient });

    fireEvent.click(screen.getByRole('button', { name: '外部に公開' }));
    fireEvent.click(await screen.findByRole('button', { name: '公開をやめる' }));
    expect(statusOf(queryClient)).toEqual({ url: URL_ });
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));

    await screen.findByRole('button', { name: '外部に公開' });
    // Null once the read after the revoke has answered.
    await waitFor(() => expect(statusOf(queryClient)).toBeNull());
  });

  it('forgets the status on a revoke in the published list: the thread may be private, or have a newer link, so it is read again', async () => {
    const fetch = fakeAPI({ get: () => json({ share: { url: URL_ } }) });
    const queryClient = await loaded(fetch);
    render(appOf(fetch, queryClient, <ListedHarness />));

    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));

    await waitFor(() => expect(methods(fetch)).toEqual(['DELETE']));
    await waitFor(() => expect(statusOf(queryClient)).toBeUndefined());
  });

  /** A GET that answers when the test says so. */
  const heldAPI = () => {
    let answerNow: (response: Response) => void = () => undefined;
    const held = new Promise<Response>((resolve) => {
      answerNow = resolve;
    });
    const fetch = vi.fn<ApiFetch>(async (_input, init) => (init?.method === 'POST' ? json({ share: { url: URL_ } }) : held));
    return { fetch, answer: async (response: Response) => act(async () => answerNow(response)) };
  };

  it.each([
    ['published', null, { url: URL_ }, ['公開URLをコピー', '公開をやめる']],
    ['revoked', { url: URL_ }, null, ['外部に公開']],
  ])('corrects a cached status when the thread was %s elsewhere since, without taking the focus', async (_name, before, now, names) => {
    const queryClient = await loaded(fakeAPI({ get: () => json({ share: before }) }));
    setup(fakeAPI({ get: () => json({ share: now }) }), { queryClient });

    await waitFor(() => expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(names));

    expect(document.activeElement).toBe(document.body);
  });

  it('shows the cached status as it is, ready to press, while it is read again', async () => {
    const queryClient = await loaded(fakeAPI({ get: () => json({ share: null }) }));
    const { fetch, answer } = heldAPI();
    setup(fetch, { queryClient });
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());

    const button = screen.getByRole('button', { name: '外部に公開' });
    expect(button.getAttribute('data-pending')).toBeNull();
    expect(button.getAttribute('aria-disabled')).toBeNull();
    await answer(json({ share: null }));

    expect(screen.getByRole('button', { name: '外部に公開' })).toBe(button);
  });

  it('keeps the cached status when reading it again fails, and tries once more on focus', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const queryClient = await loaded(fakeAPI({ get: () => json({ share: { url: URL_ } }) }));
    let fail = true;
    const fetch = fakeAPI({ get: () => (fail ? json({ error: 'INTERNAL' }, 500) : json({ share: null })) });
    setup(fetch, { queryClient });
    await waitFor(() => expect(warn).toHaveBeenCalledOnce());
    expect(screen.getByText('公開中')).toBeTruthy();

    fail = false;
    fireEvent.focus(window);

    expect(await screen.findByRole('button', { name: '外部に公開' })).toBeTruthy();
    expect(methods(fetch)).toEqual(['GET', 'GET']);
    warn.mockRestore();
  });

  it('drops its own read of the status that was still out when the publish answered: that answer is older', async () => {
    const warn = vi.spyOn(console, 'warn');
    const queryClient = await loaded(fakeAPI({ get: () => json({ share: null }) }));
    const { fetch, answer } = heldAPI();
    setup(fetch, { queryClient });
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());

    fireEvent.click(screen.getByRole('button', { name: '外部に公開' }));
    await screen.findByText('公開中');
    await answer(json({ share: null }));

    expect(screen.getByText('公開中')).toBeTruthy();
    expect(statusOf(queryClient)).toEqual({ url: URL_ });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  const names = () => screen.queryAllByRole('button').map((button) => button.getAttribute('aria-label') ?? button.textContent);

  it.each<[string, (answer: (response: Response) => Promise<void>) => Promise<void>]>([
    ['answers while the dialog is open', async (answer) => answer(json({ share: null }))],
    ['is still out', async () => undefined],
  ])('reads an old link again when its dialog is cancelled and the first check %s', async (_name, meanwhile) => {
    const queryClient = await loaded(fakeAPI({ get: () => json({ share: { url: URL_ } }) }));
    const { fetch, answer } = heldAPI();
    setup(fetch, { queryClient });
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());

    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));
    await screen.findByRole('alertdialog');
    await meanwhile(answer);
    fetch.mockImplementation(async () => json({ share: null }));
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }));
    await answer(json({ share: null }));

    await waitFor(() => expect(names()).toEqual(['外部に公開']));
  });

  it('reads an old link again when its dialog is cancelled after the first check was lost', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const queryClient = await loaded(fakeAPI({ get: () => json({ share: { url: URL_ } }) }));
    let fail = true;
    const fetch = fakeAPI({ get: () => (fail ? json({ error: 'INTERNAL' }, 500) : json({ share: null })) });
    setup(fetch, { queryClient });
    await waitFor(() => expect(warn).toHaveBeenCalledOnce());

    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));
    await screen.findByRole('alertdialog');
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }));

    await waitFor(() => expect(names()).toEqual(['外部に公開']));
    warn.mockRestore();
  });

  /** Requests answered one by one: `next(method)` waits for the oldest one of that method still out. */
  const steppedAPI = () => {
    let out: readonly { readonly method: string; readonly answer: (response: Response) => void }[] = [];
    const fetch = vi.fn<ApiFetch>(
      async (_input, init) =>
        new Promise<Response>((resolve) => {
          out = [...out, { method: init?.method ?? 'GET', answer: resolve }];
        }),
    );
    const next = async (method: string, response: Response): Promise<void> => {
      await waitFor(() => expect(out.map((request) => request.method)).toContain(method));
      const request = out.find((candidate) => candidate.method === method);
      out = out.filter((candidate) => candidate !== request);
      await act(async () => request?.answer(response));
    };
    return { fetch, next, outstanding: () => out.map((request) => request.method) };
  };

  /** The reader confirms a revoke, leaves before it answers and comes back: the page shows the link again and checks it. */
  const revokeLeaveAndReturn = async (fetch: ApiFetch, queryClient: QueryClient) => {
    const first = render(appOf(fetch, queryClient));
    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));
    first.unmount();
    render(appOf(fetch, queryClient));
  };

  it('does not take the old link for the answer of a check that an earlier visit cancelled when its revoke answered', async () => {
    const queryClient = await loaded(fakeAPI({ get: () => json({ share: { url: URL_ } }) }));
    const { fetch, next, outstanding } = steppedAPI();
    await revokeLeaveAndReturn(fetch, queryClient);
    expect(names()).toEqual(['公開URLをコピー', '公開をやめる']);

    await next('DELETE', json({ revoked: { threadID: THREAD_ID } }));
    fetch.mockImplementation(async () => json({ share: null }));
    // Whatever read is still out by now left after the revoke was answered, or is dropped.
    while (outstanding().includes('GET')) await next('GET', json({ share: null }));

    await waitFor(() => expect(names()).toEqual(['外部に公開']));
    expect(statusOf(queryClient)).toBeNull();
  });

  it('does the same for the first read of the status, when the cache holds a link under a failed read', async () => {
    const queryClient = await loaded(fakeAPI({ get: () => json({ share: { url: URL_ } }) }));
    const { fetch, next, outstanding } = steppedAPI();
    const first = render(appOf(fetch, queryClient));
    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));
    first.unmount();
    while (outstanding().includes('GET')) await next('GET', json({ error: 'INTERNAL' }, 500));
    await queryClient.prefetchQuery({ ...threadShareQueryOptions(createApiClient(fakeAPI({ get: () => json({ error: 'INTERNAL' }, 500) })), THREAD_ID) });
    render(appOf(fetch, queryClient));
    expect(names()).toEqual([]);

    await next('DELETE', json({ revoked: { threadID: THREAD_ID } }));
    while (outstanding().includes('GET')) await next('GET', json({ share: null }));

    await waitFor(() => expect(names()).toEqual(['外部に公開']));
  });

  it('does not let a check that left before a lost revoke bring the ended link back', async () => {
    const queryClient = await loaded(fakeAPI({ get: () => json({ share: { url: URL_ } }) }));
    const { fetch, next, outstanding } = steppedAPI();
    setup(fetch, { queryClient });
    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));
    // The server ended the link, and the answer was lost on the way back.
    await next('DELETE', json({ error: 'STORAGE_UNAVAILABLE' }, 503));
    await screen.findByRole('alert');

    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }));
    await next('GET', json({ share: { url: URL_ } }));
    while (outstanding().includes('GET')) await next('GET', json({ share: null }));

    await waitFor(() => expect(names()).toEqual(['外部に公開']));
  });

  it.each([
    ['ended the link', null, ['外部に公開']],
    ['never got the request', { url: URL_ }, ['公開URLをコピー', '公開をやめる']],
  ])('reads a checked link again when its revoke got no answer and the dialog is cancelled: the server %s', async (_name, now, expected) => {
    let live: { readonly url: string } | null = { url: URL_ };
    const fetch = fakeAPI({
      get: () => json({ share: live }),
      del: () => {
        live = now;
        return json({ error: 'STORAGE_UNAVAILABLE' }, 503);
      },
    });
    setup(fetch);
    fireEvent.click(await screen.findByRole('button', { name: '公開をやめる' }));
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));
    await screen.findByRole('alert');

    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }));

    await waitFor(() => expect(names()).toEqual(expected));
    await waitFor(() => expect(methods(fetch)).toEqual(['GET', 'DELETE', 'GET']));
  });

  it('keeps a listed link as it is when its dialog is cancelled, and reads no status', async () => {
    const fetch = fakeAPI({ get: () => json({ share: null }) });
    render(appOf(fetch, newQueryClient(), <ListedHarness />));

    fireEvent.click(screen.getByRole('button', { name: '公開をやめる' }));
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await act(async () => Promise.resolve());
    expect(names()).toEqual(['公開URLをコピー', '公開をやめる']);
    expect(methods(fetch)).toEqual([]);
  });
});
