import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page as browser, server, userEvent, type Locator } from 'vitest/browser';
import { lowerThan, ringsOf, touch } from '../../../components/site-layout/controls.fixture';
import { LAST, button, installedPhone, leavePhone, setupThreadPage as setup } from './controls.fixture';

// Every control of the thread page at once, on a phone, in the installed app, as an admin of a published thread:
// what the design system asks of each (touch target, keyboard ring, a name on focus), in Chromium and WebKit.
// The sizes of the icon buttons are in components/site-layout/icon-buttons.browser.test.tsx.

/** Focus + Enter: WebKit under Playwright sometimes drops a pointer click on the test frame. */
const press = async (control: Locator): Promise<void> => {
  await expect.element(control).toBeVisible();
  control.element().focus({ preventScroll: true });
  await userEvent.keyboard('{Enter}');
};

/** `>>N` sits in a line of text, which WCAG 2.5.8 leaves out of the target sizes. */
const buttons = (within: Document | Element = document): readonly HTMLElement[] =>
  [...within.querySelectorAll<HTMLElement>('button')].filter((one) => one.checkVisibility({ visibilityProperty: true }) && !one.textContent.startsWith('>>'));

/** From the thread's ⋯ menu. */
const choose = async (name: string): Promise<void> => {
  await press(button('スレの操作'));
  await press(browser.getByRole('menuitem', { name }));
};

const DIALOGS: readonly (readonly [string, () => Promise<void>])[] = [
  ['公開をやめる', async () => choose('公開をやめる')],
  ['スレを削除', async () => choose('スレを削除')],
];

beforeEach(async () => installedPhone());
afterEach(leavePhone);

describe.runIf(server.browser === 'chromium')('under a finger', () => {
  beforeEach(async () => touch(true));
  afterEach(async () => touch(false));

  it('has no button lower than 44 px, and does not scroll sideways', async () => {
    await setup();
    expect(buttons().length).toBeGreaterThan(LAST);
    expect(lowerThan(44, buttons())).toEqual([]);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
  });

  it.each(DIALOGS)('opens %s with buttons of at least 24 px', async (_name, open) => {
    await setup();
    await open();
    await expect.element(browser.getByRole('alertdialog')).toBeVisible();
    const inside = buttons(browser.getByRole('alertdialog').element());
    expect(inside).toHaveLength(2);
    expect(lowerThan(24, inside)).toEqual([]);
  });

  it('opens a post’s menu with items of at least 36 px', async () => {
    await setup();
    await press(button('レス 5 の操作'));
    await expect.element(browser.getByRole('menuitem', { name: 'このレスを削除' })).toBeVisible();
    expect(lowerThan(36, browser.getByRole('menuitem').elements())).toEqual([]);
  });
});

describe('keyboard focus', () => {
  it('shows exactly one ring on every control of the page', async () => {
    await setup();
    await userEvent.tab();
    const boxes = [...document.querySelectorAll<HTMLElement>('[tabindex="0"]:not(button)')];
    const { checked, wrong } = await ringsOf([...buttons().filter((one) => !/^レス (?!5 )/.test(one.getAttribute('aria-label') ?? '')), ...boxes]);
    expect(checked).toBeGreaterThanOrEqual(8);
    expect(wrong).toEqual([]);
  });

  it.each(DIALOGS)('shows exactly one ring on both buttons of %s', async (name, open) => {
    await setup();
    await userEvent.tab();
    await open();
    await expect.element(browser.getByRole('alertdialog')).toBeVisible();
    if (name === 'スレを削除') await userEvent.fill(browser.getByRole('textbox'), '荒らし');
    const { checked, wrong } = await ringsOf(buttons(browser.getByRole('alertdialog').element()));
    expect(checked).toBe(2);
    expect(wrong).toEqual([]);
  });

  it.each(['先頭へ', '最新へ', '戻る'])('says %s in a tooltip that stays on the screen', async (name) => {
    await setup();
    await userEvent.tab();
    button(name).element().focus({ preventScroll: true });
    await expect.element(browser.getByRole('tooltip')).toHaveTextContent(name);
    const { left, right } = browser.getByRole('tooltip').element().getBoundingClientRect();
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(375);
  });
});

describe('beside the other streams', () => {
  it('jumps from Corrected by >>N through the router, like any other >>N', async () => {
    const { router } = await setup();
    const before = router.history.length;
    const note = browser.getByText(/^Corrected by/);
    await press(note.getByRole('button', { name: `>>${LAST - 1}` }));
    await press(browser.getByRole('dialog').getByRole('link', { name: `Go to post ${LAST - 1}` }));
    await expect.poll(() => router.state.location.hash).toBe(`res-${LAST - 1}`);
    expect(router.history.length).toBe(before + 1);
    await expect.element(browser.getByText(`post ${LAST - 1}`, { exact: true })).toBeInViewport();
  });

  it('gives a Markdown table and a ui Table one scroll box each', async () => {
    await setup();
    const boxesOf = (element: Element | null): number =>
      element === null || element === document.body ? 0 : boxesOf(element.parentElement) + (/auto|scroll/.test(getComputedStyle(element).overflowX) ? 1 : 0);
    const tables = [...document.querySelectorAll('table')];
    expect(tables).toHaveLength(2);
    expect(tables.map((table) => boxesOf(table.parentElement))).toEqual([1, 1]);
  });
});
