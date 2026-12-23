// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THREAD_ID } from '../../../server/domain.fixture';
import { ApiClientProvider } from '../../api/api-context';
import { type ApiFetch, createApiClient } from '../../api/client';
import { LinkNoticeProvider } from '../link-notice';
import { PublishActions, PublishBadge, useShareControl } from './index';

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

const setup = (fetch: ApiFetch, { strict = false }: { readonly strict?: boolean } = {}) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const app = (
    <QueryClientProvider client={queryClient}>
      <ApiClientProvider client={createApiClient(fetch)}>
        <LinkNoticeProvider>
          <Harness />
        </LinkNoticeProvider>
      </ApiClientProvider>
    </QueryClientProvider>
  );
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
