import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { overlappingTexts, textsOutside } from '../_test/svg-overflow';
import { tokenColor } from '../_test/token-color';
import { SequenceChart, type SequenceChartProps } from './index';
import '../_test/styles.css';

type Input = Omit<SequenceChartProps, 'title'>;
type Step = Input['steps'][number];

const times = <T,>(count: number, make: (index: number) => T): readonly T[] => Array.from({ length: count }, (_, index) => make(index));
const people = (count: number, label = (index: number): string => `P${index}`) => times(count, (index) => ({ id: `p${index}`, label: label(index) }));
const message = (from: number, to: number, label = 'm', line?: 'solid' | 'dashed'): Step => ({ kind: 'message', from: `p${from}`, to: `p${to}`, label, line });
const note = (over: readonly number[], text: string): Step => ({ kind: 'note', over: over.map((index) => `p${index}`), text });

const SHORT: Input = { participants: people(3), steps: [message(0, 1, 'post'), message(1, 1, 'check'), message(0, 2, 'far'), note([1, 2], 'note'), message(1, 0, '201', 'dashed')] };

const svgNamed = (name: string): SVGSVGElement => {
  const svg = page.getByRole('img', { name }).element();
  if (!(svg instanceof SVGSVGElement)) throw new Error('not an <svg>');
  return svg;
};
const draw = async (input: Input): Promise<SVGSVGElement> => {
  await render(<SequenceChart title="投稿" {...input} />);
  return svgNamed('投稿');
};
const all = (svg: Element, selector: string): readonly SVGGraphicsElement[] => [...svg.querySelectorAll<SVGGraphicsElement>(selector)];

type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
const contains = (outer: Box, inner: Box): boolean =>
  inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;

/** Texts that reach out of the box or the ground drawn for them, by group. */
const textsOutOfTheirBox = (svg: Element): readonly string[] =>
  all(svg, '[data-part="participant"], [data-part="message"], [data-part="note"]').flatMap((group) => {
    const box = group.querySelector<SVGGraphicsElement>('rect, path')?.getBBox();
    return all(group, 'text').flatMap((text) => (box !== undefined && contains(box, text.getBBox()) ? [] : [text.textContent ?? '']));
  });

/** Texts of messages to oneself that touch a lifeline: they have no ground of their own. */
const selfTextsOnLifelines = (svg: Element): readonly string[] => {
  const xs = all(svg, '[data-part="lifeline"]').map((line) => line.getBBox().x);
  return all(svg, '[data-part="self"] text').flatMap((text) => {
    const { x, width } = text.getBBox();
    return xs.some((lifeline) => lifeline > x && lifeline < x + width) ? [text.textContent ?? ''] : [];
  });
};

const EMOJI = '👨‍👩‍👧';
const LETTERS = ['あ', 'W', 'm', 'a b '] as const;
const longSteps = (letter: string): readonly Step[] =>
  times(50, (i) =>
    i % 5 === 4 ? note(i % 2 === 0 ? [i % 8] : [i % 8, (i + 3) % 8], letter.repeat(120).slice(0, 120)) : message(i % 8, (i * 3) % 8, letter.repeat(40).slice(0, 40), i % 2 === 0 ? 'solid' : 'dashed'),
  );

