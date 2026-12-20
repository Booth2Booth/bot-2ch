import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
    const nav = page.getByRole('navigation', { name: 'Site' }).element();
    // Hot, Search, then whatever the notification state renders once the effect has run.
    await expect.poll(() => nav.childElementCount).toBe(3);
    const header = headerBox();
    expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
    expect(header.getBoundingClientRect().height).toBe(bare);
    const control = nav.lastElementChild;
    if (!(control instanceof HTMLElement)) throw new Error('no notification control');
    // Opening it (the popover, or before it the inline <details>) must leave the header as it was.
    await userEvent.click(control);
    expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
    expect(header.getBoundingClientRect().height).toBe(bare);
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('button', { name: bellName, exact: true })).toBeVisible();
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
