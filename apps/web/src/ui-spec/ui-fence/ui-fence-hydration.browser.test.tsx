import type { PostNo } from '@bot-2ch/domain/model';
import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import type { BarChartProps } from '@bot-2ch/ui/bar-chart';
import type { ReactNode } from 'react';
import { type Root, hydrateRoot } from 'react-dom/client';
import { renderToReadableStream } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles.css';
import { PostMarkdown } from '../../features/markdown/post-markdown';

// The Bar renderer throws while `bar.fails` is set: on the server only, or on the server and again in the browser.
const bar = vi.hoisted(() => ({ fails: true }));

vi.mock('@bot-2ch/ui/bar-chart', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@bot-2ch/ui/bar-chart')>();
  const BarChart = (props: BarChartProps): ReactNode => {
    if (bar.fails) throw new Error('bar renderer failed');
    return <actual.BarChart {...props} />;
  };
  return { BarChart };
});

const Anchor = ({ children }: { readonly no: PostNo; readonly children: ReactNode }) => <span>{children}</span>;
const NO_ATTACHMENTS = [] as const;
const fenced = (spec: unknown): string => `\`\`\`ui\n${JSON.stringify(spec)}\n\`\`\``;
const MARKDOWN = `前の文\n\n${fenced(UI_KIND_BY_TYPE.Bar.example)}\n\n${fenced(UI_KIND_BY_TYPE.Line.example)}\n\n後の文`;
const post = <PostMarkdown markdown={MARKDOWN} attachments={NO_ATTACHMENTS} anchor={Anchor} />;

const streamHTML = async (node: ReactNode): Promise<string> => {
  const stream = await renderToReadableStream(node, { onError: () => undefined });
  await stream.allReady;
  return new Response(stream).text();
};

// The test renders the server HTML with react-dom/server in the same page as the client root, so React's dev build
// warns that two renderers share a context provider. A Worker and a browser never share one page.
const TWO_RENDERERS = 'Detected multiple renderers concurrently rendering the same context provider';

const messageOf = (value: unknown): unknown => (value instanceof Error ? value.message : value);

/** The first two arguments of each console.error call, without the two-renderers warning of this test setup. */
const logged = (calls: readonly (readonly unknown[])[]): readonly (readonly unknown[])[] =>
  calls.filter(([first]) => !(typeof first === 'string' && first.startsWith(TWO_RENDERERS))).map(([first, second]) => [first, messageOf(second)]);

/** React's report of an error a boundary caught (defaultOnCaughtError), then the fence's own log. */
const CAUGHT_IN_BROWSER = [
  [expect.stringContaining('%o'), 'bar renderer failed'],
  ['[ui-fence]', 'bar renderer failed'],
];

let mounted: readonly { readonly root: Root; readonly container: HTMLElement }[] = [];

/** Server-renders the post while the Bar throws, then hydrates it in the browser. */
const hydratePost = async (failsInBrowser: boolean, onRecoverableError: (error: unknown) => void): Promise<HTMLElement> => {
  bar.fails = true;
  const container = document.createElement('div');
  container.innerHTML = await streamHTML(post);
  document.body.appendChild(container);
  bar.fails = failsInBrowser;
  const root = hydrateRoot(container, post, { onRecoverableError });
  mounted = [...mounted, { root, container }];
  return container;
};

afterEach(() => {
  const closing = mounted;
  mounted = [];
  for (const { root, container } of closing) {
    root.unmount();
    container.remove();
  }
  vi.restoreAllMocks();
});

describe('a ui fence that threw on the server', () => {
  it('shows the server fallback again when it throws in the browser too, for that fence only', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onRecoverableError = vi.fn<(error: unknown) => void>();

    const container = await hydratePost(true, onRecoverableError);

    // The fallback is already in the server HTML: wait for the browser's retry to fail before reading the DOM.
    await expect.poll(() => logged(consoleError.mock.calls)).toEqual(CAUGHT_IN_BROWSER);
    await expect.element(page.getByRole('img', { name: '室温' })).toBeVisible();
    await expect.element(page.getByText('この図は表示できませんでした')).toBeVisible();
    expect(container.querySelectorAll('details pre code')).toHaveLength(1);
    expect(container.querySelector('details pre code')?.textContent).toBe(JSON.stringify(UI_KIND_BY_TYPE.Bar.example));
    expect(page.getByRole('img', { name: '勢い' }).query()).toBeNull();
    expect(container.textContent).toContain('前の文');
    expect(container.textContent).toContain('後の文');
    expect(onRecoverableError).not.toHaveBeenCalled();
  });

  it('draws the chart when the browser retry succeeds and reports the server error as recoverable', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onRecoverableError = vi.fn<(error: unknown) => void>();

    const container = await hydratePost(false, onRecoverableError);

    await expect.element(page.getByRole('img', { name: '勢い' })).toBeVisible();
    await expect.element(page.getByRole('img', { name: '室温' })).toBeVisible();
    expect(container.textContent).not.toContain('この図は表示できませんでした');
    expect(onRecoverableError).toHaveBeenCalledOnce();
    expect(logged(consoleError.mock.calls)).toEqual([]);
  });
});
