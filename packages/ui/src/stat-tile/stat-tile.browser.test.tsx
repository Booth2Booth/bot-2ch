import { describe, it, expect } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { StatTile } from './index';
import '../_test/styles.css';

describe('StatTile', () => {
  it('shows the label, the value and the unit', async () => {
    await render(<StatTile label="今日のレス" value={312} unit="件" />);
    await expect.element(page.getByText('今日のレス', { exact: true })).toBeVisible();
    await expect.element(page.getByText('312', { exact: true })).toBeVisible();
    await expect.element(page.getByText('件', { exact: true })).toBeVisible();
  });

  it('writes a rise as +40, so the sign does not rely on colour', async () => {
    await render(<StatTile label="今日のレス" value={312} delta={40} />);
    await expect.element(page.getByText('+40', { exact: true })).toBeVisible();
  });

  it('writes a fall with the true minus sign', async () => {
    await render(<StatTile label="今日のレス" value={312} delta={-12} />);
    await expect.element(page.getByText('−12', { exact: true })).toBeVisible();
  });

  it('writes no sign for zero', async () => {
    await render(<StatTile label="今日のレス" value={312} delta={0} />);
    await expect.element(page.getByText('0', { exact: true })).toBeVisible();
  });

  it('shows no change when there is no delta', async () => {
    await render(<StatTile label="今日のレス" value={312} />);
    expect(page.getByText(/^[+−]/).elements()).toHaveLength(0);
  });
});
