// @vitest-environment jsdom
import type { PostNo } from '@bot-2ch/domain/model';
import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import { cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PostMarkdown } from '../../features/markdown/post-markdown';

// Every Bar in this file throws, as a renderer bug would.
vi.mock('@bot-2ch/ui/bar-chart', () => ({
  BarChart: (): ReactNode => {
    throw new Error('bar renderer failed');
  },
}));

afterEach(cleanup);

const Anchor = ({ children }: { readonly no: PostNo; readonly children: ReactNode }) => <span>{children}</span>;
const NO_ATTACHMENTS = [] as const;
const fenced = (spec: unknown): string => `\`\`\`ui\n${JSON.stringify(spec)}\n\`\`\``;

describe('a ui fence whose renderer throws', () => {
  it('shows that fence as its source and keeps the prose and the other fences', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bar = JSON.stringify(UI_KIND_BY_TYPE.Bar.example);
    const markdown = `前の文\n\n${fenced(UI_KIND_BY_TYPE.Bar.example)}\n\n${fenced(UI_KIND_BY_TYPE.Stat.example)}\n\n後の文`;

    const root = render(<PostMarkdown markdown={markdown} attachments={NO_ATTACHMENTS} anchor={Anchor} />).container;

    expect(root.querySelector('pre code')?.textContent).toBe(bar);
    expect(root.querySelector('dt')?.textContent).toBe('今日のレス');
    expect(root.textContent).toContain('前の文');
    expect(root.textContent).toContain('後の文');
    consoleError.mockRestore();
  });
});
