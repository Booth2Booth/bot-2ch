import { expect } from 'vitest';
import { cdp } from 'vitest/browser';

// What the browser tests of the screens measure on their controls: touch targets and the keyboard ring.

const nextFrame = async (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });

/** Turns the pointer into a finger, or back. Only Chromium has the protocol. */
export const touch = async (enabled: boolean): Promise<void> => {
  await cdp().send('Emulation.setTouchEmulationEnabled', { enabled });
  await expect.poll(() => matchMedia('(pointer: coarse)').matches).toBe(enabled);
};

const nameOf = (element: Element): string => `${element.tagName} ${element.getAttribute('aria-label') ?? element.textContent}`;

export const lowerThan = (min: number, elements: readonly Element[]): readonly (readonly [string, number])[] =>
  elements.map((element) => [nameOf(element), element.getBoundingClientRect().height] as const).filter(([, height]) => height < min);

/** How many of the two kinds of ring the element shows with the focus on it; undefined when it takes no focus. */
const ringCount = async (element: HTMLElement): Promise<number | undefined> => {
  element.focus();
  // react-aria marks data-focus-visible in a render after the focus event.
  await nextFrame();
  if (document.activeElement !== element) return undefined;
  // A box that clips (a tab list) takes the preset's inset outline in place of the ants.
  const [own, ants] = [getComputedStyle(element), getComputedStyle(element, '::after')];
  return [ants.content !== 'none' && ants.animationName === 'marchingAnts', own.outlineStyle !== 'none'].filter(Boolean).length;
};

type Rings = { readonly checked: number; readonly wrong: readonly string[] };

/** Focuses each element and names those that do not show exactly one ring. Tab once before: the ring is for the keyboard only. */
export const ringsOf = async (elements: readonly HTMLElement[]): Promise<Rings> => {
  let rings: Rings = { checked: 0, wrong: [] };
  for (const element of elements) {
    const count = await ringCount(element);
    if (count === undefined) continue;
    rings = { checked: rings.checked + 1, wrong: count === 1 ? rings.wrong : [...rings.wrong, `${nameOf(element)}: ${count} rings`] };
  }
  return rings;
};
