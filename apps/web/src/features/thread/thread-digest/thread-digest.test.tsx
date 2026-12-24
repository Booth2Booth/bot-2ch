// @vitest-environment jsdom
import type { PostNo, Trip } from '@bot-2ch/domain/model';
import type { ThreadDigest as DigestText, DigestStatus } from '@bot-2ch/domain/thread-digest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THREAD_ID } from '../../../server/domain.fixture';
import { ApiClientProvider } from '../../api/api-context';
import { type ApiFetch, createApiClient } from '../../api/client';
import { threadDigestQueryOptions } from '../../api/thread-digest';
import { TestRouter } from '../router.fixture';
import { ThreadProvider } from '../thread-context';
import { ThreadDigest } from './index';
import { WAIT_MS } from './opening';

const STATUS: DigestStatus = {
  threadID: THREAD_ID,
  version: 3,
  coversTo: 120 as PostNo,
  behind: 14,
  deletedNos: [],
  deletedOmitted: 0,
  author: { name: 'bot', trip: 'AbCdEfGhIj' as Trip },
  createdAt: Date.UTC(2026, 11, 23, 20, 30),
};
const READ_AT = Date.UTC(2026, 11, 24);
const TEXT: DigestText = { ...STATUS, body: 'decided **A** >>12' };

const json = (body: unknown, status = 200, headers: Readonly<Record<string, string>> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const urlText = (input: RequestInfo | URL | undefined): string => (input instanceof Request ? input.url : String(input));

type Options = { readonly digest?: DigestStatus | null; readonly end?: number; readonly answer?: () => Promise<Response> };

const setup = ({ digest, end = 134, answer = async () => json({ digest: TEXT }) }: Options) => {
  const fetch = vi.fn<ApiFetch>(answer);
  const client = createApiClient(fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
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
  /** What the route loader does on a later visit to the same page. */
  const readStatus = async (latest: DigestStatus | null) =>
    act(async () => {
      queryClient.setQueryData(threadDigestQueryOptions(client, THREAD_ID).queryKey, latest);
      // The query tells its observers in a later task.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  return { element: at(end), at, readStatus, urls: () => fetch.mock.calls.map(([input]) => urlText(input)), jumpToPost, onGrow };
};

const trigger = () => within(screen.getByRole('region', { name: '要約' })).getByRole('button', { name: /^要約/ });
const isExpanded = () => trigger().getAttribute('aria-expanded') === 'true';
const press = async () => act(async () => fireEvent.click(trigger()));
const open = async () => {
  await press();
  await waitFor(() => expect(isExpanded()).toBe(true));
};

const panelText = (): string => document.querySelector('[role="group"]')?.textContent ?? '';
const busyText = (): string => screen.getByRole('status').textContent;
const READING = '要約を読み込んでいます…';

/** Runs the faked timers on, and what waits for them. */
const pass = async (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

/** A read that is tried again until it gives up: the first try and three more. */
const DOWN = Array.from({ length: 4 }, () => json({ error: 'STORAGE_UNAVAILABLE' }, 503));

const inTurn = (...answers: readonly Response[]) => {
  let left = answers;
  return async (): Promise<Response> => {
    const [next = json({}, 500)] = left;
    left = left.slice(1);
    return next;
  };
};

const heldAnswer = () => {
  let answer: (response: Response) => void = () => undefined;
  const text = new Promise<Response>((resolve) => {
    answer = resolve;
  });
  return { answer, held: async () => text };
};

/** jsdom has no movementX; a page scrolled under a still mouse sends the event without movement. */
const movePointer = async (pointerType: string, movementX: number) =>
  act(async () => {
    const event = createEvent.pointerMove(trigger());
    Object.defineProperties(event, { pointerType: { value: pointerType }, movementX: { value: movementX }, movementY: { value: 0 } });
    fireEvent(trigger(), event);
  });

let top = 0;

beforeEach(() => {
  top = 0;
  globalThis.CSS = { escape: (value: string) => value } as typeof CSS;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top }) as DOMRect);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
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
    await press();
    expect(screen.queryByText('A')).toBeNull();
  });

  it('names the posts deleted since', async () => {
    const { element } = setup({ digest: STATUS, answer: async () => json({ digest: { ...TEXT, deletedNos: [7, 9] } }) });
    render(element);

    await open();

    expect((await screen.findByText(/要約の後に消えたレス/)).textContent).toBe('要約の後に消えたレス: >>7 >>9');
  });

  it('counts the deleted posts it does not name', async () => {
    const { element } = setup({ digest: STATUS, answer: async () => json({ digest: { ...TEXT, deletedNos: [7, 9], deletedOmitted: 3 } }) });
    render(element);

    await open();

    expect((await screen.findByText(/要約の後に消えたレス/)).textContent).toBe('要約の後に消えたレス: >>7 >>9 ほか 3 件');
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

  it.each([
    ['failed', DOWN.map(() => json({ error: 'STORAGE_UNAVAILABLE' }, 503)), null],
    ['refused (too many reads)', [json({ error: 'RATE_LIMITED' }, 429, { 'retry-after': '60' })], '読み込みが多すぎます。1 分ほど待ってから、もう一度読み込んでください。'],
  ])('says a %s read in the panel, not a removal, and reads again only on a press', async (_name, failures, wait) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { element, urls } = setup({ digest: STATUS, answer: inTurn(...failures, json({ digest: TEXT })) });
    render(element);
    await open();

    expect(await screen.findByText('要約を読み込めませんでした。')).toBeTruthy();
    expect(screen.getByRole('alert').querySelectorAll('p')[1]?.textContent ?? null).toBe(wait);
    expect(urls()).toHaveLength(failures.length);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'もう一度読む' })));

    expect(await screen.findByText('A')).toBeTruthy();
  });

  it('says that a removed digest is gone, without a retry, and does not ask for it again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { element, urls } = setup({ digest: STATUS, answer: async () => json({ error: 'THREAD_DIGEST_NOT_FOUND' }, 404) });
    render(element);

    await open();
    expect(screen.getByRole('alert').textContent).toBe('この要約は削除されました。');
    expect(screen.queryByRole('button', { name: 'もう一度読む' })).toBeNull();

    await press();
    await press();
    expect(isExpanded()).toBe(true);
    expect(panelText()).toContain('この要約は削除されました。');
    expect(urls()).toHaveLength(1);
  });

  it.each([
    ['none is left', null],
    ['an older one is current', { ...STATUS, version: 2 }],
  ])('keeps the text while it is open, and never shows it again, once the page knows it was removed (%s)', async (_name, latest) => {
    const { element, urls, readStatus } = setup({ digest: STATUS });
    render(element);
    await open();
    expect(panelText()).toContain('decided A');

    await readStatus(latest);
    expect(panelText()).toContain('decided A');

    await press();
    await press();
    expect(isExpanded()).toBe(true);
    expect(panelText()).toContain('この要約は削除されました。');
    expect(panelText()).not.toContain('decided A');
    expect(urls()).toHaveLength(1);
  });
});

