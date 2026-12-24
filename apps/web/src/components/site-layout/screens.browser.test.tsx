import { afterEach, describe, expect, it, vi } from 'vitest';
import { page, server, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../styles.css';
import { lowerThan, ringsOf, touch } from './controls.fixture';
import { SCREEN_NAMES, Screen, type ScreenName } from './screens.fixture';

vi.mock('../../features/realtime-port', () => ({ useBoardStream: () => undefined }));

const CONTROLS = 'a, button, input, summary, [role="tab"]';

const show = async (name: ScreenName): Promise<HTMLElement> => {
  const screen = await render(<Screen name={name} />);
  const root = screen.getByTestId('screen');
  await expect.element(root.getByRole('main')).toBeVisible();
  await expect.poll(() => root.getByRole('main').element().childElementCount).toBeGreaterThan(0);
  return root.element() as HTMLElement;
};

const drawn = (root: HTMLElement): readonly HTMLElement[] => [...root.querySelectorAll<HTMLElement>(CONTROLS)].filter((element) => element.checkVisibility());

afterEach(async () => {
  await page.viewport(1280, 800);
});

// Only Chromium has the protocol that turns the pointer into a finger.
describe.runIf(server.browser === 'chromium')('under a finger on a 375 px phone', () => {
  afterEach(async () => touch(false));

  it.each(SCREEN_NAMES)('%s has no control drawn lower than 24 px, and does not scroll sideways', async (name) => {
    await page.viewport(375, 800);
    await touch(true);
    const root = await show(name);

    expect(lowerThan(24, drawn(root))).toEqual([]);
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
  });

  it('the notification notes open with buttons of at least 24 px', async () => {
    await page.viewport(375, 800);
    await touch(true);
    await show('attachments');
    await page.getByRole('button', { name: 'メニュー（通知: 要確認）' }).click();
    await page.getByRole('menuitem', { name: '通知: オフ（要確認）' }).click();

    await expect.element(page.getByRole('dialog')).toBeVisible();
    const notes = [...page.getByRole('dialog').element().querySelectorAll('button')];
    expect(notes).toHaveLength(3);
    expect(lowerThan(24, notes)).toEqual([]);
  });

  it.each([
    ['the menu', 'attachments', 'メニュー（通知: 要確認）', '[role="menuitem"]', 36],
    ['the board options', 'hot', 'Board', '[role="option"]', 24],
  ] as const)('%s open with targets of the right height', async (_what, screen, opener, targets, least) => {
    await page.viewport(375, 800);
    await touch(true);
    await show(screen);
    await page.getByRole('button', { name: opener }).click();

    await expect.poll(() => document.querySelectorAll(targets).length).toBeGreaterThan(0);
    const heights = [...document.querySelectorAll(targets)].map((element) => element.getBoundingClientRect().height);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(least);
  });
});

describe.runIf(server.browser === 'chromium')('the sort switch under a finger', () => {
  afterEach(async () => touch(false));

  it('has two targets of at least 44 x 44 px', async () => {
    await touch(true);
    const root = await show('hot');
    const boxes = [...root.querySelectorAll('[role="radio"]')].map((element) => element.getBoundingClientRect());
    expect(boxes).toHaveLength(2);
    expect(Math.min(...boxes.flatMap(({ width, height }) => [width, height]))).toBeGreaterThanOrEqual(44);
  });
});

describe('under a mouse', () => {
  it('keeps the rows of a list as dense as 30 px', async () => {
    const root = await show('board');
    const row = root.querySelector('ol > li');
    expect(row?.getBoundingClientRect().height).toBeLessThanOrEqual(32);
  });

  it('keeps the summaries and disclosure headings inside a post at 24 px', async () => {
    const root = await show('post');
    const heights = [...root.querySelectorAll('summary, button[aria-expanded][slot="trigger"]')].map((element) => element.getBoundingClientRect().height);
    expect(heights.length).toBeGreaterThan(3);
    expect(Math.max(...heights)).toBeLessThan(25);
  });
});

describe('keyboard focus', () => {
  it.each(SCREEN_NAMES)('on %s shows exactly one ring on every control', async (name) => {
    const root = await show(name);
    // The ring is for the keyboard only: an earlier test's click must not count as the input in use.
    await userEvent.tab();
    const { checked, wrong } = await ringsOf(drawn(root).filter((one) => one.tagName !== 'INPUT'));
    expect(checked).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });
});

describe('the search forms', () => {
  it.each([
    ['search', 'Search'],
    ['hot', 'Filter'],
  ] as const)('on %s submit with an icon named %s', async (name, label) => {
    const root = await show(name);
    const button = root.querySelector('main button[type="submit"]');
    expect(button?.getAttribute('aria-label')).toBe(label);
    expect(button?.textContent).toBe('');
    expect(button?.querySelector('svg')).not.toBeNull();
  });

  // WebKit's text input is wide by itself: unless it may shrink, it pushes the button off a phone (issue #104).
  it.each([
    ['search', 375],
    ['search', 320],
    ['hot', 375],
    ['hot', 320],
  ] as const)('on %s fit a %i px phone with the button beside the input', async (name, width) => {
    await page.viewport(width, 800);
    const root = await show(name);
    await document.fonts.ready;
    const form = root.querySelector<HTMLFormElement>('main form');
    const [area, input, button] = [form, form?.querySelector('input'), form?.querySelector('button[type="submit"]')].map((element) => element?.getBoundingClientRect());

    expect({
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      buttonPastForm: (button?.right ?? Number.NaN) - (area?.right ?? Number.NaN),
      buttonWidth: button?.width,
      gap: (button?.left ?? Number.NaN) - (input?.right ?? Number.NaN),
    }).toEqual({ sideways: 0, buttonPastForm: 0, buttonWidth: 28, gap: 7.5 });
  });
});
