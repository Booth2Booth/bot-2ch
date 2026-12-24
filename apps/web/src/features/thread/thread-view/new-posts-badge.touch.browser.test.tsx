import type { PostNo } from '@bot-2ch/domain/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page as browser } from 'vitest/browser';
import { FakeSocket } from '../../../realtime/fake-socket.fixture';
import { THREAD_ID, thread, visiblePost } from '../../../server/domain.fixture';
import { type ThreadPostsData, appendPosts, threadPostsKey } from '../cache';
import { LAST, button, installedPhone, leavePhone, openThreadPage } from './controls.fixture';

// The new-posts badge under a finger, in Chromium and WebKit.

const NEXT = LAST + 1;
const arrived = { thread: { ...thread, postCount: NEXT }, posts: [{ ...visiblePost, no: NEXT as PostNo }], nextAfterNo: null, nextBeforeNo: null };

/** What is drawn of a control: its box without the invisible part of the target. */
const frameOf = (element: Element): { readonly top: number; readonly bottom: number } => {
  const { top, bottom } = element.getBoundingClientRect();
  const inset = Number.parseFloat(getComputedStyle(element, '::before').top);
  return { top: top + inset, bottom: bottom - inset };
};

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

afterEach(async () => {
  vi.unstubAllGlobals();
  await leavePhone();
});

describe('the new-posts badge under a finger', () => {
  it('is drawn 36 px high, level with 先頭へ, in a 44 px target', async () => {
    await installedPhone();
    const { queryClient } = await openThreadPage({ isLive: true });
    await expect.element(button('最新へ')).toBeVisible();
    window.scrollTo({ top: 400, behavior: 'instant' });
    await expect.element(button('先頭へ')).toBeVisible();

    queryClient.setQueryData<ThreadPostsData>(threadPostsKey(THREAD_ID), (data) => (data === undefined ? data : appendPosts(data, arrived)));

    const badge = browser.getByRole('button', { name: /1 new post/ });
    await expect.element(badge).toBeVisible();
    expect(matchMedia('(pointer: coarse)').matches).toBe(true);
    const frame = frameOf(badge.element());
    expect(badge.element().getBoundingClientRect().height).toBe(44);
    expect(frame.bottom - frame.top).toBe(36);
    expect(frame).toEqual(frameOf(button('先頭へ').element()));
  });
});
