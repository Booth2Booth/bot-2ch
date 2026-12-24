import { afterEach, describe, expect, it, vi } from 'vitest';
import { page, server, userEvent } from 'vitest/browser';
import { cleanup } from 'vitest-browser-react';
import { touch } from '../../../components/site-layout/controls.fixture';
import { type ThreadPageOptions, button, leavePhone, openThreadPage } from '../thread-view/controls.fixture';

// The thread's header with its ⋯ menu, in Chromium and WebKit: nothing in it moves when the browser reads
// again what the route loader had read, whoever reads and however the title wraps.

const TITLES = { short: '雑談スレ', long: '長いスレタイ'.repeat(6) } as const;
const WIDTHS = [320, 375, 480, 767, 768, 1280] as const;
const CASES = WIDTHS.flatMap((width) =>
  (['short', 'long'] as const).flatMap((title) => [true, false].flatMap((isPublished) => [true, false].map((isAdmin) => ({ width, title, isPublished, isAdmin })))),
);

const boxOf = (element: Element | null | undefined): readonly number[] => {
  const { left, top, width, height } = element?.getBoundingClientRect() ?? new DOMRect();
  return [left, top, width, height];
};

const places = () => ({
  title: boxOf(page.getByRole('heading', { level: 1 }).element()),
  share: boxOf(button('共有').element()),
  posts: boxOf(document.querySelector('ol')).slice(0, 3),
});

const settle = async (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

const names = () =>
  page
    .getByRole('menuitem')
    .elements()
    .map((one) => one.textContent);

const press = async (control: ReturnType<typeof button>): Promise<void> => {
  await expect.element(control).toBeVisible();
  control.element().focus({ preventScroll: true });
  await userEvent.keyboard('{Enter}');
};

/** Where things are at the first paint, and once the browser's own reads of the share status and the viewer are answered. */
const watched = async ({ title, ...options }: Omit<ThreadPageOptions, 'title' | 'held'> & { readonly title: keyof typeof TITLES }) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  const { queryClient } = await openThreadPage({ ...options, title: TITLES[title], held });
  await expect.element(button('共有')).toBeVisible();
  await document.fonts.ready;
  await settle();
  const before = places();

  release();

  await expect.poll(() => queryClient.isFetching()).toBe(0);
  await settle();
  return { before, after: places(), sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth };
};

/** The title, 公開中 and the buttons. */
const headerRow = (): Element => {
  const row = page.getByRole('heading', { level: 1 }).element().parentElement?.parentElement;
  if (row === null || row === undefined) throw new Error('no header row');
  return row;
};

afterEach(leavePhone);

describe('the thread header after the first paint, which has what the route loader read', () => {
  it.each(CASES)('stays still under a mouse at $width px: $title title, published $isPublished, admin $isAdmin', async ({ width, ...one }) => {
    await page.viewport(width, 700);
    const { before, after, sideways } = await watched(one);
    expect(after).toEqual(before);
    expect(sideways).toBeLessThanOrEqual(0);
  });

  it.each(WIDTHS)('stays still at %i px when the loader could not read the status, and the thread turns out to be public', async (width) => {
    await page.viewport(width, 700);
    const { before, after } = await watched({ title: 'short', isLoaded: false });
    await expect.element(page.getByText('公開中')).toBeVisible();
    expect(after).toEqual(before);
  });

  it('has nothing beside 共有 for a reader without a share host', async () => {
    await watched({ title: 'short', isAdmin: false, hasShareHost: false });
    const row = button('共有').element().parentElement;
    expect([row?.children.length, headerRow().firstElementChild?.children.length]).toEqual([1, 1]);
  });
});