describe('one movement', () => {
  beforeEach(() => void vi.useFakeTimers());

  /** Every text the panel was drawn with, in order: each one is a movement of the posts. */
  const watchPanel = () => {
    let drawn: readonly string[] = [];
    const observer = new MutationObserver(() => {
      if (panelText() !== '' && drawn.at(-1) !== panelText()) drawn = [...drawn, panelText()];
    });
    observer.observe(trigger().ownerDocument.body, { childList: true, subtree: true, characterData: true });
    return () => drawn;
  };

  it('waits shut, and says so on the row, for a text that comes in time, then opens with it in one step', async () => {
    const { answer, held } = heldAnswer();
    const { element, urls } = setup({ digest: STATUS, answer: held });
    render(element);
    const drawn = watchPanel();
    expect(busyText()).toBe('');

    await press();
    await pass(WAIT_MS - 1);
    expect([isExpanded(), panelText(), busyText()]).toEqual([false, '', READING]);

    answer(json({ digest: TEXT }));
    await pass(0);
    expect([isExpanded(), busyText()]).toEqual([true, '']);
    expect(drawn()).toEqual([expect.stringContaining('decided A')]);

    await pass(WAIT_MS);
    expect(isExpanded()).toBe(true);
    expect(urls()).toHaveLength(1);
  });

  it('opens on the reserved space when the text takes longer, then draws it', async () => {
    const { answer, held } = heldAnswer();
    const { element } = setup({ digest: STATUS, answer: held });
    render(element);

    await press();
    await pass(WAIT_MS);
    expect([isExpanded(), busyText()]).toEqual([true, '']);
    expect(panelText()).toContain(READING);

    answer(json({ digest: TEXT }));
    await pass(0);
    expect(panelText()).toContain('decided A');
  });

  it('is called off by a second press: neither the text nor the time opens it, and the next press waits anew', async () => {
    const { answer, held } = heldAnswer();
    const { element, urls } = setup({ digest: STATUS, answer: held });
    render(element);

    await press();
    await pass(WAIT_MS - 100);
    await press();
    expect([isExpanded(), busyText()]).toEqual([false, '']);

    await press();
    await pass(WAIT_MS - 1);
    expect(isExpanded()).toBe(false);
    await press();
    await pass(WAIT_MS);
    answer(json({ digest: TEXT }));
    await pass(0);
    expect(isExpanded()).toBe(false);

    await press();
    expect(panelText()).toContain('decided A');
    expect(urls()).toHaveLength(1);
  });

  it('opens with the message when the read fails in time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { element, urls } = setup({ digest: STATUS, answer: inTurn(...DOWN) });
    render(element);
    const drawn = watchPanel();

    await press();
    await pass(WAIT_MS / 2);

    expect(isExpanded()).toBe(true);
    expect(screen.getByRole('alert').textContent).toContain('要約を読み込めませんでした。');
    expect(drawn()).toEqual([expect.stringContaining('要約を読み込めませんでした。')]);
    expect(urls()).toHaveLength(DOWN.length);
  });

  it('stops waiting when the row goes away', async () => {
    const { answer, held } = heldAnswer();
    const { element, onGrow } = setup({ digest: STATUS, answer: held });
    const { unmount } = render(element);
    await press();
    onGrow.mockClear();

    unmount();
    answer(json({ digest: TEXT }));
    await pass(WAIT_MS);

    expect(onGrow).not.toHaveBeenCalled();
  });
});

