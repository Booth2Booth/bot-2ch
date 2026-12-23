// @vitest-environment jsdom
import type { PostNo, Trip } from '@bot-2ch/domain/model';
import type { DigestStatus } from '@bot-2ch/domain/thread-digest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryHistory, createRouter } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ApiFetch, createApiClient } from '../../features/api/client';
import { routeTree } from '../../routeTree.gen';
import { SLUG, THREAD_ID, thread, visiblePost } from '../../server/domain.fixture';

// The digest's row on the real route tree: a thread that is cached is drawn at once while its loader reads again.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const urlText = (input: RequestInfo | URL): string => (input instanceof Request ? input.url : String(input));

const DIGEST = `/api/threads/${THREAD_ID}/digest`;
const statusOf = (version: number): DigestStatus => ({
  threadID: THREAD_ID,
  version,
  coversTo: version as PostNo,
  behind: 3 - version,
  deletedNos: [],
  deletedOmitted: 0,
  author: { name: 'bot', trip: 'AbCdEfGhIj' as Trip },
  createdAt: 1,
});
const page = { thread: { ...thread, postCount: 3 }, posts: [1, 2, 3].map((no) => ({ ...visiblePost, no: no as PostNo })), nextAfterNo: null, nextBeforeNo: null };

type Server = { digest: DigestStatus | null; held: Promise<void> };

const answer = (url: string, server: Server): Response => {
  if (url === DIGEST) return json({ digest: server.digest });
  if (url.startsWith(`${DIGEST}/`)) {
    const version = Number(url.slice(DIGEST.length + 1));
    return version === server.digest?.version ? json({ digest: { ...server.digest, body: `text of ${version} >>1` } }) : json({ error: 'THREAD_DIGEST_NOT_FOUND' }, 404);
  }
  if (url.startsWith(`/api/threads/${THREAD_ID}/posts`)) return json(page);
  if (url === '/api/viewer') return json({ admin: false });
  return json({ error: 'NOT_FOUND' }, 404);
};

class SilentSocket {
  addEventListener(): void {}
  removeEventListener(): void {}
  close(): void {}
}

const params = { board: SLUG, threadId: THREAD_ID };

const openThread = async (digest: DigestStatus | null) => {
  const server: Server = { digest, held: Promise.resolve() };
  const fetch = vi.fn<ApiFetch>(async (input) => {
    if (urlText(input) === DIGEST) await server.held;
    return answer(urlText(input), server);
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  const router = createRouter({ routeTree, context: { queryClient, api: createApiClient(fetch) }, history: createMemoryHistory({ initialEntries: [`/${SLUG}/${THREAD_ID}`] }) });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: thread.title });
  const reads = () => fetch.mock.calls.filter(([input]) => urlText(input) === DIGEST).length;
  /** Goes there, and lets the loader's new read of the digest answer only once the page is up. */
  const visit = async (go: () => Promise<void>) => {
    const before = reads();
    let answerDigest: () => void = () => undefined;
    server.held = new Promise((resolve) => {
      answerDigest = resolve;
    });
    await act(async () => void go());
    await screen.findByRole('heading', { level: 1, name: thread.title });
    expect(reads()).toBe(before + 1);
    answerDigest();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
  };
  const comeBack = async () => {
    await act(async () => router.navigate({ to: '/search' }));
    await screen.findByRole('heading', { name: 'Search' });
    await visit(async () => router.navigate({ to: '/$board/$threadId', params }));
  };
  const followLink = async () => router.navigate({ to: '/$board/$threadId', params, hash: 'res-2' });
  /** The loader runs again only for the address the page is already at. */
  const followLinkTwice = async () => {
    await act(followLink);
    await visit(followLink);
  };
  return { server, comeBack, followLinkTwice };
};

const row = () => screen.queryByRole('button', { name: /^要約/ });
const panelText = (): string => document.querySelector('[role="group"]')?.textContent ?? '';
const press = async () => act(async () => void fireEvent.click(row() ?? document.body));
const open = async () => {
  await press();
  await waitFor(() => expect(row()?.getAttribute('aria-expanded')).toBe('true'));
};

beforeEach(() => {
  vi.stubGlobal('WebSocket', SilentSocket);
  vi.stubGlobal('ResizeObserver', undefined);
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
  Element.prototype.scrollIntoView = () => undefined;
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  // The root route draws <html> itself, which testing-library puts in a <div>.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the digest on a revisit', () => {
  it('does not come in above the posts being read: the visit after shows it', async () => {
    const { server, comeBack } = await openThread(null);
    server.digest = statusOf(1);

    await comeBack();
    expect(row()).toBeNull();

    await comeBack();
    expect(row()?.textContent).toContain('>>1');
  });

  it('keeps the version the visit began with when a newer one is written', async () => {
    const { server, comeBack } = await openThread(statusOf(1));
    server.digest = statusOf(2);

    await comeBack();
    expect(row()?.textContent).toContain('>>1その後');

    await comeBack();
    expect(row()?.textContent).toContain('>>1–2');
  });
});

describe('the digest while the same #res-N link is followed twice', () => {
  it('stays open on its text when a newer one is written', async () => {
    const { server, followLinkTwice } = await openThread(statusOf(1));
    await open();
    await waitFor(() => expect(panelText()).toContain('text of 1'));
    server.digest = statusOf(2);

    await followLinkTwice();

    expect(row()?.getAttribute('aria-expanded')).toBe('true');
    expect(panelText()).toContain('text of 1');
    expect(row()?.textContent).toContain('>>1その後');
  });

  it('stays open when it is removed, and says so instead of the old text once it is opened again', async () => {
    const { server, followLinkTwice } = await openThread(statusOf(2));
    await open();
    await waitFor(() => expect(panelText()).toContain('text of 2'));
    server.digest = statusOf(1);

    await followLinkTwice();
    expect(panelText()).toContain('text of 2');

    await press();
    await open();
    expect(panelText()).toContain('この要約は削除されました。');
    expect(panelText()).not.toContain('text of 2');
    expect(screen.queryByRole('button', { name: 'もう一度読む' })).toBeNull();
  });
});
