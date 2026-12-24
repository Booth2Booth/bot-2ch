import type { PostNo, Trip } from '@bot-2ch/domain/model';
import type { ThreadDigest } from '@bot-2ch/domain/thread-digest';
import { afterEach, describe, expect, it } from 'vitest';
import { page as browser, userEvent } from 'vitest/browser';
import { pressBox } from '../../../components/site-layout/controls.fixture';
import { THREAD_ID } from '../../../server/domain.fixture';
import { LAST, leavePhone, openThreadPage } from '../thread-view/controls.fixture';

// The digest's controls under a finger, in Chromium and WebKit.

const DIGEST: ThreadDigest = {
  threadID: THREAD_ID,
  version: 1,
  coversTo: (LAST - 1) as PostNo,
  behind: 1,
  deletedNos: [],
  deletedOmitted: 0,
  author: { name: 'bot', trip: 'AbCdEfGhIj' as Trip },
  createdAt: Date.UTC(2026, 11, 23, 20, 30),
  body: '決まったこと >>1',
};

afterEach(leavePhone);

describe.each([320, 375])('the digest at %i px', (width) => {
  it('has a row to press of 44 px, and more to press of the link than its 24 px, and does not scroll sideways, open or folded', async () => {
    await browser.viewport(width, 667);
    await openThreadPage({ digest: DIGEST });
    const trigger = browser.getByRole('button', { name: /^要約/ });
    await expect.element(trigger).toBeVisible();
    expect(matchMedia('(pointer: coarse)').matches).toBe(true);
    expect(pressBox(trigger.element()).height).toBeGreaterThanOrEqual(44);

    trigger.element().focus({ preventScroll: true });
    await userEvent.keyboard('{Enter}');

    const link = browser.getByRole('link', { name: `>>${LAST} から読む` });
    await expect.element(link).toBeVisible();
    expect(pressBox(link.element()).height).toBeGreaterThanOrEqual(39);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  });
});
