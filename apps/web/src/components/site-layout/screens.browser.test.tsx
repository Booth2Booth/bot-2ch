import { afterEach, describe, expect, it, vi } from 'vitest';
import { cdp, page, server, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../styles.css';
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

const nextFrame = async (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });

const touch = async (enabled: boolean): Promise<void> => {
  await cdp().send('Emulation.setTouchEmulationEnabled', { enabled });
  await expect.poll(() => matchMedia('(pointer: coarse)').matches).toBe(enabled);
};

afterEach(async () => {
  await page.viewport(1280, 800);
});

// Only Chromium has the protocol that turns the pointer into a finger.
describe.runIf(server.browser === 'chromium')('under a finger on a 375 px phone', () => {
  afterEach(async () => touch(false));

  it.each(SCREEN_NAMES)('%s has no control lower than 44 px, and does not scroll sideways', async (name) => {
    await page.viewport(375, 800);
    await touch(true);
    const root = await show(name);

    const low = drawn(root)
      .map((element) => [`${element.tagName} ${element.getAttribute('aria-label') ?? element.textContent}`, element.getBoundingClientRect().height] as const)
      .filter(([, height]) => height < 44);

    expect(low).toEqual([]);
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
  });

  it.each([
    ['the notification notes', 'attachments', '通知: オフ（要確認）', '[role="dialog"] button'],
    ['the board options', 'hot', 'Board', '[role="option"]'],
  ] as const)('%s open with targets of at least 44 px', async (_what, screen, opener, targets) => {
    await page.viewport(375, 800);
    await touch(true);
    await show(screen);
    await page.getByRole('button', { name: opener }).click();

    await expect.poll(() => document.querySelectorAll(targets).length).toBeGreaterThan(0);
    const heights = [...document.querySelectorAll(targets)].map((element) => element.getBoundingClientRect().height);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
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
  it('keeps the rows of a list as dense as 32 px', async () => {
    const root = await show('board');
    const row = root.querySelector('ol > li');
    expect(row?.getBoundingClientRect().height).toBeLessThanOrEqual(34);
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
    const seen: string[] = [];
    const checked: Element[] = [];
    for (const element of drawn(root).filter((one) => one.tagName !== 'INPUT')) {
      element.focus();
      // react-aria marks data-focus-visible in a render after the focus event.
      await nextFrame();
      if (document.activeElement !== element) continue;
      checked.push(element);
      // A box that clips (a tab list) takes the preset's inset outline in place of the ants.
      const [own, ants] = [getComputedStyle(element), getComputedStyle(element, '::after')];
      const rings = [ants.content !== 'none' && ants.animationName === 'marchingAnts', own.outlineStyle !== 'none'];
      if (rings.filter(Boolean).length !== 1) seen.push(`${element.getAttribute('aria-label') ?? element.textContent}: ants ${rings[0]}, outline ${rings[1]}`);
    }
    expect(checked.length).toBeGreaterThan(0);
    expect(seen).toEqual([]);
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
});
