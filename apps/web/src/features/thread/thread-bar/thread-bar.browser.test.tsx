import { afterEach, describe, expect, it } from 'vitest';
import { cdp, page, server, userEvent } from 'vitest/browser';
import { maskedImage } from '../../../server/attachment.fixture';
import { type ThreadPageOptions, button, leavePhone, openThreadPage } from '../thread-view/controls.fixture';

// The line of 公開中, 共有 and ⋯ that stays under the site header (Chromium and WebKit): where it is, what it says
// once the title is under it, and that nothing the reader goes to ends up behind it.

const LONG = '長いスレタイ'.repeat(12);

const nextFrame = async (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));
const scrollToY = async (y: number): Promise<void> => {
  window.scrollTo({ top: y, behavior: 'instant' });
  await nextFrame();
  await nextFrame();
};
const press = async (control: ReturnType<typeof button>): Promise<void> => {
  await expect.element(control).toBeVisible();
  control.element().focus({ preventScroll: true });
  await userEvent.keyboard('{Enter}');
};

const rectOf = (element: Element | null | undefined): DOMRect => element?.getBoundingClientRect() ?? new DOMRect(Number.NaN, Number.NaN);
const bar = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('[data-thread-bar]');
  if (found === null) throw new Error('no bar');
  return found;
};
const title = () => page.getByRole('heading', { level: 1 }).element();
const small = () => bar().querySelector('[aria-hidden="true"]:not(svg)');
const siteHeader = () => document.querySelector('header');
const post = (no: number): HTMLElement => document.getElementById(`res-${no}`) ?? document.body;
const isPassed = (): boolean => bar().dataset['passed'] !== undefined;

const open = async (options: ThreadPageOptions = {}, width = 390): Promise<void> => {
  await page.viewport(width, 700);
  await openThreadPage({ title: LONG, hasSiteHeader: true, ...options });
  await expect.element(button('共有')).toBeVisible();
  await document.fonts.ready;
};

/** The brightest pixel within 2 px over and under y, at each x: the canvas is under 20, a line over 50. */
const brightestAt = async (xs: readonly number[], y: number): Promise<readonly number[]> => {
  const shot = await page.screenshot({ base64: true, save: false });
  const image = new Image();
  image.src = `data:image/png;base64,${shot}`;
  await image.decode();
  const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
  if (context === null) throw new Error('no canvas');
  context.drawImage(image, 0, 0);
  return xs.map((x) => Math.max(...context.getImageData(Math.floor(x), Math.floor(y) - 2, 1, 4).data.filter((_value, index) => index % 4 !== 3)));
};

afterEach(leavePhone);

