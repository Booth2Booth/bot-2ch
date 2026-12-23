import { Button } from 'react-aria-components';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { Tooltip } from './index';
import '../_test/styles.css';

const renderTooltip = () =>
  render(
    <>
      <button type="button">前</button>
      <Tooltip content="説明">
        <Button>対象</Button>
      </Tooltip>
    </>,
  );

describe('Tooltip', () => {
  it('opens on keyboard focus, describes its trigger and closes on Escape', async () => {
    await renderTooltip();
    page.getByRole('button', { name: '前' }).element().focus();
    await userEvent.tab();
    await expect.element(page.getByRole('tooltip')).toHaveTextContent('説明');
    await expect.element(page.getByRole('button', { name: '対象' })).toHaveAccessibleDescription('説明');
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
  });

  it('opens on hover', async () => {
    await renderTooltip();
    // react-aria opens a hover tooltip only once the mouse has moved on the page.
    await userEvent.hover(page.getByRole('button', { name: '前' }));
    await userEvent.hover(page.getByRole('button', { name: '対象' }));
    await expect.element(page.getByRole('tooltip')).toHaveTextContent('説明');
  });
});
