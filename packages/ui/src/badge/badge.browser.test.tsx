import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { Panel } from '../panel';
import { Badge } from './index';
import { tokenColor } from '../_test/token-color';
import '../_test/styles.css';

describe('Badge', () => {
  it('shows a short label as written, on one line', async () => {
    await render(<Badge>pH 7.2 mW</Badge>);
    const badge = page.getByText('pH 7.2 mW', { exact: true });
    await expect.element(badge).toBeVisible();
    expect(getComputedStyle(badge.element()).textTransform).toBe('none');
    expect(badge.element().getBoundingClientRect().height).toBeLessThan(24);
  });

  it('wraps a label wider than its parent, and hides none of it', async () => {
    const label = 'W'.repeat(40);
    await render(
      // oxlint-disable-next-line react/forbid-dom-props -- the test fixes the width the label has to fit
      <div style={{ width: 120 }}>
        <Badge>{label}</Badge>
      </div>,
    );
    const element = page.getByText(label, { exact: true }).element();
    expect(element.getBoundingClientRect().width).toBeLessThanOrEqual(120);
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
  });

  it.each([
    [undefined, '--colors-bg-muted'],
    ['neutral', '--colors-bg-muted'],
    ['accent', '--colors-accent-muted'],
    ['ok', '--colors-state-on-subtle'],
    ['danger', '--colors-danger-subtle'],
  ] as const)('grounds the tone %s in %s', async (tone, token) => {
    await render(<Badge tone={tone}>状態</Badge>);
    expect(getComputedStyle(page.getByText('状態').element()).backgroundColor).toBe(tokenColor(token));
  });

  it('stays as wide as its label inside a Panel', async () => {
    await render(
      <Panel title="枠">
        <Badge>短い</Badge>
      </Panel>,
    );
    expect(page.getByText('短い').element().getBoundingClientRect().width).toBeLessThan(80);
  });
});
