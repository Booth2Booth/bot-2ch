import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { overlappingTexts, textsOutside } from '../_test/svg-overflow';
import { DiagramChart, type DiagramChartProps } from './index';
import { SHAPES } from './model';
import '../_test/styles.css';

const LABELS = ['あ'.repeat(40), 'W'.repeat(40)] as const;

const draw = async (props: DiagramChartProps): Promise<SVGSVGElement> => {
  const screen = await render(<DiagramChart {...props} />);
  const svg = screen.container.querySelector('svg[role="img"]');
  if (!(svg instanceof SVGSVGElement)) throw new Error('no diagram');
  return svg;
};

/** Eight groups: a chain three deep, with siblings on every level. */
const PARENTS = [undefined, 'g0', 'g1', 'g1', 'g0', undefined, undefined, 'g5'] as const;

const full: DiagramChartProps = {
  title: '全部',
  nodes: [
    ...SHAPES.flatMap((shape) => LABELS.map((label, index) => ({ id: `${shape}${index}`, label, shape }))),
    ...Array.from({ length: 18 }, (_, index) => ({ id: `n${index}`, label: `n${index}` })),
    ...PARENTS.map((_, index) => ({ id: `m${index}`, label: `m${index}`, group: `g${index}` })),
  ],
  groups: PARENTS.map((parent, index) => ({ id: `g${index}`, label: LABELS[index % 2] ?? '', parent })),
  edges: Array.from({ length: 60 }, (_, index) => ({ from: `n${index % 18}`, to: index % 3 === 0 ? `m${index % 8}` : `n${(index * 7) % 18}`, label: `線${index}` })),
};

describe('DiagramChart', () => {
  it.each(SHAPES)('keeps 40-character labels inside a %s', async (shape) => {
    const svg = await draw({ title: '形', nodes: LABELS.map((label, index) => ({ id: `${index}`, label, shape })), edges: [] });
    const nodes = [...svg.querySelectorAll<SVGGElement>('[data-shape]')];
    expect(nodes).toHaveLength(2);
    for (const node of nodes) {
      const outline = node.querySelector<SVGGraphicsElement>(shape === 'decision' || shape === 'database' || shape === 'queue' ? 'path' : 'rect');
      if (outline === null) throw new Error('no outline');
      const around = outline.getBBox();
      for (const text of node.querySelectorAll('text')) {
        const box = text.getBBox();
        const [left, right] = [box.x - around.x, around.x + around.width - box.x - box.width];
        expect(Math.min(left, right)).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(around.y);
        expect(box.y + box.height).toBeLessThanOrEqual(around.y + around.height);
      }
    }
    expect(textsOutside(svg)).toEqual([]);
    expect(overlappingTexts(svg)).toEqual([]);
  });

  it('keeps every word of a diagram at its limits inside and apart', async () => {
    const svg = await draw(full);
    expect(textsOutside(svg)).toEqual([]);
    expect(overlappingTexts(svg)).toEqual([]);
    expect(svg.outerHTML).not.toContain('NaN');
  });

  it('fills every node, so a line behind it does not show through, and edges the group titles in the surface colour', async () => {
    const svg = await draw({ title: '塗り', nodes: SHAPES.map((shape) => ({ id: shape, label: shape, shape, group: 'g' })), groups: [{ id: 'g', label: '枠' }], edges: [] });
    const outlines = [...svg.querySelectorAll('[data-shape] > :not(text)')];
    expect(outlines.map((outline) => getComputedStyle(outline).fill)).not.toContain('none');
    const title = svg.querySelector('[data-group-title] text') ?? svg;
    expect(getComputedStyle(title).paintOrder).toContain('stroke');
    expect(getComputedStyle(title).stroke).not.toBe('none');
  });

  it('dashes an external node and a dashed line, and nothing else', async () => {
    const svg = await draw({
      title: '破線',
      nodes: [
        { id: 'a', label: 'a', shape: 'external' },
        { id: 'b', label: 'b' },
      ],
      edges: [{ from: 'a', to: 'b', line: 'dashed' }],
    });
    const dashes = (selector: string): string => getComputedStyle(svg.querySelector(selector) ?? svg).strokeDasharray;
    expect(dashes('[data-shape="external"] rect')).not.toBe('none');
    expect(dashes('[data-shape="box"] rect')).toBe('none');
    expect(dashes('[data-edge]')).not.toBe('none');
  });

  it('puts arrowheads where arrow says', async () => {
    const svg = await draw({
      title: '矢印',
      nodes: [
        { id: 'a', label: 'a' },
        { id: 'b', label: 'b' },
      ],
      edges: (['end', 'both', 'none'] as const).map((arrow) => ({ from: 'a', to: 'b', arrow })),
    });
    const ends = [...svg.querySelectorAll('[data-edge]')].map((path) => [path.hasAttribute('marker-start'), path.hasAttribute('marker-end')]);
    expect(ends).toEqual([
      [false, true],
      [true, true],
      [false, false],
    ]);
  });

  it('gives two diagrams on a page their own markers', async () => {
    const props: DiagramChartProps = { title: '二つ', nodes: [{ id: 'a', label: 'a' }], edges: [] };
    const screen = await render(
      <>
        <DiagramChart {...props} />
        <DiagramChart {...props} />
      </>,
    );
    const ids = [...screen.container.querySelectorAll('marker')].map((marker) => marker.id);
    expect(new Set(ids).size).toBe(2);
  });

  it('keeps its size on a phone and scrolls in its own box', async () => {
    await page.viewport(375, 667);
    const svg = await draw(full);
    const box = page.getByRole('region', { name: '全部' }).element();
    expect(svg.getBoundingClientRect().width).toBe(Number(svg.getAttribute('width')));
    expect(box.scrollWidth).toBeGreaterThan(box.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
    await page.viewport(1280, 800);
  });

  it('has no axe violation', async () => {
    await draw({
      title: '構成',
      nodes: [
        { id: 'a', label: 'bot' },
        { id: 'b', label: 'Worker', group: 'g' },
      ],
      groups: [{ id: 'g', label: 'Cloudflare' }],
      edges: [{ from: 'a', to: 'b', label: 'MCP' }],
    });
    // `region` asks every page for landmarks, which a lone component under test does not have.
    const result = await axe.run(document.body, { rules: { region: { enabled: false } } });
    expect(result.violations.map(({ id }) => id)).toEqual([]);
  });
});
