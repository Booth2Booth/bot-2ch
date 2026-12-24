import { afterEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../../styles.css';
import { geometryOf } from '../../../components/site-layout/controls.fixture';
import { DEV, Filters } from './hot-filters.fixture';

const SEARCH = { q: '大きさ', window: '24h', sort: 'latest' } as const;
const period = (name: string) => page.getByRole('link', { name, exact: true });
const board = () => page.getByRole('button', { name: /Board$/ });

afterEach(async () => page.viewport(1280, 800));

describe('the periods of /hot', () => {
  it('are three different icons in the box and at the size of those of the order, named in full', async () => {
    await render(<Filters search={SEARCH} />);
    await expect.element(period('Past 24 hours')).toBeVisible();
    const links = ['Past hour', 'Past 24 hours', 'Past 7 days'].map((name) => period(name).element());

    expect(links.map((link) => link.textContent)).toEqual(['', '', '']);
    expect(new Set(links.map((link) => link.querySelector('svg')?.innerHTML)).size).toBe(3);
    const { target, box, icon } = geometryOf(page.getByRole('radio', { name: 'Hot' }).element());
    expect(links.map(geometryOf).map((one) => ({ target: one.target, box: one.box, icon: one.icon }))).toEqual(links.map(() => ({ target, box, icon })));
  });

  it('are links that keep the other filters, and only the current one says so', async () => {
    await render(<Filters search={{ ...SEARCH, board: DEV }} />);
    await expect.element(period('Past hour')).toBeVisible();
    const links = ['Past hour', 'Past 24 hours', 'Past 7 days'].map((name) => period(name).element());

    expect(links.map((link) => new URL(link.getAttribute('href') ?? '', 'https://a.example').searchParams.get('window'))).toEqual(['1h', '24h', '7d']);
    for (const link of links) expect(link.getAttribute('href')).toMatch(/board=dev/);
    expect(links.map((link) => link.getAttribute('aria-current'))).toEqual([null, 'page', null]);
  });

  it('look chosen like the order beside them: its fill, and a bar', async () => {
    await render(<Filters search={SEARCH} />);
    await expect.element(period('Past 24 hours')).toBeVisible();
    const [sort, now, other] = [page.getByRole('radio', { name: 'Latest' }), period('Past 24 hours'), period('Past hour')].map((one) => one.element());
    const look = (element: Element | undefined) =>
      element === undefined ? [] : [getComputedStyle(element).backgroundColor, getComputedStyle(element).color, getComputedStyle(element, '::before').borderBottomWidth];

    expect(look(now)).toEqual(look(sort));
    expect(look(other)[0]).toBe('rgba(0, 0, 0, 0)');
  });

  it('say the full words in a tooltip on hover', async () => {
    await render(<Filters search={SEARCH} />);
    await userEvent.hover(board());
    await userEvent.hover(period('Past 7 days'));
    await expect.element(page.getByRole('tooltip')).toHaveTextContent('Past 7 days');
  });
});

describe('the board of /hot', () => {
  it('is an icon alone for all boards, and still says Board and what is chosen', async () => {
    await render(<Filters search={SEARCH} />);
    await expect.element(page.getByRole('button', { name: 'All boards Board', exact: true })).toBeVisible();

    expect(board().element().querySelectorAll('svg')).toHaveLength(2);
    expect(board().element().getBoundingClientRect().width).toBeLessThan(60);
    expect(page.getByText('Board', { exact: true }).element().getBoundingClientRect().width).toBeLessThanOrEqual(1);
  });

  it('marks All boards as English, on the trigger and in the tooltip, and the title of a board not', async () => {
    const english = (root: Element) => [...root.querySelectorAll('[lang="en"]')].map((one) => one.textContent);
    const { unmount } = await render(<Filters search={SEARCH} />);
    await userEvent.hover(period('Past hour'));
    await userEvent.hover(board());
    await expect.element(page.getByRole('tooltip')).toHaveTextContent('All boards');
    expect([board(), page.getByRole('tooltip')].map((one) => english(one.element()))).toEqual([['All boards'], ['All boards']]);
    await unmount();

    await render(<Filters search={{ ...SEARCH, board: DEV }} />);
    await expect.element(board()).toHaveTextContent('/dev 開発メモ');
    expect(english(board().element())).toEqual([]);
  });

  it('marks what it says while the boards are read as English', async () => {
    await render(<Filters search={SEARCH} hasBoards={false} />);
    await expect.element(page.getByText('Loading boards…')).toHaveAttribute('lang', 'en');
  });

  it('shows the slug once a board is chosen, and moves nothing else', async () => {
    await render(<Filters search={SEARCH} />);
    await expect.element(board()).toBeVisible();
    const others = () => [...document.querySelectorAll('[role="radio"], nav a')].map((one) => one.getBoundingClientRect().left);
    const [before, right] = [others(), board().element().getBoundingClientRect().right];

    await board().click();
    await page.getByRole('option', { name: '開発メモ' }).click();

    await expect.element(page.getByRole('button', { name: '/dev 開発メモ Board', exact: true })).toBeVisible();
    await expect.element(page.getByText('/dev', { exact: true })).toBeVisible();
    expect([others(), board().element().getBoundingClientRect().right]).toEqual([before, right]);
  });
});
