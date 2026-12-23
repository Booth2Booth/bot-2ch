import { afterEach, describe, expect, it, vi } from 'vitest';
import { commands, page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import '../../styles.css';
import { button, installedPhone, leavePhone, setupThreadPage } from '../../features/thread/thread-view/controls.fixture';
import { geometryOf, iconControls, overlapping, pastTheEdge } from './controls.fixture';
import { SCREEN_NAMES, Screen, type ScreenName } from './screens.fixture';

vi.mock('../../features/realtime-port', async (original) => ({ ...(await original<object>()), useBoardStream: () => undefined }));

declare module 'vitest/browser' {
  interface BrowserCommands {
    tap: (selector: string, position: { readonly x: number; readonly y: number }) => Promise<void>;
  }
}

// Icon buttons under a finger, in Chromium and WebKit: the icon and its box stay small, the target is 44 px.

const FLOATING = ['先頭へ', '最新へ', '戻る'];

const show = async (name: ScreenName, width: number, isAdmin = false): Promise<HTMLElement> => {
  await page.viewport(width, 800);
  const screen = await render(<Screen name={name} isAdmin={isAdmin} />);
  const root = screen.getByTestId('screen');
  await expect.element(root.getByRole('main')).toBeVisible();
  await expect.poll(() => root.getByRole('main').element().childElementCount).toBeGreaterThan(0);
  await expect.element(root.getByRole('button', { name: 'メニュー（通知: 要確認）' })).toBeVisible();
  return root.element() as HTMLElement;
};

const sideways = (): number => document.documentElement.scrollWidth - document.documentElement.clientWidth;

const rectOf = (element: Element | null): DOMRect => element?.getBoundingClientRect() ?? new DOMRect();
const middleOf = (element: Element | null): number => (rectOf(element).top + rectOf(element).bottom) / 2;

afterEach(leavePhone);

const CASES = SCREEN_NAMES.flatMap((name) => [320, 375].map((width) => [name, width] as const));

describe('icon buttons under a finger', () => {
  it('are measured with a finger for a pointer', () => {
    expect(matchMedia('(pointer: coarse)').matches).toBe(true);
  });

  it.each(CASES)('on %s at %i px draw a 12 to 14 px icon in a 24 to 28 px box, inside a 44 px target of their own', async (name, width) => {
    const root = await show(name, width);
    const icons = iconControls(root).map(geometryOf);

    expect(icons.length).toBeGreaterThanOrEqual(1);
    expect(icons.filter(({ target, offCentre }) => target[0] !== 44 || target[1] !== 44 || offCentre > 0.5)).toEqual([]);
    expect(icons.filter(({ box, icon }) => `${box}/${icon}` !== '28/14' && `${box}/${icon}` !== '24/12')).toEqual([]);
    expect(overlapping(root)).toEqual([]);
    expect(pastTheEdge(root)).toEqual([]);
    expect(sideways()).toBe(0);
  });

  it.each([320, 375])('do so on the thread page of an admin at %i px, where the floating ones keep their 44 px frame around a 16 px icon', async (width) => {
    await installedPhone(width);
    await setupThreadPage();
    const icons = iconControls(document).map(geometryOf);
    const floating = icons.filter(({ name }) => FLOATING.includes(name));
    const rest = icons.filter(({ name }) => !FLOATING.includes(name));

    expect(floating.map(({ box, icon, target }) => [target, box, icon])).toEqual(FLOATING.map(() => [[44, 44], 44, 16]));
    expect(rest.filter(({ target }) => target[0] !== 44 || target[1] !== 44)).toEqual([]);
    expect(rest.filter(({ name }) => !name.startsWith('レス')).map(({ name, box, icon }) => [name, box, icon])).toEqual([
      ['共有', 28, 14],
      ['スレの操作', 28, 14],
    ]);
    expect(new Set(rest.filter(({ name }) => name.startsWith('レス')).map(({ box, icon }) => `${box}/${icon}`))).toEqual(new Set(['24/12']));
    expect(overlapping(document)).toEqual([]);
    expect(pastTheEdge(document)).toEqual([]);
    expect(sideways()).toBe(0);
  });

  // The drawn box starts 8 px in: 3 px from the edge there is nothing to see.
  it.each([
    ['the top left', { x: 3, y: 3 }],
    ['the bottom right', { x: 41, y: 41 }],
  ])('take a tap at %s corner of the target', async (_corner, position) => {
    await installedPhone();
    await setupThreadPage();
    window.scrollTo({ top: 0, behavior: 'instant' });

    await commands.tap('button[aria-label="スレの操作"]', position);

    await expect.element(page.getByRole('menuitem', { name: 'スレを削除' })).toBeVisible();
  });

  it('open the menu with rows of 44 px, and a tap on one copies inside the press', async () => {
    const written = vi.fn<(isActive: boolean) => void>();
    const writeText = async (): Promise<void> => written(navigator.userActivation.isActive);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      await installedPhone();
      await setupThreadPage();
      window.scrollTo({ top: 0, behavior: 'instant' });
      await commands.tap('button[aria-label="スレの操作"]', { x: 22, y: 22 });
      await expect
        .poll(() =>
          page
            .getByRole('menuitem')
            .elements()
            .map((row) => row.getBoundingClientRect().height),
        )
        .toEqual([44, 44, 44]);

      await commands.tap('[role="menuitem"]:first-child', { x: 60, y: 22 });

      await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
      await expect.element(page.getByText('コピーしました')).toBeVisible();
      expect(written).toHaveBeenCalledExactlyOnceWith(true);
      await expect.element(button('スレの操作')).toHaveFocus();
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('gives a point between two boxes to the button whose half it is in', async () => {
    await installedPhone();
    await setupThreadPage();
    window.scrollTo({ top: 0, behavior: 'instant' });
    const { right, top } = button('共有').element().getBoundingClientRect();
    const nameAt = (x: number) =>
      document
        .elementFromPoint(x, top + 22)
        ?.closest('button')
        ?.getAttribute('aria-label');

    expect([nameAt(right - 1), nameAt(right + 1)]).toEqual(['共有', 'スレの操作']);
  });

  it('keeps the board header as high as without the button of an admin, which sits on the line of the title', async () => {
    const reader = await show('board', 375);
    const height = rectOf(reader.querySelector('main header')).height;
    await cleanup();
    const root = await show('board', 375, true);
    const remove = root.querySelector('button[aria-label="Delete board"]');

    expect(rectOf(remove).width).toBe(44);
    expect(rectOf(root.querySelector('main header')).height).toBe(height);
    expect(Math.abs(middleOf(remove) - middleOf(root.querySelector('h1')))).toBeLessThanOrEqual(1);
  });
});
