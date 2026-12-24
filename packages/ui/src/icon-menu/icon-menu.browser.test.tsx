import { RouterProvider } from 'react-aria-components';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { cdp, page, userEvent } from 'vitest/browser';
import { HotIcon, TrashIcon } from '../icons';
import { tokenColor } from '../_test/token-color';
import '../_test/styles.css';
import { IconMenu, IconMenuItem, IconMenuLink, IconMenuSeparator, type IconMenuProps } from './index';

/** Windows High Contrast, which only Chromium can be told to act: backgrounds go, borders and outlines stay. */
const forcedColors = async (active: boolean): Promise<void> => {
  await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: active ? 'active' : 'none' }] });
  await expect.poll(() => matchMedia('(forced-colors: active)').matches).toBe(active);
};

const touch = async (enabled: boolean): Promise<void> => {
  await cdp().send('Emulation.setTouchEmulationEnabled', { enabled });
  await expect.poll(() => matchMedia('(pointer: coarse)').matches).toBe(enabled);
};

const remove = vi.fn<() => void>();
const navigate = vi.fn<(href: string) => void>();

const renderMenu = async (props: Partial<IconMenuProps> = {}) => {
  await render(
    <RouterProvider navigate={navigate}>
      <button type="button">前</button>
      <IconMenu aria-label="操作" {...props}>
        <IconMenuLink href="#hot" label="Hot" lang="en" icon={<HotIcon />} isCurrent />
        <IconMenuLink href="#search" label="Search" icon={<HotIcon />} />
        <IconMenuItem label="止まっている" icon={<HotIcon />} isDisabled />
        <IconMenuSeparator />
        <IconMenuItem label="削除" icon={<TrashIcon />} onAction={remove} />
      </IconMenu>
    </RouterProvider>,
  );
};

const button = () => page.getByRole('button', { name: '操作' });
const item = (name: string) => page.getByRole('menuitem', { name });
const styleOf = (name: string, pseudo?: string) => getComputedStyle(item(name).element(), pseudo);

const open = async (key = '{Enter}'): Promise<void> => {
  button().element().focus();
  await userEvent.keyboard(key);
  await expect.element(page.getByRole('menu', { name: '操作' })).toBeVisible();
};

afterEach(async () => {
  vi.clearAllMocks();
  await touch(false);
  await forcedColors(false);
});

describe('IconMenu', () => {
  it.each(['{Enter}', ' ', '{ArrowDown}'])('opens on %s with the focus on its first item', async (key) => {
    await renderMenu();
    await open(key);
    await expect.element(item('Hot')).toHaveFocus();
  });

  it('moves with the arrows and to a typed letter, past what is disabled, and gives the focus back on Escape', async () => {
    await renderMenu();
    await open();
    await userEvent.keyboard('s');
    await expect.element(item('Search')).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    await expect.element(item('削除')).toHaveFocus();

    await userEvent.keyboard('{Escape}');

    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
    await expect.element(button()).toHaveFocus();
  });

  it.each(['{Enter}', ' '])('runs an item once on %s and closes', async (key) => {
    await renderMenu();
    await open('{ArrowUp}');
    await expect.element(item('削除')).toHaveFocus();
    await userEvent.keyboard(key);
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
    expect(remove).toHaveBeenCalledOnce();
    await expect.element(button()).toHaveFocus();
  });

  it('has links with an address, followed through the router', async () => {
    await renderMenu();
    await open();
    expect([item('Search').element().tagName, item('Search').element().getAttribute('href')]).toEqual(['A', '#search']);
    await userEvent.keyboard('s{Enter}');
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledExactlyOnceWith('#search', undefined));
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
  });

  it('leaves a click with a modifier to the browser, which opens a tab', async () => {
    await renderMenu();
    await open();
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true, ctrlKey: true });
    item('Search').element().dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('says which link is the open page, and marks it with a bar beside the colour', async () => {
    await renderMenu();
    await open();
    expect([item('Hot').element().getAttribute('aria-current'), item('Search').element().getAttribute('aria-current')]).toEqual(['page', null]);
    expect([styleOf('Hot', '::before').borderInlineStartWidth, styleOf('Hot', '::before').borderInlineStartColor]).toEqual(['2px', tokenColor('--colors-accent-base')]);
    expect(styleOf('Search', '::before').content).toBe('none');
  });

  it('keeps its button in place, focused and closed while pending', async () => {
    await renderMenu({ isPending: true });
    button().element().focus();
    await userEvent.keyboard('{Enter}');
    await expect.element(button()).toHaveFocus();
    expect(page.getByRole('menu').elements()).toHaveLength(0);
  });

  /** The rows' heights, what lies between them, and what the menu adds around them (block, inline). */
  const layout = () => {
    const menu = page.getByRole('menu').element().getBoundingClientRect();
    const rows = page
      .getByRole('menuitem')
      .elements()
      .map((row) => row.getBoundingClientRect());
    const [first, last] = [rows.at(0) ?? new DOMRect(), rows.at(-1) ?? new DOMRect()];
    return {
      heights: rows.map(({ height }) => height),
      between: rows.slice(1).map(({ top }, index) => top - (rows[index]?.bottom ?? Number.NaN)),
      around: [first.top - menu.top, menu.bottom - last.bottom, first.left - menu.left, menu.right - first.right],
    };
  };

  it('has the 24 px rows and padding of the design system under a mouse, with nothing but a line between groups', async () => {
    await renderMenu();
    await open();
    await expect.poll(layout).toEqual({ heights: [24, 24, 24, 24], between: [0, 0, 1], around: [3.75, 3.75, 3.75, 3.75] });
  });

  it('has 36 px rows under a finger, as wide as the menu and touching each other', async () => {
    await touch(true);
    await renderMenu();
    await open();
    await expect.poll(layout).toEqual({ heights: [36, 36, 36, 36], between: [0, 0, 1], around: [2, 2, 0, 0] });
    expect(styleOf('Hot').fontSize).toBe('12.1875px');
  });

  it('scrolls inside a screen lower than it is', async () => {
    await page.viewport(320, 120);
    await renderMenu();
    await open();
    await expect.poll(() => page.getByRole('menu').element().getBoundingClientRect().bottom).toBeLessThanOrEqual(120);
    const menu = page.getByRole('menu').element();
    expect(menu.scrollHeight).toBeGreaterThan(menu.clientHeight);
    await page.viewport(1280, 800);
  });
});

describe('IconMenu in forced colours', () => {
  it('outlines the highlighted row and keeps the bar of the open page', async () => {
    await renderMenu();
    await open();
    await userEvent.keyboard('s');
    await expect.element(item('Search')).toHaveFocus();
    await forcedColors(true);

    const canvas = getComputedStyle(page.getByRole('menu').element()).backgroundColor;
    const row = styleOf('Search');
    expect([row.outlineStyle, row.outlineWidth]).toEqual(['solid', '2px']);
    expect(row.outlineColor).not.toBe(canvas);
    expect(row.outlineColor).not.toMatch(/, 0\)$/);
    expect([styleOf('Hot').outlineStyle, item('Hot').element().hasAttribute('data-focused')]).toEqual(['none', false]);
    const bar = styleOf('Hot', '::before');
    expect([bar.borderInlineStartStyle, bar.borderInlineStartWidth]).toEqual(['solid', '2px']);
    expect(bar.borderInlineStartColor).not.toBe(canvas);
  });
});
