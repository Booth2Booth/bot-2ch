import type { PostNo, Trip } from '@bot-2ch/domain/model';
import type { ThreadDigest } from '@bot-2ch/domain/thread-digest';
import type { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page as browser, userEvent } from 'vitest/browser';
import { ringsOf } from '../../../components/site-layout/controls.fixture';
import { THREAD_ID, visiblePost } from '../../../server/domain.fixture';
import { type ThreadPostsData, appendPosts, threadPostsKey } from '../cache';
import { LAST, type ThreadPageOptions, leavePhone, openThreadPage } from '../thread-view/controls.fixture';
import { WAIT_MS } from './opening';

// The digest's row in the thread page (Panda stylesheet, Chromium and WebKit): its lines, the height it reserves, and
// where the page stands when it opens. The view holds the posts through a change above them, which must not hide the row.

const paragraphs = (count: number): string => Array.from({ length: count }, (_, i) => `決まったこと ${i} >>1`).join('\n\n');

const DIGEST: ThreadDigest = {
  threadID: THREAD_ID,
  version: 3,
  coversTo: (LAST - 9) as PostNo,
  behind: 9,
  deletedNos: [7 as PostNo],
  deletedOmitted: 0,
  author: { name: 'bot', trip: 'AbCdEfGhIj' as Trip },
  createdAt: Date.UTC(2026, 11, 23, 20, 30),
  body: paragraphs(30),
};
const LONG_NAME = 'とても長い名前のボット'.repeat(8);

const trigger = () => browser.getByRole('button', { name: /^要約/ });
const rectOf = (element: Element): DOMRect => element.getBoundingClientRect();
const triggerRect = (): DOMRect => rectOf(trigger().element());
const firstPost = (): DOMRect => rectOf(document.getElementById('res-1') ?? document.body);
const textBox = (): DOMRect => rectOf(document.querySelector('[role="group"] > div > div') ?? document.body);
const spanOf = (text: string): Element => {
  const found = [...trigger().element().querySelectorAll('span, time')].find((one) => one.childElementCount === 0 && one.textContent.includes(text));
  if (found === undefined) throw new Error(`${text} is not in the row`);
  return found;
};

/** An empty inline-block sits on the baseline of the text before it. */
const baselineOf = (element: Element): number => {
  const mark = document.createElement('span');
  mark.style.display = 'inline-block';
  element.appendChild(mark);
  const { bottom } = rectOf(mark);
  mark.remove();
  return bottom;
};

const twoFrames = async (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });

/** Focus + Enter: WebKit under Playwright sometimes drops a pointer click on the test frame. */
const press = async (): Promise<void> => {
  trigger().element().focus({ preventScroll: true });
  await userEvent.keyboard('{Enter}');
  await twoFrames();
};

const panelText = (): string => document.querySelector('[role="group"]')?.textContent ?? '';

/** The wait is over and the panel stands on its reserved space; the row's own announcement says the same words earlier. */
const openedOnSkeleton = async (): Promise<void> => {
  await expect.poll(panelText).toContain('要約を読み込んでいます…');
  await twoFrames();
};

const arrive = (queryClient: QueryClient, no: number): void => {
  queryClient.setQueryData<ThreadPostsData>(threadPostsKey(THREAD_ID), (data) => {
    const thread = data?.pages[0]?.thread;
    if (data === undefined || thread === undefined) return data;
    return appendPosts(data, { thread: { ...thread, postCount: no }, posts: [{ ...visiblePost, no: no as PostNo }], nextAfterNo: null, nextBeforeNo: null });
  });
};

const refusal = (status: number): Response => Response.json({ error: status === 404 ? 'THREAD_DIGEST_NOT_FOUND' : 'STORAGE_UNAVAILABLE' }, { status });

const show = async (digest: ThreadDigest, width = 1280, digestHeld?: Promise<void>, digestAnswer?: ThreadPageOptions['digestAnswer']) => {
  await browser.viewport(width, 667);
  const page = await openThreadPage({ digest, digestHeld, digestAnswer });
  await expect.element(trigger()).toBeVisible();
  await expect.element(browser.getByRole('button', { name: 'スレの操作', exact: true })).toBeVisible();
  await twoFrames();
  return page;
};