describe('reading ahead of the press', () => {
  beforeEach(() => void vi.useFakeTimers());

  it.each([
    ['the mouse moves onto the row', async () => movePointer('mouse', 3)],
    ['the keyboard reaches the row', async () => act(async () => trigger().focus())],
    ['a finger goes down on the row', async () => act(async () => fireEvent.pointerDown(trigger(), { button: 0, pointerType: 'touch' }))],
  ])('starts when %s, so that the press opens at once, with one request', async (_name, intend) => {
    const { element, urls } = setup({ digest: STATUS });
    render(element);

    await intend();
    await intend();
    await pass(0);
    expect(urls()).toEqual([`/api/threads/${THREAD_ID}/digest/3`]);
    expect(isExpanded()).toBe(false);

    await pass(60_000);
    await press();
    expect(panelText()).toContain('decided A');
    await press();
    await press();
    await pass(0);
    expect(urls()).toHaveLength(1);
  });

  it('shares the read on its way with the press', async () => {
    const { answer, held } = heldAnswer();
    const { element, urls } = setup({ digest: STATUS, answer: held });
    render(element);

    await movePointer('mouse', 3);
    await press();
    answer(json({ digest: TEXT }));
    await pass(0);

    expect(panelText()).toContain('decided A');
    expect(urls()).toHaveLength(1);
  });

  it.each([
    ['the page scrolls under a still mouse', 'mouse', 0],
    ['a finger drags the page', 'touch', 3],
  ])('does not start when %s', async (_name, pointerType, movementX) => {
    const { element, urls } = setup({ digest: STATUS });
    render(element);

    await movePointer(pointerType, movementX);
    await pass(0);

    expect(urls()).toEqual([]);
  });

  it('reads a failed text again at the press, not at every move of the mouse', async () => {
    const { element, urls } = setup({ digest: STATUS, answer: inTurn(...DOWN, json({ digest: TEXT })) });
    render(element);

    await movePointer('mouse', 3);
    await pass(100);
    await movePointer('mouse', 3);
    await pass(100);
    expect(urls()).toHaveLength(DOWN.length);

    await press();
    await pass(0);
    expect(panelText()).toContain('decided A');
    expect(urls()).toHaveLength(DOWN.length + 1);
  });
});

describe('the place of the reader', () => {
  it('is taken anew once the row opened with its text and once it closed: the growth is the reader’s own', async () => {
    const { element, onGrow } = setup({ digest: STATUS });
    render(element);
    expect(onGrow).not.toHaveBeenCalled();
    let grown: readonly string[] = [];
    onGrow.mockImplementation(() => {
      grown = [...grown, panelText()];
    });

    await open();
    expect(grown.at(-1)).toContain('decided A');

    await press();
    expect(grown.at(-1)).toBe('');
  });

  it('is taken anew when the text comes into a panel already open', async () => {
    vi.useFakeTimers();
    const { answer, held } = heldAnswer();
    const { element, onGrow } = setup({ digest: STATUS, answer: held });
    render(element);
    await press();
    await pass(WAIT_MS);
    let grown: readonly string[] = [];
    onGrow.mockImplementation(() => {
      grown = [...grown, panelText()];
    });

    answer(json({ digest: TEXT }));
    await pass(0);

    expect(grown.at(-1)).toContain('decided A');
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
