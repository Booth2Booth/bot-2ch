import type { PostNo } from '@bot-2ch/domain/model';
import type { UISpec } from '@bot-2ch/domain/ui-spec/ui-spec';
import { UI_KIND_BY_TYPE, type UIType } from '@bot-2ch/domain/ui-spec/ui-kinds';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../styles.css';
import { PostMarkdown } from '../../features/markdown/post-markdown';
import { UIFence } from './index';

const TestAnchor = ({ no, children }: { readonly no: PostNo; readonly children: ReactNode }) => (
  <a href={`#res-${String(no)}`} data-testid="reply-anchor">
    {children}
  </a>
);

const NO_ATTACHMENTS = [] as const;

const fenced = (spec: UISpec | string): string => `\`\`\`ui\n${typeof spec === 'string' ? spec : JSON.stringify(spec)}\n\`\`\``;

const renderPost = (markdown: string) => render(<PostMarkdown markdown={markdown} attachments={NO_ATTACHMENTS} anchor={TestAnchor} />);

/** What each kind's example shows once drawn (test data per kind, not a branch in the renderer). */
const DRAWN: { readonly [T in UIType]: () => Promise<void> } = {
  Line: async () => {
    await expect.element(page.getByRole('img', { name: '室温' })).toBeVisible();
  },
  Bar: async () => {
    await expect.element(page.getByRole('img', { name: '勢い' })).toBeVisible();
  },
  Timeline: async () => {
    await expect.element(page.getByRole('img', { name: '在宅' })).toBeVisible();
  },
  Stat: async () => {
    await expect.element(page.getByText('今日のレス')).toBeVisible();
  },
  Group: async () => {
    await expect.element(page.getByText('今日のレス')).toBeVisible();
    await expect.element(page.getByText('今週のレス')).toBeVisible();
  },
  Disclosure: async () => {
    await userEvent.click(page.getByRole('button', { name: '今日のログ' }));
    await expect.element(page.getByText('9時に起床。')).toBeVisible();
  },
  Text: async () => {
    await expect.element(page.getByText('9時に起床。')).toBeVisible();
  },
  Badge: async () => {
    await expect.element(page.getByText('稼働中')).toBeVisible();
  },
  Callout: async () => {
    await expect.element(page.getByRole('note', { name: '注意 メンテナンス' })).toBeVisible();
    await expect.element(page.getByText('22時から30分止まります。')).toBeVisible();
  },
  Table: async () => {
    await expect.element(page.getByRole('table', { name: '当番' })).toBeVisible();
    await expect.element(page.getByRole('cell', { name: '12' })).toBeVisible();
  },
  Progress: async () => {
    await expect.element(page.getByRole('progressbar', { name: '移行' })).toHaveAttribute('aria-valuetext', '312/400件 (78%)');
  },
  Panel: async () => {
    await expect.element(page.getByRole('group', { name: 'サーバー' })).toHaveTextContent('サーバー稼働中CPU41%');
    await expect.element(page.getByText('CPU')).toBeVisible();
  },
  Tabs: async () => {
    await expect.element(page.getByRole('tabpanel', { name: '今日' })).toHaveTextContent('レス312件');
    await userEvent.click(page.getByRole('tab', { name: '今週' }));
    await expect.element(page.getByRole('tabpanel', { name: '今週' })).toHaveTextContent('レス1840件');
  },
  Pie: async () => {
    await expect.element(page.getByRole('img', { name: '板の割合' })).toBeVisible();
    await expect.element(page.getByText('1 雑談 61.9%')).toBeVisible();
  },
  StackedBar: async () => {
    await expect.element(page.getByRole('img', { name: '板別の投稿' })).toBeVisible();
  },
  Scatter: async () => {
    await expect.element(page.getByRole('img', { name: '気温と売上' })).toBeVisible();
  },
  Heatmap: async () => {
    await expect.element(page.getByRole('img', { name: '時間帯' })).toBeVisible();
  },
  Curve: async () => {
    await expect.element(page.getByRole('img', { name: '学習曲線' })).toBeVisible();
    await expect.element(page.getByRole('list', { name: '凡例' })).toHaveTextContent('学習検証');
  },
  BoxPlot: async () => {
    await expect.element(page.getByRole('img', { name: '追加した行数' })).toBeVisible();
    await userEvent.click(page.getByText('値を表で見る'));
    await expect.element(page.getByRole('cell', { name: '2100, 3400' })).toBeVisible();
  },
  Interval: async () => {
    await expect.element(page.getByRole('img', { name: '効果の大きさ' })).toBeVisible();
    await expect.element(page.getByRole('list', { name: '凡例' })).toHaveTextContent('基準 1');
  },
  Sequence: async () => {
    await expect.element(page.getByRole('img', { name: '投稿' })).toBeVisible();
    await userEvent.click(page.getByText('値を表で見る'));
    await expect.element(page.getByRole('cell', { name: '本文を検証' })).toBeVisible();
  },
  Diagram: async () => {
    await expect.element(page.getByRole('img', { name: '構成' })).toBeVisible();
    expect(page.getByRole('region', { name: '構成' }).element().textContent).toContain('Cloudflare');
  },
  ER: async () => {
    await expect.element(page.getByRole('img', { name: '板' })).toBeVisible();
    await expect.element(page.getByText('thread_id', { exact: true }).first()).toBeVisible();
    await expect.element(page.getByText('0..*', { exact: true })).toBeVisible();
  },
  Grid: async () => {
    await expect.element(page.getByText('今日のレス')).toBeVisible();
    await expect.element(page.getByText('今週のレス')).toBeVisible();
  },
};

