import { cpuTime } from '@bot-2ch/domain/cpu-time.fixture';
import type { PostNo } from '@bot-2ch/domain/model';
import { defaultHandlers } from 'mdast-util-to-hast';
import type { ReactNode } from 'react';
import { renderToReadableStream, renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PostMarkdown } from './index';

// Node, no DOM, the streaming API TanStack Start's handler uses: React runs no error boundaries here, only Suspense.
const NO_ATTACHMENTS = [] as const;
const RENDER_MS = 5000;

const PlainAnchor = ({ children }: { readonly children: ReactNode }): ReactNode => <span>{children}</span>;

const FailingAnchor = ({ no, children }: { readonly no: PostNo; readonly children: ReactNode }): ReactNode => {
  if (no === 1) throw new Error('anchor failed');
  return <span>{children}</span>;
};

const streamHTML = async (node: ReactNode, onError: (error: unknown) => void): Promise<string> => {
  const stream = await renderToReadableStream(node, { onError });
  await stream.allReady;
  return new Response(stream).text();
};

describe('PostMarkdown on the server', () => {
  // CPU time, not the clock. What keeps it linear: remarkLinearBrackets, remarkLinearConstructs and patches/.
  it.each([
    ['an unclosed bracket before many words', `[${'a '.repeat(60_000)}`],
    ['an unclosed bracket before many escapes', `[${'\\a'.repeat(60_000)}`],
    ['many closing brackets', 'a]'.repeat(60_000)],
    ['many instructions', `a ${'<?x '.repeat(30_000)}`],
    ['many declarations', `a ${'<!x '.repeat(30_000)}`],
    ['many link titles', '[a](b (c '.repeat(13_000)],
    ['images inside each other', `${'!['.repeat(10_000)}x${'](b)'.repeat(10_000)}`],
    ['many headings', 'a\n===\n'.repeat(20_000)],
    ['many quotes', '> a\n\n'.repeat(20_000)],
    ['many quotes in a list', '- > a\n'.repeat(16_000)],
    ['many lists in a list', '- - - a\n'.repeat(14_000)],
    ['many empty items', '- -\n'.repeat(20_000)],
    ['many items', '* a\n'.repeat(40_000)],
    ['many items in items', '* * a\n'.repeat(35_000)],
    ['a quote with a marker at every other line', '> a\nb\n'.repeat(35_000)],
    ['a quote with one marker', `> ${'a\n'.repeat(40_000)}`],
    ['an item of many lines', `- ${'a\n'.repeat(40_000)}`],
    ['many footnotes', '[^a]: b\n\n\n\t'.repeat(3000)],
    ['many footnotes before blank lines', `${'[^a]: b\n\n\n\t'.repeat(2000)}${'\n'.repeat(60_000)}`],
  ])('renders %s in linear time', (_name, markdown) => {
    const spent = cpuTime(() => renderToString(<PostMarkdown markdown={markdown} attachments={NO_ATTACHMENTS} anchor={PlainAnchor} />));

    expect(spent).toBeLessThan(RENDER_MS);
  });

  it('makes list items without going through their list for each', () => {
    const listItem = vi.spyOn(defaultHandlers, 'listItem');

    renderToString(<PostMarkdown markdown={'- a\n- b'} attachments={NO_ATTACHMENTS} anchor={PlainAnchor} />);

    expect(listItem.mock.calls.map(([, , list]) => list)).toEqual([
      { type: 'list', spread: false, children: [] },
      { type: 'list', spread: false, children: [] },
    ]);
    listItem.mockRestore();
  });

  it.each([true, false])('ends a bare URL before Japanese punctuation (ui fences: %s)', (allowUIFences) => {
    const html = renderToString(
      <PostMarkdown markdown="「https://e.test/a」と https://e.test/b（**期限**: 12-30）、[x https://e.test/c。" attachments={NO_ATTACHMENTS} anchor={PlainAnchor} allowUIFences={allowUIFences} />,
    );

    expect(Array.from(html.matchAll(/href="([^"]*)"[^>]*>([^<]*)</g), ([, href, text]) => [href, text])).toEqual([
      ['https://e.test/a', 'https://e.test/a'],
      ['https://e.test/b', 'https://e.test/b'],
      ['https://e.test/c', 'https://e.test/c'],
    ]);
    expect(html).toContain('</a>（<strong>期限</strong>: 12-30）、[x ');
  });

  it('falls back to the source text of a post that throws and keeps the other posts', async () => {
    const onError = vi.fn<(error: unknown) => void>();

    const html = await streamHTML(
      <>
        <PostMarkdown markdown="壊れるレス >>1" attachments={NO_ATTACHMENTS} anchor={FailingAnchor} />
        <PostMarkdown markdown="**ふつうのレス**" attachments={NO_ATTACHMENTS} anchor={FailingAnchor} />
      </>,
      onError,
    );

    expect(html).toContain('<strong>ふつうのレス</strong>');
    expect(html).toContain('壊れるレス &gt;&gt;1');
    expect(onError).toHaveBeenCalledOnce();
  });
});
