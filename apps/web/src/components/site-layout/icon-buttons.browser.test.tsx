import { afterEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import '../../styles.css';
import { LAST, installedPhone, leavePhone, setupThreadPage } from '../../features/thread/thread-view/controls.fixture';
import { centresOf, geometryOf, iconControls, overlapping, pastTheEdge } from './controls.fixture';
import { SCREEN_NAMES, Screen, type ScreenName } from './screens.fixture';

vi.mock('../../features/realtime-port', async (original) => ({ ...(await original<object>()), useBoardStream: () => undefined }));

// Icon buttons under a mouse, in Chromium and WebKit: the box they draw is all there is to press.
// Under a finger: icon-buttons.touch.browser.test.tsx.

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
const rectOf = (element: Element | null | undefined): DOMRect => element?.getBoundingClientRect() ?? new DOMRect();
const middleOf = (element: Element | null | undefined): number => (rectOf(element).top + rectOf(element).bottom) / 2;

afterEach(leavePhone);

const CASES = SCREEN_NAMES.flatMap((name) => [320, 375, 1280].map((width) => [name, width] as const));

describe('icon buttons under a mouse', () => {
  it.each(CASES)('on %s at %i px are a 16 px icon in a 28 px box, or 14 px in 24 px', async (name, width) => {
    const root = await show(name, width);
    const icons = iconControls(root).map(geometryOf);

    expect(icons.length).toBeGreaterThanOrEqual(1);
    expect(icons.filter(({ target, box, icon, offCentre }) => offCentre > 0.5 || !['28,28/28/16', '24,24/24/14'].includes(`${target.join(',')}/${box}/${icon}`))).toEqual([]);
    expect(overlapping(root)).toEqual([]);
    expect(pastTheEdge(root)).toEqual([]);
    expect(sideways()).toBe(0);
  });

  it('are 28 px in the thread header and 24 px in a post, and 28 px where they float, with the icon of the header', async () => {
    await installedPhone();
    await setupThreadPage();
    const icons = iconControls(document).map(geometryOf);
    const sizes = (wanted: (name: string) => boolean) => new Set(icons.filter(({ name }) => wanted(name)).map(({ target, box, icon }) => `${target.join('x')} ${box} ${icon}`));

    expect(sizes((name) => FLOATING.includes(name))).toEqual(new Set(['28x28 28 16']));
    expect(sizes((name) => name.startsWith('レス'))).toEqual(new Set(['24x24 24 14']));
    expect(sizes((name) => !name.startsWith('レス') && !FLOATING.includes(name))).toEqual(new Set(['28x28 28 16']));
    expect(overlapping(document)).toEqual([]);
    expect(sideways()).toBe(0);
  });

  it.each([320, 375, 1280])('have one centre line in a thread at %i px: the ⋯ of the heading and of every post', async (width) => {
    await installedPhone(width);
    await setupThreadPage();
    const { heading, posts } = centresOf(document);
    expect(posts).toHaveLength(LAST);
    expect(posts.filter((x) => Math.abs(x - heading) > 0.5)).toEqual([]);
    expect(pastTheEdge(document)).toEqual([]);
    expect(sideways()).toBe(0);
  });

  it('end where the page column ends: the header, the row of the published list and the search form', async () => {
    const root = await show('shared', 1280);
    const column = rectOf(root.querySelector('header')).right;
    expect(rectOf(root.querySelector('nav button')).right).toBe(column);
    expect([...root.querySelectorAll('li')].map((row) => rectOf(iconControls(row).at(-1)).right)).toEqual([column, column, column]);
  });

  it.each(['search', 'hot'] as const)('sit in the middle of the text field on %s', async (name) => {
    const root = await show(name, 1280);
    const form = root.querySelector('main form');
    expect(middleOf(form?.querySelector('button[type="submit"]'))).toBe(middleOf(form?.querySelector('input')));
  });

  it('sit on the first line of the title in the published list', async () => {
    const root = await show('shared', 1280);
    for (const row of root.querySelectorAll('li')) expect(Math.abs(middleOf(iconControls(row).at(0)) - middleOf(row.querySelector('a')))).toBeLessThanOrEqual(1);
  });

  it('keeps the board header as high as without the button of an admin, which sits on the line of the title', async () => {
    const reader = await show('board', 375);
    const height = rectOf(reader.querySelector('main header')).height;
    await cleanup();
    const root = await show('board', 375, true);
    const remove = root.querySelector('button[aria-label="Delete board"]');

    expect(rectOf(remove).width).toBe(28);
    expect(rectOf(root.querySelector('main header')).height).toBe(height);
    expect(Math.abs(middleOf(remove) - middleOf(root.querySelector('h1')))).toBeLessThanOrEqual(1);
  });
});