describe('SequenceChart', () => {
  it.each(LETTERS)('keeps the longest texts of 8 participants and 50 steps apart and in their boxes, written with %s', async (letter) => {
    const svg = await draw({ participants: people(8, () => letter.repeat(40).slice(0, 40)), steps: longSteps(letter) });
    expect(all(svg, '[data-part="participant"]')).toHaveLength(8);
    expect(all(svg, '[data-part="message"], [data-part="self"], [data-part="note"]')).toHaveLength(50);
    expect(textsOutside(svg)).toEqual([]);
    expect(overlappingTexts(svg)).toEqual([]);
    expect(textsOutOfTheirBox(svg)).toEqual([]);
    expect(selfTextsOnLifelines(svg)).toEqual([]);
    expect(svg.innerHTML).not.toMatch(/NaN|undefined/);
  });

  // Without the overlap check: the box of an emoji line is 17px high for lines 16px apart, though its glyphs are 12px.
  it('keeps joined emoji in their boxes', async () => {
    const svg = await draw({ participants: people(8, () => EMOJI.repeat(5)), steps: longSteps(EMOJI) });
    expect(textsOutside(svg)).toEqual([]);
    expect(textsOutOfTheirBox(svg)).toEqual([]);
    expect(selfTextsOnLifelines(svg)).toEqual([]);
  });

  it('draws arrows to the receiver, and a dashed line only where asked', async () => {
    const svg = await draw(SHORT);
    const lines = all(svg, '[data-part="message"] line');
    const [first, second, third] = all(svg, '[data-part="lifeline"]').map((line) => line.getAttribute('x1'));
    expect(lines.map((line) => [line.getAttribute('x1'), line.getAttribute('x2')])).toEqual([
      [first, second],
      [first, third],
      [second, first],
    ]);
    expect(lines.map((line) => getComputedStyle(line).strokeDasharray !== 'none')).toEqual([false, false, true]);
    for (const line of lines) expect(line.getAttribute('marker-end')).toMatch(/^url\(#.+\)$/);
  });

  it('hides the lifelines behind the ground of every text drawn over them', async () => {
    const svg = await draw(SHORT);
    const grounds = all(svg, '[data-part="participant"] rect, [data-part="message"] rect, [data-part="note"] path');
    expect(grounds).toHaveLength(7);
    expect(grounds.map((ground) => getComputedStyle(ground).fill)).toEqual(grounds.map(() => tokenColor('--colors-bg-surface')));
    const parts = all(svg, '[data-part]').map((part) => part.dataset['part'] === 'lifeline');
    expect(parts.lastIndexOf(true)).toBeLessThan(parts.indexOf(false));
  });

  it('turns a message to oneself back to its own lifeline', async () => {
    const svg = await draw(SHORT);
    const [loop] = all(svg, '[data-part="self"] path');
    if (!(loop instanceof SVGPathElement)) throw new Error('no loop');
    const [start, end] = [loop.getPointAtLength(0), loop.getPointAtLength(loop.getTotalLength())];
    expect(end.x).toBe(start.x);
    expect(end.y).toBeGreaterThan(start.y);
    expect(loop.getBBox().width).toBeGreaterThan(0);
    expect(loop.getAttribute('marker-end')).toMatch(/^url\(#.+\)$/);
  });

  it('gives each drawing on a page a marker of its own', async () => {
    await render(
      <>
        <SequenceChart title="一" {...SHORT} />
        <SequenceChart title="二" {...SHORT} />
      </>,
    );
    const ids = ['一', '二'].map((name) => svgNamed(name).querySelector('marker')?.id);
    expect(new Set(ids).size).toBe(2);
    expect(svgNamed('二').querySelector('line[marker-end]')?.getAttribute('marker-end')).toBe(`url(#${ids[1]})`);
  });

  it('keeps its size on a phone, and scrolls in its own box', async () => {
    await page.viewport(375, 667);
    const svg = await draw({ participants: people(8), steps: [message(0, 7)] });
    const box = page.getByRole('region', { name: '投稿' }).element();
    expect(svg.getBoundingClientRect().width).toBe(Number(svg.getAttribute('width')));
    expect(box.scrollWidth).toBeGreaterThan(box.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
  });

  it('lists the steps in the table', async () => {
    await draw(SHORT);
    await page.getByText('値を表で見る').click();
    await expect.element(page.getByRole('cell', { name: 'P1 と P2' })).toBeVisible();
    await expect.element(page.getByRole('cell', { name: '201' })).toBeVisible();
  });

  it('has no accessibility violations', async () => {
    await draw(SHORT);
    // `region` asks every page for landmarks, which a lone component under test does not have.
    const { violations } = await axe.run(document.body, { rules: { region: { enabled: false } } });
    expect(violations.map(({ id }) => id)).toEqual([]);
  });
});
