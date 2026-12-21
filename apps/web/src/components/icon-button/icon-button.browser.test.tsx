import { describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../styles.css';
import { ShareIcon } from '../icon';
import { IconButton } from './index';

const Before = () => <button type="button">前</button>;

describe('IconButton', () => {
  it('is named by its label and shows only the icon', async () => {
    await render(
      <IconButton label="共有">
        <ShareIcon />
      </IconButton>,
    );

    const button = page.getByRole('button', { name: '共有', exact: true });
    await expect.element(button).toBeVisible();
    expect(button.element().textContent).toBe('');
    expect(button.element().querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
  });

  it('has a square hit area of at least 44 px (WCAG 2.5.5)', async () => {
    await render(
      <IconButton label="共有">
        <ShareIcon />
      </IconButton>,
    );

    const rect = page.getByRole('button', { name: '共有' }).element().getBoundingClientRect();
    expect(rect.width).toBeGreaterThanOrEqual(44);
    expect(rect.height).toBe(rect.width);
  });

  it('says its label in a tooltip on keyboard focus, and hides it on Escape', async () => {
    await render(
      <>
        <Before />
        <IconButton label="公開URLをコピー">
          <ShareIcon />
        </IconButton>
      </>,
    );
    page.getByRole('button', { name: '前' }).element().focus();

    await userEvent.tab();

    await expect.element(page.getByRole('button', { name: '公開URLをコピー' })).toHaveFocus();
    await expect.element(page.getByRole('tooltip')).toHaveTextContent('公開URLをコピー');
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
  });

  it('says its label in a tooltip on hover', async () => {
    await render(
      <>
        <Before />
        <IconButton label="外部に公開">
          <ShareIcon />
        </IconButton>
      </>,
    );
    // react-aria opens a hover tooltip once the pointer is the input in use: the mouse has moved on the page first.
    await userEvent.hover(page.getByRole('button', { name: '前' }));

    await userEvent.hover(page.getByRole('button', { name: '外部に公開' }));

    await expect.element(page.getByRole('tooltip')).toHaveTextContent('外部に公開');
  });

  it('stays focusable and named while pending, drawn dimmed with the progress cursor', async () => {
    await render(
      <IconButton label="外部に公開" isPending>
        <ShareIcon />
      </IconButton>,
    );

    const button = page.getByRole('button', { name: '外部に公開' });
    await expect.element(button).toHaveAttribute('data-pending', 'true');
    button.element().focus();
    await expect.element(button).toHaveFocus();
    expect(getComputedStyle(button.element()).cursor).toBe('progress');
  });
});
