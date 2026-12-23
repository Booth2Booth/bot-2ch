import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../styles.css';
import { NotifyToggle } from '../../features/push/notify-toggle';
import type { BrowserSubscription, PushDeps } from '../../features/push/run';
import { SiteHeader } from './index';

const subscription: BrowserSubscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/a',
  toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: { p256dh: 'P', auth: 'A' } }),
  unsubscribe: async () => true,
};

const deps = (overrides: Partial<PushDeps>): PushDeps => ({
  offIntent: { read: () => false, write: () => undefined },
  pendingDelete: { read: () => [], add: () => undefined, remove: () => undefined },
  support: () => 'ok',
  permission: () => 'default',
  requestPermission: async () => 'granted',
  current: async () => null,
  subscribe: async () => subscription,
  fetchKey: async () => 'PUB',
  register: async () => undefined,
  unregister: async () => undefined,
  ...overrides,
});

const PHONE = { width: 390, height: 844 } as const;

/** Both states are reached on mount with no press: the iPhone browser tab, and the longest failure text (unsynced). */
const NEEDS_INSTALL = deps({ support: () => 'needsInstall' });
const UNSYNCED = deps({ current: async () => subscription, register: async () => Promise.reject(new TypeError('network')) });

const renderHeader = async (notify: ReactNode) => {
  const rootRoute = createRootRoute({ component: Outlet });
  const header = () => <SiteHeader notify={notify} />;
  const routeTree = rootRoute.addChildren([createRoute({ getParentRoute: () => rootRoute, path: '/', component: header })]);
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/'] }) });
  const screen = await render(<RouterProvider router={router} />);
  await expect.element(page.getByRole('link', { name: 'bot-2ch' })).toBeVisible();
  return screen;
};

const headerBox = (): HTMLElement => {
  const header = document.querySelector('header');
  if (header === null) throw new Error('no header');
  return header;
};

const bareHeaderHeight = async (): Promise<number> => {
  const screen = await renderHeader(null);
  const height = headerBox().getBoundingClientRect().height;
  await screen.unmount();
  return height;
};

beforeEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
});

afterEach(async () => {
  await page.viewport(1280, 800);
});

describe('SiteHeader on a 390 px phone', () => {
  it.each([
    ['an iPhone tab that needs the home-screen app', NEEDS_INSTALL, '通知: オフ（要確認）'],
    ['the longest failure text', UNSYNCED, '通知: オン（要確認）'],
  ])('keeps its width and height for %s', async (_name, pushDeps, bellName) => {
    const bare = await bareHeaderHeight();
    await renderHeader(<NotifyToggle makeDeps={() => pushDeps} />);
    const bell = page.getByRole('button', { name: bellName, exact: true });
    await expect.element(bell).toBeVisible();
    await expect.element(page.getByRole('link', { name: '公開中のスレ' })).toBeVisible();
    const header = headerBox();
    expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
    expect(header.getBoundingClientRect().height).toBe(bare);
    // Opening the popover must leave the header as it was.
    await userEvent.click(bell);
    await expect.element(page.getByRole('dialog', { name: '通知' })).toBeVisible();
    expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
    expect(header.getBoundingClientRect().height).toBe(bare);
  });

  it.each([
    ['the install steps', NEEDS_INSTALL, '通知: オフ（要確認）'],
    ['the failure', UNSYNCED, '通知: オン（要確認）'],
  ])('opens %s in a popover inside the viewport, and gives focus back to the bell on Escape', async (_name, pushDeps, bellName) => {
    await renderHeader(<NotifyToggle makeDeps={() => pushDeps} />);
    const bell = page.getByRole('button', { name: bellName, exact: true });
    await userEvent.click(bell);
    const dialog = page.getByRole('dialog', { name: '通知' });
    await expect.element(dialog).toBeVisible();
    // Positioning lands after mount, so the box is read again until it settles inside the phone's viewport.
    const popoverBox = () => dialog.element().closest('[data-placement]')?.getBoundingClientRect();
    const headerTop = headerBox().getBoundingClientRect().top;
    await expect
      .poll(() => {
        const box = popoverBox();
        return box !== undefined && box.left >= 0 && box.right <= PHONE.width && box.top >= headerTop && box.bottom <= PHONE.height;
      })
      .toBe(true);
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(bell).toHaveFocus();
  });
});

describe('SiteHeader', () => {
  it.each(['Hot', 'Search', '公開中のスレ'])('shows %s as an icon, named for screen readers, with no visible words', async (name) => {
    await renderHeader(null);
    const link = page.getByRole('link', { name, exact: true });
    await expect.element(link).toBeVisible();
    const element = link.element();
    expect(element.querySelector('svg')).not.toBeNull();
    // The name is there for assistive tech only: the visible box is the icon's size, not a word's.
    expect(element.getBoundingClientRect().width).toBeLessThanOrEqual(44);
  });

  it('stays at the top of the viewport while the page scrolls', async () => {
    await renderHeader(null);
    // The page below the header, in the same column, so the header has somewhere to stay within.
    const filler = document.createElement('div');
    headerBox().parentElement?.appendChild(filler);
    filler.style.height = '3000px';
    try {
      window.scrollTo(0, 1200);
      await expect.poll(() => window.scrollY).toBeGreaterThan(0);
      expect(headerBox().getBoundingClientRect().top).toBe(0);
    } finally {
      filler.remove();
      window.scrollTo(0, 0);
    }
  });
});

describe('the header layer', () => {
  it('has a real z-index, so posts scrolling under it stay under it', async () => {
    await renderHeader(null);

    expect(getComputedStyle(headerBox()).zIndex).toBe('10');
  });
});

describe('the place of the bell', () => {
  const hotLeft = (): number => page.getByRole('link', { name: 'Hot', exact: true }).element().getBoundingClientRect().left;
  const slot = (): Element | null => document.querySelector('nav > :last-child');

  it('is taken while the browser is still being asked, so nothing in the header moves when the bell comes', async () => {
    let answer: (current: BrowserSubscription | null) => void = () => undefined;
    const current = async () =>
      new Promise<BrowserSubscription | null>((resolve) => {
        answer = resolve;
      });
    await renderHeader(<NotifyToggle makeDeps={() => deps({ current })} />);
    const before = hotLeft();
    expect(slot()?.querySelector('svg')).not.toBeNull();
    // Not a control yet: nothing to press, focus or read out.
    expect(page.getByRole('button').elements()).toHaveLength(0);

    answer(subscription);

    await expect.element(page.getByRole('button', { name: '通知を受け取る' })).toHaveAttribute('aria-pressed', 'true');
    expect(hotLeft()).toBe(before);
    expect(document.activeElement).toBe(document.body);
  });

  it('stays, empty, where the browser has no Web Push', async () => {
    const support = vi.fn<PushDeps['support']>(() => 'unsupported');
    await renderHeader(<NotifyToggle makeDeps={() => deps({ support })} />);
    const before = hotLeft();

    await expect.poll(() => slot()?.querySelector('svg') ?? null).toBeNull();

    expect(support).toHaveBeenCalled();
    expect(hotLeft()).toBe(before);
    expect(slot()?.getBoundingClientRect().width).toBe(44);
  });
});