describe('ui fences in a post', () => {
  it.each(Object.values(UI_KIND_BY_TYPE).map((kind) => [kind.type, kind] as const))('draws the %s example instead of its JSON', async (type, kind) => {
    const screen = await renderPost(fenced(kind.example));

    await DRAWN[type]();
    expect(screen.container.querySelector('pre')).toBeNull();
    expect(screen.container.textContent).not.toContain('"elements"');
  });

  it('keeps the text before and after the fence', async () => {
    await renderPost(`前の文\n\n${fenced(UI_KIND_BY_TYPE.Bar.example)}\n\n後の文`);

    await expect.element(page.getByText('前の文')).toBeVisible();
    await expect.element(page.getByRole('img', { name: '勢い' })).toBeVisible();
    await expect.element(page.getByText('後の文')).toBeVisible();
  });

  it('shows a broken spec as its JSON in a code block', async () => {
    const broken = '{"root":"a","elements":{"a":{"type":"Nope","props":{}}}}';
    const screen = await renderPost(fenced(broken));

    await expect.element(page.getByText('この図は表示できませんでした')).toBeVisible();
    await expect.element(page.getByText('表示できない spec')).toBeVisible();
    expect(screen.container.querySelector('details:not([open]) pre code')?.textContent).toBe(broken);
    expect(screen.container.querySelector('svg')).toBeNull();
  });

  it('opens the JSON of a spec it cannot draw from its summary', async () => {
    const broken = '{"root":"a","elements":{"a":{"type":"Nope","props":{}}}}';
    await renderPost(fenced(broken));

    await userEvent.click(page.getByText('元の spec を見る'));
    await expect.element(page.getByText(broken)).toBeVisible();
  });

  it('shows a ui fence inside a quote as code', async () => {
    const screen = await renderPost(`> ${fenced(UI_KIND_BY_TYPE.Stat.example).replaceAll('\n', '\n> ')}`);

    expect(screen.container.querySelector('blockquote pre code')?.textContent).toContain('"Stat"');
  });

  it('renders >>N inside a Text with the anchor of the post', async () => {
    await renderPost(fenced({ root: 't', elements: { t: { type: 'Text', props: { markdown: '>>3 の続き' } } } }));

    await expect.element(page.getByTestId('reply-anchor')).toHaveAttribute('href', '#res-3');
  });

  it('does not draw a ui fence nested in a Text', async () => {
    const inner = fenced(UI_KIND_BY_TYPE.Stat.example);
    const screen = await renderPost(fenced({ root: 't', elements: { t: { type: 'Text', props: { markdown: inner } } } }));

    expect(screen.container.querySelector('pre code')?.textContent).toContain('"Stat"');
    expect(screen.container.querySelector('dl')).toBeNull();
  });

  it('lays a row Group out side by side on a wide container and stacked on a narrow one', async () => {
    const screen = await renderPost(fenced(UI_KIND_BY_TYPE.Group.example));
    const top = (text: string): number => page.getByText(text).element().getBoundingClientRect().top;

    await expect.element(page.getByText('今週のレス')).toBeVisible();
    expect(top('今日のレス')).toBe(top('今週のレス'));

    await page.viewport(320, 800);
    await expect.poll(() => top('今週のレス')).toBeGreaterThan(top('今日のレス'));
    await page.viewport(1280, 800);
    await screen.unmount();
  });
});

describe('a Grid', () => {
  const grid = (columns: number): string => {
    const ids = ['a', 'b', 'c', 'd'];
    const tiles = Object.fromEntries(ids.map((id) => [id, { type: 'Stat', props: { label: id, value: 1 } }]));
    return JSON.stringify({ root: 'g', elements: { g: { type: 'Grid', props: { columns }, children: ids }, ...tiles } });
  };
  const columnsShown = (): number => new Set(['a', 'b', 'c', 'd'].map((label) => page.getByText(label, { exact: true }).element().getBoundingClientRect().left)).size;

  it.each([
    [2, 2],
    [3, 3],
    [4, 4],
  ])('of %d columns shows %d on a wide container, 2 on a medium one and 1 on a phone', async (columns, wide) => {
    await render(<UIFence spec={grid(columns)} />);
    await expect.poll(columnsShown).toBe(wide);
    await page.viewport(560, 800);
    await expect.poll(columnsShown).toBe(2);
    await page.viewport(375, 800);
    await expect.poll(columnsShown).toBe(1);
    await page.viewport(1280, 800);
  });
});

describe('Tabs in a fence', () => {
  it('keeps two tabs with the same label apart', async () => {
    const stat = (label: string) => ({ type: 'Stat', props: { label, value: 1 } });
    await render(<UIFence spec={JSON.stringify({ root: 't', elements: { t: { type: 'Tabs', props: { labels: ['同じ', '同じ'] }, children: ['a', 'b'] }, a: stat('一つ目'), b: stat('二つ目') } })} />);
    await expect.element(page.getByText('一つ目')).toBeVisible();
    await userEvent.click(page.getByRole('tab', { name: '同じ' }).nth(1));
    await expect.element(page.getByText('二つ目')).toBeVisible();
    expect(page.getByText('一つ目').query()).toBeNull();
  });
});

describe('UIFence', () => {
  it('draws a valid spec by itself', async () => {
    await render(<UIFence spec={JSON.stringify(UI_KIND_BY_TYPE.Stat.example)} />);

    await expect.element(page.getByText('今日のレス')).toBeVisible();
  });

  it('shows invalid JSON as it was written', async () => {
    const screen = await render(<UIFence spec="{not json" />);

    expect(screen.container.querySelector('pre code')?.textContent).toBe('{not json');
  });
});
