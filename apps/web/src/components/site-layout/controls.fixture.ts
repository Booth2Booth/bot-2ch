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

const CONTROLS = 'a, button, input, summary, [role="tab"], [role="radio"]';

/** Every control drawn in the page, once each. */
export const drawnControls = (root: Document | Element): readonly HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(CONTROLS)].filter((element) => element.checkVisibility({ visibilityProperty: true }));

/** Those that show only an icon: the svg is their own child, and any words beside it are for screen readers. A select's arrow is not one. */
export const iconControls = (root: Document | Element): readonly HTMLElement[] =>
  drawnControls(root).filter((element) => element.querySelector(':scope > svg') !== null && element.getAttribute('aria-haspopup') !== 'listbox');

type IconGeometry = {
  readonly name: string;
  /** What a press reaches. */
  readonly target: readonly [number, number];
  /** What the fill paints. */
  readonly box: number;
  readonly icon: number;
  /** How far the icon's centre is from the target's, in px. */
  readonly offCentre: number;
};

const round = (px: number): number => Math.round(px * 100) / 100;

export const geometryOf = (element: Element): IconGeometry => {
  const [rect, style, icon] = [element.getBoundingClientRect(), getComputedStyle(element), element.querySelector('svg')?.getBoundingClientRect() ?? new DOMRect()];
  const padding = style.backgroundClip === 'content-box' ? Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight) : 0;
  return {
    name: element.getAttribute('aria-label') ?? element.textContent,
    target: [round(rect.width), round(rect.height)],
    box: round(rect.width - padding),
    icon: round(icon.width),
    offCentre: round(Math.max(Math.abs(rect.left + rect.right - icon.left - icon.right), Math.abs(rect.top + rect.bottom - icon.top - icon.bottom)) / 2),
  };
};

const isFloating = (element: Element): boolean => element.closest('div') !== null && getComputedStyle(element.closest('div') ?? element).position === 'fixed';

const meet = (a: DOMRect, b: DOMRect): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.1;

/** The box a finger presses: what is drawn, and the preset's touchReach over and under it. */
export const pressBox = (element: Element): DOMRect => {
  const [box, reach] = [element.getBoundingClientRect(), getComputedStyle(element, '::before')];
  if (reach.content === 'none' || reach.position !== 'absolute') return box;
  const [over, under] = [reach.top, reach.bottom].map((inset) => Math.max(0, -Number.parseFloat(inset)));
  return new DOMRect(box.left, box.top - (over ?? 0), box.width, box.height + (over ?? 0) + (under ?? 0));
};

/** The controls whose press box covers a part of what another one draws. The floating ones lie over the page. */
export const coveringAnother = (controls: readonly Element[]): readonly string[] =>
  controls.flatMap((one) =>
    controls
      .filter((other) => other !== one && !other.contains(one) && !one.contains(other) && isFloating(one) === isFloating(other) && meet(pressBox(one), other.getBoundingClientRect()))
      .map((other) => `${nameOf(one)} × ${nameOf(other)}`),
  );

/** The icon controls whose target runs into another control's. The floating ones lie over the page, so only each other count. */
export const overlapping = (root: Document | Element): readonly string[] => {
  const all = drawnControls(root);
  return iconControls(root).flatMap((one) =>
    all
      .filter((other) => other !== one && !other.contains(one) && !one.contains(other) && isFloating(one) === isFloating(other) && meet(one.getBoundingClientRect(), other.getBoundingClientRect()))
      .map((other) => `${nameOf(one)} × ${nameOf(other)}`),
  );
};

/** The icon controls whose target is partly outside the page's width. */
export const pastTheEdge = (root: Document | Element): readonly string[] =>
  iconControls(root)
    .filter((element) => {
      const { left, right } = element.getBoundingClientRect();
      return left < 0 || right > document.documentElement.clientWidth;
    })
    .map(nameOf);

const centreOf = (element: Element | null): number => {
  const { left, right } = element?.getBoundingClientRect() ?? new DOMRect(Number.NaN);
  return (left + right) / 2;
};

/** Where the ⋯ of the thread's heading and those of its posts are, across the page. */
export const centresOf = (root: Document | Element) => ({
  heading: centreOf(root.querySelector('button[aria-label="スレの操作"]')),
  posts: [...root.querySelectorAll('button[aria-label^="レス "]')].map(centreOf),
});

/** What the reader sees of its text, in px; none for words that are only read out, which are clipped to a pixel. */
const isSeen = (element: Element): boolean => {
  const { width, height } = element.getBoundingClientRect();
  return width > 1 && height > 1 && element.checkVisibility({ visibilityProperty: true });
};

const hasText = (element: Element): boolean => [...element.childNodes].some((node) => node instanceof Text && node.data.trim() !== '');

/** Every text of the page under `min` px, and that of an empty field. Charts scale their own text with the plot: see packages/ui. */
export const smallerThan = (min: number, root: Document | Element = document): readonly string[] =>
  [...root.querySelectorAll('body *, :scope *')]
    .filter((element) => element.closest('svg, head, script, style') === null && (hasText(element) || element.matches('input, textarea')) && isSeen(element))
    .map((element) => [element, Number.parseFloat(getComputedStyle(element).fontSize)] as const)
    .filter(([, px]) => px < min)
    .map(([element, px]) => `${nameOf(element).slice(0, 40)}: ${px}`);

const linesOf = (element: Element): number => {
  const tops = [...element.childNodes].flatMap((node) => {
    if (!(node instanceof Text)) return [];
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].filter(({ width }) => width > 0).map(({ top }) => top);
  });
  return tops.filter((top, index) => tops.slice(0, index).every((other) => Math.abs(other - top) > 4)).length;
};

/** The buttons, tabs, options, menu items and links of a switch whose words take more than one line. */
export const wrapped = (root: Document | Element = document): readonly string[] =>
  [...root.querySelectorAll('button, [role="tab"], [role="option"], [role="menuitem"], nav a')].filter((element) => isSeen(element) && linesOf(element) > 1).map(nameOf);