describe.runIf(server.browser === 'chromium')('the same under a finger', () => {
  afterEach(async () => touch(false));

  it.each(CASES)('stays still at $width px: $title title, published $isPublished, admin $isAdmin', async ({ width, ...one }) => {
    await touch(true);
    await page.viewport(width, 700);
    const { before, after, sideways } = await watched(one);
    expect(after).toEqual(before);
    expect(sideways).toBeLessThanOrEqual(0);
  });

  it.each([
    [375, true],
    [375, false],
    [390, true],
    [390, false],
  ])('is one row of 44 px at %i px for a private thread with a short title (share host: %s)', async (width, hasShareHost) => {
    await touch(true);
    await page.viewport(width, 700);
    await watched({ title: 'short', isPublished: false, isAdmin: false, hasShareHost });
    expect(headerRow().getBoundingClientRect().height).toBe(44);
  });
});

describe('the place of 公開中', () => {
  it('is as wide as the chip itself', async () => {
    await openThreadPage();
    await expect.element(page.getByText('公開中')).toBeVisible();
    await document.fonts.ready;
    const chip = page.getByText('公開中').element();
    const place = chip.parentElement?.getBoundingClientRect().width ?? 0;
    expect(place - chip.getBoundingClientRect().width).toBeGreaterThanOrEqual(0);
    expect(place - chip.getBoundingClientRect().width).toBeLessThanOrEqual(4);
  });
});

describe('the thread menu', () => {
  it.each([
    ['a reader of a private thread', false, false, ['外部に公開'], 0],
    ['a reader of a public thread', true, false, ['公開URLをコピー', '公開をやめる'], 0],
    ['an admin of a private thread', false, true, ['外部に公開', '議題にする', '板を移動', 'スレを削除'], 1],
    ['an admin of a public thread', true, true, ['公開URLをコピー', '公開をやめる', '議題にする', '板を移動', 'スレを削除'], 1],
  ] as const)('offers %s what applies now', async (_who, isPublished, isAdmin, wanted, lines) => {
    await openThreadPage({ isPublished, isAdmin });
    await press(button('スレの操作'));
    await expect.poll(names).toEqual(wanted);
    expect(page.getByRole('separator').elements()).toHaveLength(lines);
  });

  it.each(['公開をやめる', 'スレを削除'])('opens the dialog of %s, which outlives the menu and gives the focus back to its button', async (name) => {
    await openThreadPage();
    await press(button('スレの操作'));
    await press(page.getByRole('menuitem', { name }));

    await expect.element(page.getByRole('alertdialog')).toBeVisible();
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
    await settle();
    expect(page.getByRole('alertdialog').element().contains(document.activeElement)).toBe(true);

    await userEvent.keyboard('{Escape}');

    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
    await expect.element(button('スレの操作')).toHaveFocus();
  });

  it('keeps the dialog open and inside the screen when a phone is turned', async () => {
    await page.viewport(375, 667);
    await openThreadPage();
    await press(button('スレの操作'));
    await press(page.getByRole('menuitem', { name: '公開をやめる' }));
    await expect.element(page.getByRole('alertdialog')).toBeVisible();

    await page.viewport(800, 375);

    await expect.poll(() => page.getByRole('alertdialog').element().getBoundingClientRect().bottom).toBeLessThanOrEqual(375);
    await expect.element(page.getByRole('alertdialog')).toBeVisible();
  });

  it.each(['{Enter}', ' '])('copies the public URL inside the press of %s, and says so after the menu has closed', async (key) => {
    const written = vi.fn<(text: string, isActive: boolean) => void>();
    const writeText = async (text: string): Promise<void> => written(text, navigator.userActivation.isActive);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      await openThreadPage();
      await press(button('スレの操作'));
      const copy = page.getByRole('menuitem', { name: '公開URLをコピー' });
      await expect.element(copy).toBeVisible();
      copy.element().focus();
      await userEvent.keyboard(key);

      await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
      await expect.element(page.getByText('コピーしました')).toBeVisible();
      expect(written).toHaveBeenCalledExactlyOnceWith('https://share.example/s/token', true);
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
      await cleanup();
    }
  });
});