beforeEach(() => window.scrollTo({ top: 0, behavior: 'instant' }));
afterEach(async () => {
  vi.useRealTimers();
  await leavePhone();
});

describe('the folded row', () => {
  it('is one line on a PC and two on a phone, under the title and above the posts', async () => {
    await show(DIGEST);
    expect(Math.abs(rectOf(spanOf('要約')).top - rectOf(spanOf('◆')).top)).toBeLessThan(8);
    expect(triggerRect().top).toBeGreaterThanOrEqual(rectOf(document.querySelector('h1') ?? document.body).bottom);
    expect(triggerRect().bottom).toBeLessThanOrEqual(firstPost().top);

    await browser.viewport(375, 667);
    await expect.poll(() => rectOf(spanOf('◆')).top - rectOf(spanOf('要約')).bottom).toBeGreaterThanOrEqual(-1);
  });

  it.each([1280, 375])('sets the count on the baseline of its line (at %i px)', async (width) => {
    await show(DIGEST, width);
    const baselines = [spanOf('要約'), spanOf('+')].map(baselineOf);
    expect(Math.abs((baselines[0] ?? 0) - (baselines[1] ?? 99))).toBeLessThanOrEqual(0.5);
  });

  it.each([320, 375])('cuts a long name at %i px: the trip and the time stay whole, nothing scrolls sideways', async (width) => {
    await show({ ...DIGEST, coversTo: 999 as PostNo, behind: 1, author: { ...DIGEST.author, name: LONG_NAME }, createdAt: Date.UTC(2025, 11, 23, 20, 30) }, width);

    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    for (const text of ['◆AbCdEfGhIj', '2025/12/24 05:30']) {
      const part = spanOf(text);
      expect(part.scrollWidth).toBeLessThanOrEqual(Math.ceil(rectOf(part).width));
      expect(rectOf(part).right).toBeLessThanOrEqual(triggerRect().right);
    }
    expect(rectOf(spanOf(LONG_NAME)).width).toBeGreaterThan(8);
  });

  it.each([1280, 375])('changes only the number when posts arrive (at %i px)', async (width) => {
    const { queryClient } = await show(DIGEST, width);
    const boxes = () => [triggerRect(), rectOf(spanOf('+')), rectOf(spanOf('◆')), firstPost()].map(({ x, y, width: w, height }) => [x, y, w, height]);
    const before = boxes();

    arrive(queryClient, LAST + 1);
    await expect.poll(() => trigger().element().textContent).toContain('+10 件');
    expect(boxes()).toEqual(before);

    arrive(queryClient, 1000);
    await expect.poll(() => trigger().element().textContent).toContain(`+${1000 - DIGEST.coversTo} 件`);
    expect(boxes()).toEqual(before);
  });

  it('shows one ring under the keyboard', async () => {
    await show(DIGEST);
    await userEvent.tab();
    expect(await ringsOf([trigger().element() as HTMLElement])).toEqual({ checked: 1, wrong: [] });
  });
});

