import { afterEach, describe, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../styles.css';
import { button, installedPhone, leavePhone, setupThreadPage } from '../../features/thread/thread-view/controls.fixture';
import { coveringAnother, drawnControls, lowerThan, pressBox } from './controls.fixture';
import { SCREEN_NAMES, Screen, type ScreenName } from './screens.fixture';

vi.mock('../../features/realtime-port', async (original) => ({ ...(await original<object>()), useBoardStream: () => undefined }));

// Text controls under a finger, in Chromium and WebKit: 24 px drawn, and more to press where nothing else is.
// The icon buttons: icon-buttons.touch.browser.test.tsx.

const show = async (name: ScreenName, width: number): Promise<Element> => {
  await page.viewport(width, 800);
  const screen = await render(<Screen name={name} />);
  const root = screen.getByTestId('screen');
  await expect.element(root.getByRole('main')).toBeVisible();
  await expect.poll(() => root.getByRole('main').element().childElementCount).toBeGreaterThan(0);
  return root.element();
};

const choose = async (name: string): Promise<void> => {
  button('スレの操作').element().focus({ preventScroll: true });
  await userEvent.keyboard('{Enter}');
  const item = page.getByRole('menuitem', { name });
  await expect.element(item).toBeVisible();
  item.element().focus({ preventScroll: true });
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('alertdialog')).toBeVisible();
};

afterEach(leavePhone);

describe('text controls under a finger', () => {
  it.each(SCREEN_NAMES.flatMap((name) => [320, 375].map((width) => [name, width] as const)))('on %s at %i px are drawn 24 px high, and none is pressed over another', async (name, width) => {
    const controls = drawnControls(await show(name, width));
    expect(controls.length).toBeGreaterThan(0);
    expect(lowerThan(24, controls)).toEqual([]);
    expect(coveringAnother(controls)).toEqual([]);
  });

  it.each([
    ['home', '[role="tab"]', 44],
    ['hot', 'main nav a', 29],
    ['board', 'main nav a', 39],
  ] as const)('on %s reach over and under what is drawn (%s)', async (name, selector, least) => {
    const heights = [...(await show(name, 375)).querySelectorAll(selector)].map((element) => pressBox(element).height);
    expect(heights.length).toBeGreaterThan(1);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(least);
  });

  it.each(['search', 'hot'] as const)('on %s type at 16 px, under which iOS zooms the page', async (name) => {
    const inputs = [...(await show(name, 375)).querySelectorAll('input')];
    expect(inputs).toHaveLength(1);
    expect(inputs.map((input) => getComputedStyle(input).fontSize)).toEqual(['16px']);
  });

  it.each([
    ['over', -5],
    ['under', 28],
  ])('close a dialog by a tap just %s its button', async (_side, y) => {
    await installedPhone();
    await setupThreadPage();
    await choose('公開をやめる');
    const controls = drawnControls(page.getByRole('alertdialog').element());
    expect(coveringAnother(controls)).toEqual([]);

    await commands.tap('[role="alertdialog"] button:first-of-type', { x: 20, y });

    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  });
});