describe('the bar of a thread', () => {
  it.each([320, 390, 1280])('keeps 共有 and ⋯ in the same place under the site header wherever the reader is, at %i px', async (width) => {
    await open({}, width);
    const places = () => ['共有', 'スレの操作'].map((name) => rectOf(button(name).element()).top);
    const before = places();
    expect(Math.abs(rectOf(bar()).top - rectOf(siteHeader()).bottom)).toBeLessThanOrEqual(0.5);

    for (const y of [40, 300, 1500, document.documentElement.scrollHeight]) {
      await scrollToY(y);
      expect(places().filter((top, index) => Math.abs(top - (before[index] ?? Number.NaN)) > 0.5)).toEqual([]);
    }
  });

  it('says the title on one line once the title itself is under it, and nothing moves when it does', async () => {
    await open();
    expect([isPassed(), getComputedStyle(small() ?? document.body).visibility]).toEqual([false, 'hidden']);
    const height = document.documentElement.scrollHeight;
    const hidden = rectOf(title()).bottom - rectOf(bar()).bottom;

    await scrollToY(Math.floor(hidden) - 1);
    expect(isPassed()).toBe(false);
    await scrollToY(Math.ceil(hidden) + 1);

    await expect.poll(isPassed).toBe(true);
    expect(small()?.textContent).toBe(LONG);
    expect(getComputedStyle(small() ?? document.body).visibility).toBe('visible');
    expect(rectOf(small()).height).toBeLessThan(24);
    expect(small()?.scrollWidth).toBeGreaterThan(small()?.clientWidth ?? Number.NaN);
    expect([rectOf(bar()).height, document.documentElement.scrollHeight]).toEqual([45, height]);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth);

    await scrollToY(0);
    await expect.poll(isPassed).toBe(false);
  });

  it('passes over the mark of a masked picture', async () => {
    await open({ attachments: [maskedImage] });
    const mark = page.getByText('人だけ', { exact: true }).element();
    if (!(mark instanceof HTMLElement)) throw new Error('no mark');
    await scrollToY(window.scrollY + rectOf(mark).top - rectOf(bar()).top - 10);
    // The mark takes no press; here it must answer for what is drawn on top.
    mark.style.pointerEvents = 'auto';
    const { left, top, width, height } = rectOf(mark);

    expect(top + height / 2).toBeLessThan(rectOf(bar()).bottom);
    expect(bar().contains(document.elementFromPoint(left + width / 2, top + height / 2))).toBe(true);
  });

  it('draws 公開中 as its globe alone there, still named', async () => {
    await open();
    const chip = page.getByText('公開中').element();
    expect(rectOf(chip).width).toBeGreaterThan(50);

    await scrollToY(1500);

    await expect.poll(() => [rectOf(chip).width, rectOf(chip).height]).toEqual([20, 20]);
    const icon = rectOf(chip.querySelector('svg'));
    expect(Math.abs((icon.left + icon.right) / 2 - (rectOf(chip).left + rectOf(chip).right) / 2)).toBeLessThanOrEqual(0.5);
    expect(chip.textContent).toBe('公開中');
  });

  it('opens the menu under its button in the middle of a thread', async () => {
    await open();
    await scrollToY(1500);

    await press(button('スレの操作'));

    await expect.element(page.getByRole('menu')).toBeVisible();
    const gap = rectOf(page.getByRole('menu').element()).top - rectOf(button('スレの操作').element()).bottom;
    expect(gap).toBeGreaterThanOrEqual(-12);
    expect(gap).toBeLessThanOrEqual(12);
  });

  it('says in sight that a publish from the middle of a thread failed', async () => {
    await open({ isPublished: false });
    await scrollToY(1500);
    await press(button('スレの操作'));
    await press(page.getByRole('menuitem', { name: '外部に公開' }));

    await expect.element(page.getByRole('alert')).toBeVisible();
    const alert = rectOf(page.getByRole('alert').element());
    expect(alert.top).toBeGreaterThanOrEqual(rectOf(button('共有').element()).bottom - 8);
    expect(alert.bottom).toBeLessThanOrEqual(rectOf(bar()).bottom);
    expect(alert.bottom).toBeLessThan(200);
  });

  it('stays at the top of the screen on the share page, with 共有 alone', async () => {
    await open({ hasSiteHeader: false, isShared: true });
    await scrollToY(1500);

    expect(rectOf(bar()).top).toBe(0);
    expect(bar().querySelectorAll('button')).toHaveLength(1);
    await expect.poll(isPassed).toBe(true);
  });

  it.each([true, false])('leaves the post a reader goes to clear of it (site header: %s)', async (hasSiteHeader) => {
    await open({ hasSiteHeader });
    post(20).scrollIntoView({ block: 'start', behavior: 'instant' });
    await nextFrame();

    const gap = rectOf(post(20)).top - rectOf(bar()).bottom;
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(1);
  });

  it.each([
    [390, true],
    [390, false],
    [1280, true],
  ])('hides a post that passes under it to the edges of its box, at %i px (site header: %s)', async (width, hasSiteHeader) => {
    await open({ hasSiteHeader }, width);
    post(20).scrollIntoView({ block: 'start', behavior: 'instant' });
    // In the lines of the bar and of the site header, 4 px inside each edge of the post, which is wider than both.
    const lines = [bar(), ...(hasSiteHeader ? [siteHeader()] : [])].map((line) => rectOf(line));
    window.scrollBy({ top: 70, behavior: 'instant' });
    await nextFrame();
    const box = rectOf(post(20));
    expect(box.left).toBeLessThan(rectOf(bar()).left - 4);

    const seen = lines.flatMap(({ top, height }) => [box.left + 4, box.right - 4].map((x) => document.elementFromPoint(x, top + height / 2)));
    expect(seen.filter((element) => element?.closest('[data-variant="list"]') !== null)).toEqual([]);
  });

  it.each([
    ['the site', { hasSiteHeader: true }],
    ['the share page', { hasSiteHeader: false, isShared: true }],
  ])('leaves the line under the header of %s in sight at the top of the page', async (_name, options) => {
    await open(options);
    const { left, bottom, width } = rectOf(siteHeader());
    expect(Math.abs(rectOf(bar()).top - bottom)).toBeLessThanOrEqual(0.5);

    // Painted pixels: the line is on half a pixel, where a hit test answers with the box beside it.
    const lit = await brightestAt([left + 2, left + width / 2, left + width - 2], bottom);
    expect(lit.filter((brightness) => brightness < 40)).toEqual([]);
  });

  it.runIf(server.browser === 'chromium')('changes at once for a reader who asked for less motion', async () => {
    await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    try {
      await open();
      await scrollToY(1500);
      await expect.poll(isPassed).toBe(true);
      expect(getComputedStyle(small() ?? document.body).transitionProperty).toBe('none');
    } finally {
      await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: '' }] });
    }
  });

  it('draws the focus ring of that post inside it, where neither the bar nor the edge of a phone cuts it', async () => {
    await open();
    await userEvent.keyboard('{Tab}');
    post(20).focus();

    const { outlineStyle, outlineOffset } = getComputedStyle(post(20));
    expect([outlineStyle, outlineOffset]).toEqual(['solid', '-2px']);
    expect(getComputedStyle(post(20), '::after').content).toBe('none');
  });

  it.each([320, 390, 1280])("starts the title and the posts on the site header's line at %i px", async (width) => {
    await open({}, width);
    const line = rectOf(siteHeader()).left;
    const starts = [page.getByText('公開中').element(), title(), post(1).querySelector('header'), post(1).querySelector('p')].map((element) => rectOf(element).left);

    expect(starts.filter((left) => Math.abs(left - line) > 0.5)).toEqual([]);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth);
  });
});
