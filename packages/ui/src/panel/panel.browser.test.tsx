import { expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { Panel } from './index';
import '../_test/styles.css';

it('groups its children under its title', async () => {
  await render(
    <Panel title="サーバー">
      <p>稼働中</p>
    </Panel>,
  );
  await expect.element(page.getByRole('group', { name: 'サーバー' })).toHaveTextContent('サーバー稼働中');
  await expect.element(page.getByText('サーバー', { exact: true })).toBeVisible();
});
