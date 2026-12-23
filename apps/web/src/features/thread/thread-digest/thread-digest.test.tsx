// @vitest-environment jsdom
import type { PostNo, Trip } from '@bot-2ch/domain/model';
import type { ThreadDigest as DigestText, DigestStatus } from '@bot-2ch/domain/thread-digest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THREAD_ID } from '../../../server/domain.fixture';
import { ApiClientProvider } from '../../api/api-context';
import { type ApiFetch, createApiClient } from '../../api/client';
import { threadDigestQueryOptions } from '../../api/thread-digest';
import { TestRouter } from '../router.fixture';
import { ThreadProvider } from '../thread-context';
import { ThreadDigest } from './index';

const STATUS: DigestStatus = {
  threadID: THREAD_ID,
  version: 3,
  coversTo: 120 as PostNo,
  behind: 14,
  deletedNos: [],
  author: { name: 'bot', trip: 'AbCdEfGhIj' as Trip },
  createdAt: Date.UTC(2026, 11, 23, 20, 30),
};
const READ_AT = Date.UTC(2026, 11, 24);
const TEXT: DigestText = { ...STATUS, body: 'decided **A** >>12' };

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const urlText = (input: RequestInfo | URL | undefined): string => (input instanceof Request ? input.url : String(input));

type Options = { readonly digest?: DigestStatus | null; readonly end?: number; readonly answer?: () => Promise<Response> };

const setup = ({ digest, end = 134, answer = async () => json({ digest: TEXT }) }: Options) => {
  const fetch = vi.fn<ApiFetch>(answer);
  const client = createApiClient(fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (digest !== undefined) queryClient.setQueryData(threadDigestQueryOptions(client, THREAD_ID).queryKey, digest, { updatedAt: READ_AT });
  const jumpToPost = vi.fn<(no: number) => void>();
  const onGrow = vi.fn<() => void>();
  const at = (last: number) => (
    <TestRouter>
      <QueryClientProvider client={queryClient}>
        <ApiClientProvider client={client}>
          <ThreadProvider threadID={THREAD_ID} jumpToPost={jumpToPost}>
            <ThreadDigest threadID={THREAD_ID} end={last} onGrow={onGrow} />
          </ThreadProvider>
        </ApiClientProvider>
      </QueryClientProvider>
    </TestRouter>
  );
  return { element: at(end), at, urls: () => fetch.mock.calls.map(([input]) => urlText(input)), jumpToPost, onGrow };
};

const trigger = () => within(screen.getByRole('region', { name: '要約' })).getByRole('button', { name: /^要約/ });
const open = async () => act(async () => fireEvent.click(trigger()));

let top = 0;

beforeEach(() => {
  top = 0;
  globalThis.CSS = { escape: (value: string) => value } as typeof CSS;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top }) as DOMRect);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('ThreadDigest, folded', () => {
  it('says what it covers, how many posts came after, who wrote it and when, without reading the text', () => {
    const { element, urls } = setup({ digest: STATUS });
    render(element);

    expect(trigger().textContent).toBe('要約 >>1–120その後 +14 件bot◆AbCdEfGhIj・12/24 05:30');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('heading', { level: 2 }).contains(trigger())).toBe(true);
    expect(urls()).toEqual([]);
  });

  it('is in the server HTML', () => {
    const { element } = setup({ digest: STATUS });

    expect(renderToString(element).replaceAll('<!-- -->', '')).toContain('要約 &gt;&gt;1–120');
  });

  it('counts the posts that arrive while the page is open', () => {
    const { element, at } = setup({ digest: STATUS });
    const { rerender } = render(element);

    rerender(at(135));

    expect(trigger().textContent).toContain('+15 件');
  });

  it.each([
    ['the thread has no digest', null],
    ['the digest could not be read', undefined],
  ])('draws and reads nothing when %s', async (_name, digest) => {
    const { element, urls } = setup({ digest });
    render(element);
    await act(async () => undefined);

    expect(screen.queryByRole('region', { name: '要約' })).toBeNull();
    expect(urls()).toEqual([]);
  });
});

describe('ThreadDigest, opened', () => {
  it('reads the version the row tells about and draws it as Markdown, with its sources as anchors', async () => {
    const { element, urls } = setup({ digest: STATUS });
    render(element);

    await open();

    expect(urls()).toEqual([`/api/threads/${THREAD_ID}/digest/3`]);
    expect((await screen.findByText('A')).tagName).toBe('STRONG');
    expect(screen.getByRole('button', { name: '>>12' })).toBeTruthy();
    expect(screen.queryByText(/要約の後に消えたレス/)).toBeNull();
    await open();
    expect(screen.queryByText('A')).toBeNull();
  });

  it('names the posts deleted since', async () => {
    const { element } = setup({ digest: STATUS, answer: async () => json({ digest: { ...TEXT, deletedNos: [7, 9] } }) });
    render(element);

    await open();

    expect((await screen.findByText(/要約の後に消えたレス/)).textContent).toBe('要約の後に消えたレス: >>7 >>9');
  });

  it('goes on to the first post after the digest', async () => {
    const { element, jumpToPost } = setup({ digest: STATUS });
    render(element);
    await open();

    const link = screen.getByRole('link', { name: '>>121 から読む' });
    expect(link.getAttribute('href')).toBe('#res-121');
    fireEvent.click(link);

    expect(jumpToPost).toHaveBeenCalledExactlyOnceWith(121);
  });

  it('says so when no post came after it, until one does', async () => {
    const { element, at } = setup({ digest: { ...STATUS, behind: 0 }, end: 120 });
    const { rerender } = render(element);
    await open();

    expect(screen.getByText('この後のレスはまだありません')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();

    rerender(at(121));
    expect(screen.getByRole('link', { name: '>>121 から読む' })).toBeTruthy();
  });

  it('says a failed read in the panel and reads again on a press', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const answers = [json({ error: 'THREAD_DIGEST_NOT_FOUND' }, 404), json({ digest: TEXT })];
    let left = answers;
    const answer = async (): Promise<Response> => {
      const [next = json({}, 500)] = left;
      left = left.slice(1);
      return next;
    };
    const { element } = setup({ digest: STATUS, answer });
    render(element);
    await open();

    expect(await screen.findByText('要約を読み込めませんでした。')).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'もう一度読む' })));

    expect(await screen.findByText('A')).toBeTruthy();
  });
});

describe('the place of the reader', () => {
  it('is taken anew after the row opened, after its text came and after it closed: the growth is the reader’s own', async () => {
    let answer: (response: Response) => void = () => undefined;
    const { element, onGrow } = setup({
      digest: STATUS,
      answer: async () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    let shown: readonly string[] = [];
    onGrow.mockImplementation(() => {
      shown = [...shown, document.querySelector('[role="group"]')?.textContent ?? ''];
    });
    render(element);
    expect(onGrow).not.toHaveBeenCalled();

    await open();
    expect(shown).toEqual([expect.stringContaining('要約を読み込んでいます…')]);

    await act(async () => answer(json({ digest: TEXT })));
    await screen.findByText('A');
    expect(shown.at(-1)).toContain('decided A');

    onGrow.mockClear();
    await open();
    expect(onGrow).toHaveBeenCalledOnce();
    expect(shown.at(-1)).toBe('');
  });

  it('is left alone while the row is above the viewport: the posts being read must not move', async () => {
    const { element, onGrow } = setup({ digest: STATUS });
    render(element);
    top = -1;

    await open();
    await screen.findByText('A');

    expect(onGrow).not.toHaveBeenCalled();
  });
});
