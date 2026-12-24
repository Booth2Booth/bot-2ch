import '@fontsource/line-seed-jp/400.css';
import type { PostNo } from '@bot-2ch/domain/model';
import type { UIType } from '@bot-2ch/domain/ui-spec/ui-kinds';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../styles.css';
import { BareLayout } from '../../components/bare-layout';
import { PostMarkdown } from '../../features/markdown/post-markdown';

// Chart text inherits the layout's font stack, led by LINE Seed JP, which is wider than the fallbacks other tests measure.
const FAMILY = 'LINE Seed JP';
const TITLE = '図';

const TestAnchor = ({ no }: { readonly no: PostNo; readonly children: ReactNode }) => <a href={`#res-${String(no)}`}>{no}</a>;

/** The wide numbers of a case (`low` to `high`), and the name written beside them; `y` gives a plot other numbers up. */
type Case = { readonly low: number; readonly high: number; readonly name: string; readonly y?: { readonly low: number; readonly high: number } };

const CASES: readonly (readonly [string, Case])[] = [
  ['0 to 120,000', { low: 0, high: 120_000, name: '値' }],
  ['-80,000 to 0', { low: -80_000, high: 0, name: '値' }],
  ['-45,000 to 45,000', { low: -45_000, high: 45_000, name: '値' }],
  ['0 to 500,000', { low: 0, high: 500_000, name: '値' }],
  ['-200,000 to 200,000', { low: -200_000, high: 200_000, name: '値' }],
  ['a name with ℃', { low: 0, high: 120_000, name: '気温 ℃ 平均の変化量' }],
  ['a name of stars', { low: 0, high: 120_000, name: '★★★★★ レビュー' }],
];

/** Long negative y labels (-252.5K) over long positive x ones need the widest margins on both sides. */
const PLOT_CASES: readonly (readonly [string, Case])[] = [...CASES, ['y of -252.5K with x to 800,000', { low: 0, high: 800_000, name: '値', y: { low: -252_500, high: -250_000 } }]];

const between = ({ low, high }: Pick<Case, 'low' | 'high'>, share: number): number => low + (high - low) * share;
const SHARES = [0, 0.25, 0.5, 0.75, 1];

const plotPoints = (one: Case) => SHARES.map((share) => ({ x: between(one, share), y: between(one.y ?? one, share) }));

const PROPS = {
  Scatter: (one: Case) => ({ x: { label: one.name }, y: { label: one.name }, series: [{ name: one.name, points: plotPoints(one) }] }),
  Curve: (one: Case) => ({ x: { label: one.name }, y: { label: one.name }, series: [{ name: one.name, points: plotPoints(one) }] }),
  BoxPlot: (one: Case) => ({
    unit: '件',
    boxes: [one.name, '全体'].map((label) => ({ label, min: one.low, q1: between(one, 0.25), median: between(one, 0.5), q3: between(one, 0.75), max: one.high })),
  }),
  Interval: (one: Case) => ({ unit: '件', rows: [one.name, '全体'].map((label) => ({ label, value: between(one, 0.5), low: one.low, high: one.high })) }),
  Sequence: (one: Case) => ({
    participants: [
      { id: 'a', label: one.name },
      { id: 'b', label: `${one.name} ${String(one.high)}` },
    ],
    steps: [
      { kind: 'message', from: 'a', to: 'b', label: `${String(one.low)} × ${String(one.high)} ± 5% @${one.name}` },
      { kind: 'message', from: 'b', to: 'b', label: `${one.name}（${String(one.high)}）` },
      { kind: 'note', over: ['a', 'b'], text: `${one.name}、${String(one.low)}°〜${String(one.high)}° #1 WWW` },
    ],
  }),
  Diagram: (one: Case) => ({
    nodes: [
      { id: 'a', label: `${one.name} ${String(one.high)}`, group: 'g' },
      { id: 'b', label: `${String(one.low)} × ${String(one.high)} ± 5% @${one.name}`, shape: 'decision', group: 'g' },
      { id: 'c', label: `${one.name}、${String(one.low)}°〜${String(one.high)}° #1 WWW`, shape: 'database' },
    ],
    groups: [{ id: 'g', label: `${one.name}（${String(one.high)}）` }],
    edges: [
      { from: 'a', to: 'b', label: `${one.name}（${String(one.high)}）` },
      { from: 'b', to: 'c', label: `${String(one.low)} × ${String(one.high)} WWW` },
    ],
  }),
  ER: (one: Case) => ({
    entities: [
      {
        id: 'a',
        label: `${one.name} ${String(one.high)}`,
        columns: [
          { name: `${one.name}（${String(one.high)}）`, type: `${String(one.low)} × ${String(one.high)}`, key: 'both' },
          { name: `${one.name} WWW @% ±`, type: 'text' },
        ],
      },
      { id: 'b', label: one.name, columns: [{ name: `${String(one.low)}°〜${String(one.high)}° #1`, type: one.name, key: 'foreign' }] },
    ],
    relations: [
      { from: 'a', to: 'b', fromCount: 'one', toCount: 'zeroOrMore', label: `${one.name}（${String(one.high)}）` },
      { from: 'b', to: 'a', fromCount: 'oneOrMore', toCount: 'zeroOrOne', label: `${String(one.low)} WWW` },
      { from: 'b', to: 'b', fromCount: 'zeroOrOne', toCount: 'zeroOrMore', label: one.name },
    ],
  }),
} satisfies Partial<Record<UIType, (one: Case) => object>>;

