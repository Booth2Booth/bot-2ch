import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../../styles.css';
import { ThreadRule } from './index';

const RULE = { text: `1レスに1曲。${'a'.repeat(280)}`, urlDomains: ['soundcloud.com', `${'long-name.'.repeat(12)}example.com`] };

describe('ThreadRule', () => {
  it.each([320, 1280])('wraps the longest rule and hosts at %ipx', async (width) => {
    await page.viewport(width, 800);

    const { container } = await render(<ThreadRule rule={RULE} />);

    await expect.element(page.getByRole('term').first()).toHaveTextContent('ルール');
    expect([...container.querySelectorAll('dl, dd')].map((element) => element.scrollWidth - element.clientWidth)).toEqual([0, 0, 0]);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  });
});
