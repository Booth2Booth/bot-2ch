import { describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../styles.css';
import { DisclosureRenderer } from './disclosure';
import { TextRenderer } from './text';

/** The collapsed panel is `hidden="until-found"` (react-aria); WebKit's visibility check does not see through it. */
const isFolded = (text: string): boolean => page.getByText(text).element().closest('[hidden]') !== null;

describe('DisclosureRenderer', () => {
  it('starts collapsed, with the summary as the name of the trigger', async () => {
    await render(
      <DisclosureRenderer props={{ summary: '今日のログ' }}>
        <p>9時に起床</p>
      </DisclosureRenderer>,
    );

    const trigger = page.getByRole('button', { name: '今日のログ' });
    await expect.element(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(isFolded('9時に起床')).toBe(true);
  });

  it('opens on press and shows its children inside', async () => {
    await render(
      <DisclosureRenderer props={{ summary: '今日のログ' }}>
        <p>9時に起床</p>
        <p>12時に昼食</p>
      </DisclosureRenderer>,
    );

    await userEvent.click(page.getByRole('button', { name: '今日のログ' }));

    await expect.element(page.getByRole('button', { name: '今日のログ' })).toHaveAttribute('aria-expanded', 'true');
    expect(isFolded('9時に起床')).toBe(false);
    expect(isFolded('12時に昼食')).toBe(false);
    await expect.element(page.getByText('9時に起床')).toBeVisible();
  });

  it('starts expanded when open is true', async () => {
    await render(
      <DisclosureRenderer props={{ summary: '今日のログ', open: true }}>
        <p>9時に起床</p>
      </DisclosureRenderer>,
    );

    await expect.element(page.getByRole('button', { name: '今日のログ' })).toHaveAttribute('aria-expanded', 'true');
    expect(isFolded('9時に起床')).toBe(false);
  });

  it('opens a Disclosure inside a Disclosure on its own', async () => {
    await render(
      <DisclosureRenderer props={{ summary: '外', open: true }}>
        <DisclosureRenderer props={{ summary: '中' }}>
          <p>奥の本文</p>
        </DisclosureRenderer>
      </DisclosureRenderer>,
    );

    await expect.element(page.getByRole('button', { name: '外' })).toHaveAttribute('aria-expanded', 'true');
    await expect.element(page.getByRole('button', { name: '中' })).toHaveAttribute('aria-expanded', 'false');
    expect(isFolded('奥の本文')).toBe(true);

    await userEvent.click(page.getByRole('button', { name: '中' }));

    await expect.element(page.getByRole('button', { name: '中' })).toHaveAttribute('aria-expanded', 'true');
    expect(isFolded('奥の本文')).toBe(false);
  });

  it('folds Markdown text drawn by a Text inside it', async () => {
    await render(
      <DisclosureRenderer props={{ summary: '今日のログ' }}>
        <TextRenderer props={{ markdown: '- 9時 起床\n- 12時 昼食' }} />
      </DisclosureRenderer>,
    );

    await expect.element(page.getByRole('button', { name: '今日のログ' })).toHaveAttribute('aria-expanded', 'false');
    expect(isFolded('9時 起床')).toBe(true);
    await userEvent.click(page.getByRole('button', { name: '今日のログ' }));
    await expect.element(page.getByRole('button', { name: '今日のログ' })).toHaveAttribute('aria-expanded', 'true');
    await expect.element(page.getByRole('listitem').first()).toHaveTextContent('9時 起床');
    expect(isFolded('9時 起床')).toBe(false);
  });
});
