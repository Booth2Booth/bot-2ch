import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { renderToString } from 'react-dom/server';
import { RouterProvider as LinkProvider } from 'react-aria-components';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page, server, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../../styles.css';
import { needsInstall, noPush, pushDeps, subscription } from '../../../features/push/push-deps.fixture';
import type { BrowserSubscription, PushDeps } from '../../../features/push/run';
import { routerLinks } from '../../../features/route/router-href';
import { forcedColors } from '../forced-colors.fixture';
import { SiteHeader } from '../index';
import * as siteStyles from '../styles.css';

/** Reached on mount with no press: the longest failure text. */
const unsynced = (): PushDeps => pushDeps({ current: async () => subscription, register: async () => Promise.reject(new TypeError('network')) });

const routerOf = (makePushDeps: () => PushDeps, path = '/') => {
  const rootRoute = createRootRoute({
    component: () => (
      <LinkProvider {...routerLinks(router as never)}>
        <div className={siteStyles.root}>
          <SiteHeader makePushDeps={makePushDeps} />
          <Outlet />
        </div>
      </LinkProvider>
    ),
  });
  const routes = ['/', '/hot', '/search', '/shared'].map((one) => createRoute({ getParentRoute: () => rootRoute, path: one, component: () => <main>page {one}</main> }));
  const router = createRouter({ routeTree: rootRoute.addChildren(routes), history: createMemoryHistory({ initialEntries: [path] }) });
  return router;
};

const renderHeader = async (makePushDeps: () => PushDeps = noPush, path = '/') => {
  const router = routerOf(makePushDeps, path);
  await render(<RouterProvider router={router as never} />);
  await expect.element(page.getByRole('link', { name: 'bot-2ch' })).toBeVisible();
  return router;
};

const headerBox = (): HTMLElement => {
  const header = document.querySelector('header');
  if (header === null) throw new Error('no header');
  return header;
};

const CALM = 'メニュー';
const ATTENTION = 'メニュー（通知: 要確認）';
const menuButton = (name = CALM) => page.getByRole('button', { name, exact: true });
const item = (name: string) => page.getByRole('menuitem', { name, exact: true });

/** Focus + Enter: WebKit under Playwright sometimes drops a pointer click on the test frame. */
const press = async (control: ReturnType<typeof item>): Promise<void> => {
  await expect.element(control).toBeVisible();
  control.element().focus();
  await userEvent.keyboard('{Enter}');
};

const openNotify = async (label: string, name = CALM): Promise<void> => {
  await press(menuButton(name));
  await press(item(label));
  await expect.element(page.getByRole('dialog')).toBeVisible();
};

const isInside = (element: Element): boolean => {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return left >= 0 && top >= 0 && right <= window.innerWidth && bottom <= window.innerHeight;
};

afterEach(async () => {
  await page.viewport(1280, 800);
});

describe('the site menu', () => {
  it.each([320, 375, 767, 768, 1280])('is the only control beside the site name at %i px, and opens inside the screen', async (width) => {
    await page.viewport(width, 700);
    await renderHeader(needsInstall);
    await expect.element(menuButton(ATTENTION)).toBeVisible();
    expect([...headerBox().querySelectorAll('a, button')].map((one) => one.getAttribute('aria-label') ?? one.textContent)).toEqual(['bot-2ch', ATTENTION]);
    const { height } = headerBox().getBoundingClientRect();

    await press(menuButton(ATTENTION));

    await expect
      .poll(() =>
        page
          .getByRole('menuitem')
          .elements()
          .map((one) => one.textContent),
      )
      .toEqual(['人気', '検索', '公開中のスレ', '通知: オフ（要確認）']);
    await expect.poll(() => isInside(page.getByRole('menu').element())).toBe(true);
    expect(headerBox().getBoundingClientRect().height).toBe(height);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth);
  });

  it('goes to a page through the router, without a reload, and gives the focus back to its button', async () => {
    const router = await renderHeader();
    const button = menuButton().element();
    await press(menuButton());
    await userEvent.keyboard('{ArrowDown}');
    await expect.element(item('検索')).toHaveFocus();
    expect(item('検索').element().getAttribute('href')).toBe('/search');

    await userEvent.keyboard('{Enter}');

    await expect.element(page.getByText('page /search')).toBeVisible();
    expect(router.state.location.pathname).toBe('/search');
    await expect.element(menuButton()).toHaveFocus();
    expect(menuButton().element()).toBe(button);
  });

  it('loads its pages ahead when it opens, and not before', async () => {
    const router = await renderHeader();
    const preload = vi.spyOn(router, 'preloadRoute');
    expect(preload).not.toHaveBeenCalled();

    await press(menuButton());

    await expect.element(item('人気')).toBeVisible();
    await expect.poll(() => preload.mock.calls.map(([{ to }]) => to)).toEqual(['/hot', '/search', '/shared']);
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
    expect(preload).toHaveBeenCalledTimes(3);
  });

  it('marks the open page alone', async () => {
    await renderHeader(noPush, '/shared');
    await press(menuButton());
    await expect.element(item('公開中のスレ')).toHaveAttribute('aria-current', 'page');
    expect(document.querySelectorAll('[role="menuitem"][aria-current]')).toHaveLength(1);
  });

  it('stays inside the screen when a phone is turned while it is open', async () => {
    await page.viewport(375, 667);
    await renderHeader(needsInstall);
    await press(menuButton(ATTENTION));
    await expect.element(item('人気')).toBeVisible();

    await page.viewport(800, 300);

    const gap = () => headerBox().getBoundingClientRect().right - page.getByRole('menu').element().getBoundingClientRect().right;
    await expect.poll(() => isInside(page.getByRole('menu').element()) && gap() >= 0 && gap() < 20).toBe(true);
  });
});

