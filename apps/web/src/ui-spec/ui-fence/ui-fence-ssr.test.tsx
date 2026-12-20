import type { PostNo } from '@bot-2ch/domain/model';
import { summarizeUISource } from '@bot-2ch/domain/ui-spec/plain-text';
import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import type { ReactNode } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PostMarkdown } from '../../features/markdown/post-markdown';

// Every Bar in this file throws, as a renderer bug would. Node, no DOM, the streaming API TanStack Start's handler uses.
vi.mock('@bot-2ch/ui/bar-chart', () => ({
  BarChart: (): ReactNode => {
    throw new Error('bar renderer failed');
  },
}));

const Anchor = ({ children }: { readonly no: PostNo; readonly children: ReactNode }) => <span>{children}</span>;
const NO_ATTACHMENTS = [] as const;
const fenced = (spec: unknown): string => `\`\`\`ui\n${JSON.stringify(spec)}\n\`\`\``;

/** React's escaping of text content. */
const escapeText = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;');

const streamHTML = async (node: ReactNode, onError: (error: unknown) => void): Promise<string> => {
  const stream = await renderToReadableStream(node, { onError });
  await stream.allReady;
  return new Response(stream).text();
};

describe('a ui fence whose renderer throws on the server', () => {
  it('streams the fallback of that fence only and keeps the prose and the other fence', async () => {
    const onError = vi.fn<(error: unknown) => void>();
    const bar = JSON.stringify(UI_KIND_BY_TYPE.Bar.example);
    const markdown = `前の文\n\n${fenced(UI_KIND_BY_TYPE.Bar.example)}\n\n${fenced(UI_KIND_BY_TYPE.Line.example)}\n\n後の文`;

    const html = await streamHTML(<PostMarkdown markdown={markdown} attachments={NO_ATTACHMENTS} anchor={Anchor} />, onError);

    expect(html).toContain('<svg');
    expect(html).toContain('この図は表示できませんでした');
    expect(html).toContain(escapeText(summarizeUISource(bar)));
    expect(html).toContain('元の spec を見る');
    expect(html).toContain(`<code`);
    expect(html).toContain(escapeText(bar));
    expect(html).toMatch(/前の文[\s\S]*後の文/);
    expect(onError).toHaveBeenCalledOnce();
  });
});
