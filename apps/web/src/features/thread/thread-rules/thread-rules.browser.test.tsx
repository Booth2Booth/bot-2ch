import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../../styles.css';
import { ThreadRules } from './index';

const LONG_LINK = { type: 'link', props: { domains: ['music.example', `${'long-name.'.repeat(12)}example.com`] } };
const RULES = [{ type: 'text', props: { text: `1レスに1曲。${'a'.repeat(280)}` } }, LONG_LINK, { type: 'any', rules: [LONG_LINK, { type: 'attachment', props: {} }] }] as const;

describe('ThreadRules', () => {
  it.each([320, 1280])('wraps the longest rules at %ipx', async (width) => {
    await page.viewport(width, 800);

    const { container } = await render(<ThreadRules rules={RULES} />);

    await expect.element(page.getByRole('term').first()).toHaveTextContent('ルール');
    expect([...container.querySelectorAll('dl, dd')].map((element) => element.scrollWidth - element.clientWidth)).toEqual([0, 0, 0, 0]);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  });
});
