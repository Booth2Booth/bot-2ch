import type { PostNo, Trip } from '@bot-2ch/domain/model';
import type { ThreadDigest } from '@bot-2ch/domain/thread-digest';
import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent, type Locator } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../styles.css';
import { button, installedPhone, leavePhone, openThreadPage, setupThreadPage } from '../../features/thread/thread-view/controls.fixture';
import { THREAD_ID } from '../../server/domain.fixture';
import { UIFence } from '../../ui-spec/ui-fence';
import { smallerThan, wrapped } from './controls.fixture';
import { SCREEN_NAMES, Screen, type ScreenName } from './screens.fixture';

vi.mock('../../features/realtime-port', async (original) => ({ ...(await original<object>()), useBoardStream: () => undefined }));

// Walks every phone screen, in Chromium and WebKit: no text under 12 px, and no words of a control on two lines.

const WIDTHS = [320, 390] as const;

const DIGEST: ThreadDigest = {
  threadID: THREAD_ID,
  version: 1,
  coversTo: 39 as PostNo,
  behind: 1,
  deletedNos: [],
  deletedOmitted: 0,
  author: { name: 'bot', trip: 'AbCdEfGhIj' as Trip },
  createdAt: Date.UTC(2026, 11, 23, 20, 30),
  body: '決まったこと >>1',
};

const press = async (control: Locator): Promise<void> => {
  await expect.element(control).toBeVisible();
  control.element().focus({ preventScroll: true });
  await userEvent.keyboard('{Enter}');
};

const show = async (name: ScreenName, width: number): Promise<void> => {
  await page.viewport(width, 800);
  const root = (await render(<Screen name={name} />)).getByTestId('screen');
  await expect.element(root.getByRole('main')).toBeVisible();
  await expect.poll(() => root.getByRole('main').element().childElementCount).toBeGreaterThan(0);
};

const faults = () => ({ small: smallerThan(12), wrapped: wrapped(), sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth });
const NONE = { small: [], wrapped: [], sideways: 0 };

afterEach(leavePhone);

describe.each(WIDTHS)('text on a %i px phone', (width) => {
  it('is seen by the walk when it is small', async () => {
    await page.viewport(width, 800);
    // oxlint-disable-next-line react/forbid-dom-props -- a size no style of the app has
    await render(<button style={{ fontSize: 11 }}>小さい</button>);
    expect(smallerThan(12)).toEqual(['BUTTON 小さい: 11']);
  });

  it.each(SCREEN_NAMES)('is at least 12 px on %s', async (name) => {
    await show(name, width);
    expect(faults()).toEqual(NONE);
  });

  it.each(Object.entries(UI_KIND_BY_TYPE).map(([type, { example }]) => [type, JSON.stringify(example)] as const))('is at least 12 px in a ui fence of %s', async (_type, spec) => {
    await page.viewport(width, 800);
    const { container } = await render(<UIFence spec={spec} />);
    await expect.poll(() => container.textContent).not.toBe('');
    expect(faults()).toEqual(NONE);
  });

  it('is at least 12 px in a thread, with its buttons and counter', async () => {
    await installedPhone(width);
    await setupThreadPage();
    await expect.element(page.getByText(/\/ 40$/)).toBeVisible();
    expect(faults()).toEqual(NONE);
  });

  it('leaves 公開中 inside the room kept for it, so its coming moves nothing', async () => {
    await installedPhone(width);
    await setupThreadPage();
    const badge = page.getByText('公開中', { exact: true }).element();
    await document.fonts.ready;
    expect(badge.getBoundingClientRect().width).toBeLessThanOrEqual(badge.parentElement?.getBoundingClientRect().width ?? 0);
  });

  it('is at least 12 px in the digest, folded and open', async () => {
    await installedPhone(width);
    await openThreadPage({ digest: DIGEST });
    const row = page.getByRole('button', { name: /^要約/ });
    await expect.element(row).toBeVisible();
    expect(smallerThan(12)).toEqual([]);
    await press(row);
    await expect.element(page.getByRole('link', { name: '>>40 から読む' })).toBeVisible();
    expect(smallerThan(12)).toEqual([]);
  });

  it.each(['スレを削除', '公開をやめる', '板を移動', '議題にする'])('is at least 12 px in the dialog of %s', async (name) => {
    await installedPhone(width);
    await setupThreadPage();
    await press(button('スレの操作'));
    await press(page.getByRole('menuitem', { name }));
    await expect.poll(() => document.querySelector('[role="alertdialog"], [role="dialog"]')).not.toBeNull();
    expect(faults()).toEqual(NONE);
  });

  // The periods are radios drawn as buttons, which `wrapped` does not look for.
  it('keeps each period of 議題にする on one line, inside its box', async () => {
    await installedPhone(width);
    await setupThreadPage();
    await press(button('スレの操作'));
    await press(page.getByRole('menuitem', { name: '議題にする' }));
    await expect.element(page.getByRole('radiogroup', { name: '期間' })).toBeVisible();
    const periods = [...document.querySelectorAll('[role="dialog"] input[type="radio"]')].map((input) => input.closest('label'));
    expect(periods).toHaveLength(3);
    for (const period of periods) {
      expect(period?.scrollWidth).toBeLessThanOrEqual(period?.clientWidth ?? 0);
      expect(period?.getBoundingClientRect().height).toBeLessThan(32);
    }
    const dialog = page.getByRole('dialog', { name: '議題にする' }).element();
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth);
    expect(faults()).toEqual(NONE);
  });

  it.each([
    ['the board select', 'hot', 'Board', '[role="option"]'],
    ['the menu', 'hot', 'メニュー（通知: 要確認）', '[role="menuitem"]'],
  ] as const)('is at least 12 px in %s', async (_what, screen, opener, inside) => {
    await show(screen, width);
    await press(page.getByRole('button', { name: opener }));
    await expect.poll(() => document.querySelectorAll(inside).length).toBeGreaterThan(0);
    expect(faults()).toEqual(NONE);
  });

  it('is at least 12 px in the notification panel', async () => {
    await show('attachments', width);
    await press(page.getByRole('button', { name: 'メニュー（通知: 要確認）' }));
    await press(page.getByRole('menuitem', { name: '通知: オフ（要確認）' }));
    await expect.element(page.getByRole('dialog')).toBeVisible();
    expect(faults()).toEqual(NONE);
  });
});