describe('通知 in the menu', () => {
  it('is said to be asked for until the browser answers, while nothing in the header moves', async () => {
    let answer: (current: BrowserSubscription | null) => void = () => undefined;
    await renderHeader(() => pushDeps({ current: async () => new Promise((resolve) => (answer = resolve)) }));
    const before = menuButton().element().getBoundingClientRect();
    await press(menuButton());
    await expect.element(item('通知: 確認中')).toHaveAttribute('aria-disabled', 'true');

    answer(subscription);

    await expect.element(item('通知: オン')).toBeVisible();
    await expect.element(item('通知: オン')).not.toHaveAttribute('aria-disabled');
    await userEvent.keyboard('{Escape}');
    expect(menuButton().element().getBoundingClientRect()).toEqual(before);
  });

  it('is left out, with its line, where the browser has no Web Push', async () => {
    await renderHeader();
    await press(menuButton());
    await expect.element(item('人気')).toBeVisible();
    await expect.poll(() => page.getByRole('menuitem').elements().length).toBe(3);
    expect(page.getByRole('separator').elements()).toHaveLength(0);
  });

  it.each([
    ['the install steps', needsInstall, '通知: オフ（要確認）', ATTENTION],
    ['the failure', unsynced, '通知: オン（要確認）', ATTENTION],
    ['the toggle', () => pushDeps(), '通知: オフ', CALM],
  ] as const)('opens %s inside a 375 px screen, and gives the focus back to the menu button on Escape', async (_name, makeDeps, label, name) => {
    await page.viewport(375, 667);
    await renderHeader(makeDeps);
    await expect.element(menuButton(name)).toBeVisible();
    await openNotify(label, name);
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
    await expect.poll(() => isInside(page.getByRole('dialog').element())).toBe(true);
    expect(page.getByRole('dialog').element().contains(document.activeElement)).toBe(true);

    await userEvent.keyboard('{Escape}');

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    await expect.element(menuButton(name)).toHaveFocus();
  });

  it('asks for permission inside the press on the toggle, and the menu then says it is on', async () => {
    const active = vi.fn<(isActive: boolean) => void>();
    const requestPermission: PushDeps['requestPermission'] = async () => {
      active(navigator.userActivation.isActive);
      return 'granted';
    };
    await renderHeader(() => pushDeps({ requestPermission }));
    await openNotify('通知: オフ');
    await press(page.getByRole('button', { name: '通知を受け取る' }));
    await expect.element(page.getByRole('dialog', { name: '通知: オン' })).toBeVisible();
    expect(active).toHaveBeenCalledExactlyOnceWith(true);

    await userEvent.keyboard('{Escape}');
    await press(menuButton());
    await expect.element(item('通知: オン')).toBeVisible();
  });
});

describe('the header', () => {
  it('has its menu button in the server HTML, drawn without a look at the browser', async () => {
    const makePushDeps = vi.fn<() => PushDeps>(needsInstall);
    const router = routerOf(makePushDeps);
    await router.load();
    const html = renderToString(<RouterProvider router={router as never} />);
    expect(html).toContain('aria-label="メニュー"');
    expect(makePushDeps).not.toHaveBeenCalled();
  });

  it('stays at the top of the viewport, over the page, while it scrolls', async () => {
    await renderHeader();
    expect(getComputedStyle(headerBox()).zIndex).toBe('10');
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

// Only Chromium can be told to act it.
describe.runIf(server.browser === 'chromium')('in forced colours', () => {
  afterEach(async () => forcedColors(false));

  it('keeps the dot of something to see', async () => {
    await renderHeader(needsInstall);
    await expect.element(menuButton(ATTENTION)).toBeVisible();
    await forcedColors(true);
    const dot = menuButton(ATTENTION).element().querySelector('span');
    if (dot === null) throw new Error('no dot');
    const { borderTopStyle, borderTopWidth, borderTopColor } = getComputedStyle(dot);
    expect([borderTopStyle, borderTopWidth]).toEqual(['solid', '3px']);
    expect(borderTopColor).not.toBe(getComputedStyle(headerBox()).backgroundColor);
  });
});