describe('opening the row', () => {
  it.each([1280, 375])('leaves it where it was pressed, before and after the text comes, and on closing (at %i px)', async (width) => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await show(DIGEST, width, held);
    const { top } = triggerRect();

    await press();
    await openedOnSkeleton();
    expect([triggerRect().top, window.scrollY]).toEqual([top, 0]);
    expect(textBox().height).toBeGreaterThanOrEqual(180);

    answer();
    await expect.element(browser.getByText('決まったこと 0')).toBeVisible();
    await twoFrames();
    expect([triggerRect().top, window.scrollY]).toEqual([top, 0]);

    await press();
    expect([triggerRect().top, window.scrollY]).toEqual([top, 0]);
  });

  it('keeps the reserved height for a short text', async () => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await show({ ...DIGEST, deletedNos: [], body: '決まったこと 0 >>1' }, 375, held);
    await press();
    await openedOnSkeleton();
    const before = firstPost().top;

    answer();
    await expect.element(browser.getByText('決まったこと 0')).toBeVisible();
    await twoFrames();

    expect(firstPost().top).toBe(before);
  });

  it('holds the posts when the text comes after the reader scrolled past the row', async () => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await show(DIGEST, 1280, held);
    await press();
    await openedOnSkeleton();
    window.scrollTo({ top: 1200, behavior: 'instant' });
    await twoFrames();
    const reading = [...document.querySelectorAll('article[id^="res-"]')].find((one) => rectOf(one).top >= 0);
    const before = rectOf(reading ?? document.body).top;

    answer();
    await expect.poll(() => document.querySelector('[role="group"]')?.textContent).toContain('決まったこと 0');
    await twoFrames();

    expect(Math.abs(rectOf(reading ?? document.body).top - before)).toBeLessThanOrEqual(1);
  });

  it.each([1280, 375])('waits on the row without moving anything, then moves the posts once (at %i px)', async (width) => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await show(DIGEST, width, held);
    // Only the timers the wait and the query use; the frames below stay real.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const row = triggerRect();
    const folded = firstPost().top;

    await press();
    await vi.advanceTimersByTimeAsync(WAIT_MS - 1);
    await twoFrames();
    expect(document.querySelector('section[aria-label="要約"] output')?.textContent).toBe('要約を読み込んでいます…');
    expect([triggerRect(), firstPost().top, trigger().element().ariaExpanded]).toEqual([row, folded, 'false']);

    answer();
    await expect.poll(() => trigger().element().ariaExpanded).toBe('true');
    const opened = firstPost().top;
    expect(document.querySelector('[role="group"]')?.textContent).toContain('決まったこと 0');
    await vi.advanceTimersByTimeAsync(WAIT_MS);
    await twoFrames();
    expect([firstPost().top, triggerRect().top, window.scrollY]).toEqual([opened, row.top, 0]);
  });

  it.each([
    ['is gone', 404, 'この要約は削除されました。'],
    ['cannot be read', 503, '要約を読み込めませんでした。'],
  ])('opens no taller than its message when the text %s', async (_name, status, message) => {
    await show(DIGEST, 375, undefined, async () => refusal(status));
    await press();
    await expect.element(browser.getByText(message)).toBeVisible();

    const said = document.querySelector('[role="group"] [role="alert"]') ?? document.body;
    expect(textBox().height - rectOf(said).height).toBeLessThanOrEqual(24);
  });

  it.each([404, 503])('keeps the reserved height when the text turns out not to come after the panel opened (%i)', async (status) => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await show(DIGEST, 375, undefined, async () => {
      await held;
      return refusal(status);
    });
    await press();
    await openedOnSkeleton();
    const before = firstPost().top;

    answer();
    await expect.element(browser.getByRole('alert')).toBeVisible();
    await twoFrames();

    expect(firstPost().top).toBe(before);
  });

  it('reserves the height for a text read again, and leaves the row where it is', async () => {
    const short = { ...DIGEST, deletedNos: [], body: '決まったこと 0 >>1' };
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    let read = async (): Promise<Response> => refusal(503);
    await show(short, 375, undefined, async () => read());
    const { top } = triggerRect();
    await press();
    const retry = browser.getByRole('button', { name: 'もう一度読む' });
    await expect.element(retry).toBeVisible();

    read = async () => {
      await held;
      return Response.json({ digest: short });
    };
    retry.element().focus({ preventScroll: true });
    await userEvent.keyboard('{Enter}');
    await openedOnSkeleton();
    expect(textBox().height).toBeGreaterThanOrEqual(180);
    expect([triggerRect().top, window.scrollY]).toEqual([top, 0]);
    const reserved = firstPost().top;

    answer();
    await expect.element(browser.getByText('決まったこと 0')).toBeVisible();
    await twoFrames();
    expect([firstPost().top, triggerRect().top, window.scrollY]).toEqual([reserved, top, 0]);
  });

  it('goes on to the first post after the digest', async () => {
    await show(DIGEST);
    await press();
    const link = browser.getByRole('link', { name: `>>${DIGEST.coversTo + 1} から読む` });
    await expect.element(link).toBeVisible();

    link.element().focus({ preventScroll: true });
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => document.activeElement?.id).toBe(`res-${DIGEST.coversTo + 1}`);
  });
});
