import type { HotSort } from '@bot-2ch/domain/hot';
import { describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../../styles.css';
import { HotSortSwitch } from './index';

// Keyboard: Tab lands on the selected order, the arrow keys move between the two, Space picks one.
describe('HotSortSwitch in a browser', () => {
  it('is one radio group: Tab focuses Hot, ArrowRight moves to Latest and Space selects it', async () => {
    const onSort = vi.fn<(sort: HotSort) => void>();
    await render(<HotSortSwitch place="filters" sort="momentum" onSort={onSort} />);

    await userEvent.tab();
    await expect.element(page.getByRole('radio', { name: 'Hot' })).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(page.getByRole('radio', { name: 'Latest' })).toHaveFocus();
    await userEvent.keyboard(' ');

    expect(onSort.mock.calls).toEqual([['latest']]);
    await expect.element(page.getByRole('radiogroup', { name: 'Sort threads by' })).toBeInTheDocument();
  });

  it('keeps the selected order selected when it is pressed again', async () => {
    const onSort = vi.fn<(sort: HotSort) => void>();
    await render(<HotSortSwitch place="filters" sort="latest" onSort={onSort} />);
    const latest = page.getByRole('radio', { name: 'Latest' });
    const keyups = vi.fn<() => void>();
    latest.element().addEventListener('keyup', () => keyups());

    latest.element().focus();
    await userEvent.keyboard(' ');
    // react-aria completes a keyboard press on keyup: prove this press reached Latest (issue #15).
    expect(keyups).toHaveBeenCalledTimes(1);
    // Control press on Hot: "no call" above means nothing only if the same press path does call here (issue #15).
    await userEvent.keyboard('{ArrowLeft}');
    await userEvent.keyboard(' ');

    expect(onSort.mock.calls).toEqual([['momentum']]);
    await expect.element(latest).toHaveAttribute('aria-checked', 'true');
  });

  it('marks the selected order with the accent colour', async () => {
    await render(<HotSortSwitch place="filters" sort="latest" onSort={vi.fn<(sort: HotSort) => void>()} />);

    const selected = getComputedStyle(page.getByRole('radio', { name: 'Latest' }).element()).backgroundColor;
    const other = getComputedStyle(page.getByRole('radio', { name: 'Hot' }).element()).backgroundColor;
    expect(selected).not.toBe(other);
    expect(other).toBe('rgba(0, 0, 0, 0)');
  });
});

const renderSwitch = (sort: HotSort) =>
  render(
    <>
      <button type="button">前</button>
      <HotSortSwitch place="filters" sort={sort} onSort={vi.fn<(sort: HotSort) => void>()} />
    </>,
  );

describe('HotSortSwitch icons', () => {
  it('shows a different icon for each order and no words', async () => {
    await renderSwitch('momentum');
    const [hot, latest] = ['Hot', 'Latest'].map((name) => page.getByRole('radio', { name, exact: true }).element());

    expect([hot?.textContent, latest?.textContent]).toEqual(['', '']);
    expect(hot?.querySelector('svg')).not.toBeNull();
    expect(latest?.querySelector('svg')).not.toBeNull();
    expect(hot?.querySelector('svg')?.innerHTML).not.toBe(latest?.querySelector('svg')?.innerHTML);
  });

  it('says the name in a tooltip on keyboard focus, and follows the arrow keys', async () => {
    await renderSwitch('momentum');
    page.getByRole('button', { name: '前' }).element().focus();

    await userEvent.tab();
    await expect.element(page.getByRole('tooltip')).toHaveTextContent('Hot');
    await userEvent.keyboard('{ArrowRight}');

    await expect.element(page.getByRole('tooltip')).toHaveTextContent('Latest');
  });

  it.each(['Hot', 'Latest'])('says %s in a tooltip on hover', async (name) => {
    await renderSwitch('momentum');
    await userEvent.hover(page.getByRole('button', { name: '前' }));

    await userEvent.hover(page.getByRole('radio', { name }));

    await expect.element(page.getByRole('tooltip')).toHaveTextContent(name);
  });

  it('underlines the selected order, so that it does not rest on colour alone', async () => {
    await renderSwitch('latest');
    const option = (name: string) => page.getByRole('radio', { name }).element();
    const bar = (name: string) => getComputedStyle(option(name), '::before');

    expect(bar('Hot').content).toBe('none');
    expect([bar('Latest').content, bar('Latest').borderBottomWidth]).toEqual(['""', '2px']);
    // Inside the fill, clear of its edge, in the icon's own colour.
    expect(Number.parseFloat(bar('Latest').bottom)).toBeGreaterThanOrEqual(2);
    expect(bar('Latest').borderBottomColor).toBe(getComputedStyle(option('Latest')).color);
  });
});
