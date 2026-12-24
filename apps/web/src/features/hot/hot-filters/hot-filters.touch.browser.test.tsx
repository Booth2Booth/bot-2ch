import { afterEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../../styles.css';
import { coveringAnother, drawnControls, pressBox, smallerThan } from '../../../components/site-layout/controls.fixture';
import { DEV, Filters, LONG } from './hot-filters.fixture';

// The filters of /hot under a finger, in Chromium and WebKit: one line at every width, whatever is chosen.

const SEARCH = { window: '24h', sort: 'latest' } as const;
/** Of the page on both sides, rounded up. */
const PAGE_PADDING = 23;

const show = async (width: number, props: Parameters<typeof Filters>[0]): Promise<Element> => {
  await page.viewport(width - PAGE_PADDING, 700);
  const filters = (await render(<Filters {...props} />)).getByTestId('filters');
  await expect.element(filters.getByRole('radio', { name: 'Latest' })).toBeVisible();
  await document.fonts.ready;
  return filters.element();
};

const middles = (root: Element): readonly number[] =>
  [...root.querySelectorAll('[role="radio"], nav a, button[aria-haspopup]')].map((one) => (one.getBoundingClientRect().top + one.getBoundingClientRect().bottom) / 2);

afterEach(async () => page.viewport(1280, 800));

describe.each([320, 390])('the filters of /hot on a %i px phone', (width) => {
  it.each([
    ['all boards', undefined],
    ['a short slug', DEV],
    ['a slug of 32 characters', LONG],
  ])('are one line with %s, inside the page, each with a press area of its own', async (_what, board) => {
    const root = await show(width, { search: { ...SEARCH, ...(board === undefined ? {} : { board }) } });
    const lines = middles(root);

    expect(lines).toHaveLength(6);
    expect(Math.max(...lines) - Math.min(...lines)).toBeLessThanOrEqual(0.5);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth);
    const controls = drawnControls(root);
    expect(coveringAnother(controls)).toEqual([]);
    expect(Math.min(...controls.map((one) => pressBox(one).height))).toBeGreaterThanOrEqual(43.5);
    expect(smallerThan(12, root)).toEqual([]);
  });

  it('show a short slug whole', async () => {
    await show(width, { search: { ...SEARCH, board: DEV } });
    const slug = page.getByText('/dev', { exact: true }).element();
    expect(slug.scrollWidth).toBeLessThanOrEqual(slug.clientWidth);
  });

  it.each([
    ['all boards', undefined],
    ['a chosen board', LONG],
  ])('keep the room of the board while the boards are read, with %s', async (_what, board) => {
    const search = { ...SEARCH, ...(board === undefined ? {} : { board }) };
    const measure = (root: Element) => {
      const row = root.firstElementChild;
      const last = row?.lastElementChild?.querySelector('p, button');
      return [row?.getBoundingClientRect().height, last?.getBoundingClientRect().width, last?.getBoundingClientRect().height];
    };
    const { unmount, container } = await render(<Filters search={search} hasBoards={false} />);
    await expect.element(page.getByText('Loading boards…')).toBeInTheDocument();
    await page.viewport(width - PAGE_PADDING, 700);
    const reading = measure(container.querySelector('[data-testid="filters"]') ?? container);
    await unmount();
    expect(measure(await show(width, { search }))).toEqual(reading);
  });
});