const fenced = (type: string, props: object): string => `\`\`\`ui\n${JSON.stringify({ root: 'chart', elements: { chart: { type, props: { title: TITLE, ...props } } } })}\n\`\`\``;

const textsOf = (svg: SVGSVGElement) => [...svg.querySelectorAll('text')].map((text) => ({ text: text.textContent ?? '', box: text.getBBox() }));

/** Texts of `svg` that reach outside its viewBox by more than half a unit. */
const textsOutside = (svg: SVGSVGElement): readonly string[] => {
  const { x, y, width, height } = svg.viewBox.baseVal;
  return textsOf(svg).flatMap(({ text, box }) => (box.x >= x - 0.5 && box.y >= y - 0.5 && box.x + box.width <= x + width + 0.5 && box.y + box.height <= y + height + 0.5 ? [] : [text]));
};

/** Names of diagram nodes that reach outside their own shape by more than half a unit. */
const textsOutsideNodes = (svg: SVGSVGElement): readonly string[] =>
  [...svg.querySelectorAll<SVGGElement>('g[data-shape]')].flatMap((node) => {
    const shapes = [...node.querySelectorAll<SVGGraphicsElement>('rect, path, polygon, ellipse, circle')].map((shape) => shape.getBBox());
    const left = Math.min(...shapes.map(({ x }) => x));
    const right = Math.max(...shapes.map(({ x, width }) => x + width));
    return [...node.querySelectorAll('text')].flatMap((text) => {
      const { x, width } = text.getBBox();
      return x >= left - 0.5 && x + width <= right + 0.5 ? [] : [text.textContent ?? ''];
    });
  });

/** Pairs of texts of `svg` that touch each other. */
const overlappingTexts = (svg: SVGSVGElement): readonly string[] => {
  const boxes = textsOf(svg);
  return boxes.flatMap(({ text, box }, index) =>
    boxes
      .slice(index + 1)
      .filter(({ box: other }) => box.x < other.x + other.width && other.x < box.x + box.width && box.y < other.y + other.height && other.y < box.y + box.height)
      .map((other) => `${text} | ${other.text}`),
  );
};

/** The drawn chart, once the slices of the app font that its text needs are in use. */
const chartInAppFont = async (): Promise<SVGSVGElement> => {
  await expect.element(page.getByRole('img', { name: TITLE })).toBeVisible();
  const svg = page.getByRole('img', { name: TITLE }).element();
  if (!(svg instanceof SVGSVGElement)) throw new Error('not an <svg>');
  const faces = await document.fonts.load(`400 12px "${FAMILY}"`, svg.textContent ?? '');
  expect(faces.length).toBeGreaterThan(0);
  expect(faces.map((face) => face.status)).toEqual(faces.map(() => 'loaded'));
  const texts = [...svg.querySelectorAll('text')];
  expect(texts.length).toBeGreaterThan(0);
  expect(getComputedStyle(texts[0] ?? svg).fontFamily).toContain(FAMILY);
  return svg;
};

const CHARTS = Object.entries(PROPS).map(([type, propsOf]) => [type, propsOf, type === 'Scatter' || type === 'Curve' ? PLOT_CASES : CASES] as const);

describe.each(CHARTS)('%s text in the app font', (type, propsOf, cases) => {
  it.each(cases)('stays apart and inside the drawing for %s', async (_case, one) => {
    await page.viewport(390, 800);
    await render(
      <BareLayout>
        {/* oxlint-disable-next-line react/forbid-dom-props -- the test fixes the content width of a phone */}
        <div style={{ width: 358 }}>
          <PostMarkdown markdown={fenced(type, propsOf(one))} attachments={[]} anchor={TestAnchor} />
        </div>
      </BareLayout>,
    );

    const svg = await chartInAppFont();

    expect(overlappingTexts(svg)).toEqual([]);
    expect(textsOutside(svg)).toEqual([]);
    expect(textsOutsideNodes(svg)).toEqual([]);
  });
});
