// @vitest-environment jsdom
import type { PostNo } from '@bot-2ch/domain/model';
import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import { cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PostMarkdown } from '../../features/markdown/post-markdown';

// A throw outside every element (no ElementGuard around it), so only the fence's own ErrorBoundary can catch it.
vi.mock('../renderer-spec', () => ({
  toRendererSpec: (): never => {
    throw new Error('renderer spec failed');
  },
}));

afterEach(cleanup);

const Anchor = ({ children }: { readonly no: PostNo; readonly children: ReactNode }) => <span>{children}</span>;
const NO_ATTACHMENTS = [] as const;

describe('a ui fence that throws before its elements render', () => {
  it('shows the fence fallback inside the post, not the post fallback', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const stat = JSON.stringify(UI_KIND_BY_TYPE.Stat.example);
    const markdown = `**前の文**\n\n\`\`\`ui\n${stat}\n\`\`\``;

    const root = render(<PostMarkdown markdown={markdown} attachments={NO_ATTACHMENTS} anchor={Anchor} />).container;

    expect(root.textContent).toContain('この図は表示できませんでした');
    expect(root.querySelector('[role="note"]')?.textContent).toContain('この図は表示できませんでした');
    expect(root.querySelector('details pre code')?.textContent).toBe(stat);
    expect(root.querySelector('strong')?.textContent).toBe('前の文');
    expect(consoleError.mock.calls.filter(([tag]) => tag === '[ui-fence]')).toHaveLength(1);
    expect(consoleError.mock.calls.filter(([tag]) => tag === '[post-markdown]')).toHaveLength(0);
    consoleError.mockRestore();
  });
});
