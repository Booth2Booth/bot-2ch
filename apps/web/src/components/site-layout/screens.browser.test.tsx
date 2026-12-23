import { afterEach, describe, expect, it, vi } from 'vitest';
import { cdp, page, server } from 'vitest/browser';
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
});

describe('under a mouse', () => {
  it('keeps the rows of a list as dense as 32 px', async () => {
    const root = await show('board');
    const row = root.querySelector('ol > li');
    expect(row?.getBoundingClientRect().height).toBeLessThanOrEqual(34);
  });
});

describe('keyboard focus', () => {
  it.each(SCREEN_NAMES)('on %s shows the marching ants and no second, solid outline', async (name) => {
    const root = await show(name);
    const seen: string[] = [];
    for (const element of drawn(root).filter((one) => one.tagName !== 'INPUT')) {
      element.focus();
      if (document.activeElement !== element) continue;
      const [own, ring] = [getComputedStyle(element), getComputedStyle(element, '::after')];
      if (own.outlineStyle !== 'none' || ring.animationName !== 'marchingAnts')
        seen.push(`${element.textContent ?? ''}${element.getAttribute('aria-label') ?? ''}: ${own.outlineStyle} ${ring.animationName}`);
    }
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
