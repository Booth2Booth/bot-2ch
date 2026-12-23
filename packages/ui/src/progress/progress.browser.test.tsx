import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { Progress } from './index';
import '../_test/styles.css';

describe('Progress', () => {
  it('writes the reading beside the label and gives it to assistive technology', async () => {
    await render(<Progress label="移行" percent={78} valueText="312/400件 (78%)" />);
    const bar = page.getByRole('progressbar', { name: '移行' });
    await expect.element(bar).toHaveAttribute('aria-valuetext', '312/400件 (78%)');
    await expect.element(bar).toHaveAttribute('aria-valuenow', '78');
    await expect.element(page.getByText('312/400件 (78%)')).toBeVisible();
  });

  it.each([0, 50, 100])('fills %d%% of the track', async (percent) => {
    const screen = await render(<Progress label="a" percent={percent} valueText={`${percent}%`} />);
    const fill = screen.container.querySelector('[data-part="fill"]');
    const track = fill?.parentElement;
    expect((fill?.getBoundingClientRect().width ?? -1) / (track?.clientWidth ?? 1)).toBeCloseTo(percent / 100, 2);
  });
});
