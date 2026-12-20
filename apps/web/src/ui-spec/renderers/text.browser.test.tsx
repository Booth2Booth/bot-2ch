import type { PostNo } from '@bot-2ch/domain/model';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../styles.css';
import { UIPostProvider } from '../post-context';
import { TextRenderer } from './text';

const TestAnchor = ({ no, children }: { readonly no: PostNo; readonly children: ReactNode }) => (
  <a href={`#res-${String(no)}`} data-testid="reply-anchor">
    {children}
  </a>
);

describe('TextRenderer', () => {
  it('renders Markdown: a list', async () => {
    await render(<TextRenderer props={{ markdown: '- 9時 起床\n- 12時 昼食' }} />);

    await expect.element(page.getByRole('listitem').first()).toHaveTextContent('9時 起床');
    await expect.element(page.getByRole('listitem').nth(1)).toHaveTextContent('12時 昼食');
  });

  it('renders >>N with the post anchor of the surrounding post', async () => {
    await render(
      <UIPostProvider anchor={TestAnchor}>
        <TextRenderer props={{ markdown: '>>3 の続き' }} />
      </UIPostProvider>,
    );

    await expect.element(page.getByTestId('reply-anchor')).toHaveAttribute('href', '#res-3');
    await expect.element(page.getByTestId('reply-anchor')).toHaveTextContent('>>3');
  });

  it('shows >>N as text when no post anchor is provided', async () => {
    await render(<TextRenderer props={{ markdown: '>>3 の続き' }} />);

    await expect.element(page.getByText('>>3 の続き')).toBeVisible();
  });

  it('drops raw HTML like posts do', async () => {
    const screen = await render(<TextRenderer props={{ markdown: 'a <b>bold</b> <script>window.hacked = true</script> z' }} />);

    expect(screen.container.querySelector('b')).toBeNull();
    expect(screen.container.querySelector('script')).toBeNull();
    expect((window as { hacked?: boolean }).hacked).toBeUndefined();
  });
});
