// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { barModel, barTable } from './scale';

const BROKEN = /NaN|undefined|Infinity/;

describe('barModel', () => {
  it('draws positive bars to the right of the zero line', () => {
    const model = barModel({
      bars: [
        { label: 'a', value: 4 },
        { label: 'b', value: 2 },
      ],
    });
    expect(model.bars.every((bar) => bar.x === model.zeroX && bar.width > 0)).toBe(true);
    expect(model.bars[0]?.width).toBeGreaterThan(model.bars[1]?.width ?? 0);
  });

  it('grows negative bars to the left of the zero line', () => {
    const model = barModel({
      bars: [
        { label: 'a', value: -3 },
        { label: 'b', value: 3 },
      ],
    });
    const [negative, positive] = model.bars;
    expect(negative?.x).toBeLessThan(model.zeroX);
    expect((negative?.x ?? 0) + (negative?.width ?? 0)).toBeCloseTo(model.zeroX);
    expect(positive?.x).toBe(model.zeroX);
  });

  it('gives a zero value a zero-width bar and finite numbers', () => {
    const model = barModel({ bars: [{ label: 'a', value: 0 }] });
    expect(model.bars[0]?.width).toBe(0);
    expect(JSON.stringify(model)).not.toMatch(BROKEN);
  });

  it('renders a single bar and an empty list without NaN', () => {
    expect(JSON.stringify(barModel({ bars: [{ label: 'a', value: 9 }] }))).not.toMatch(BROKEN);
    expect(JSON.stringify(barModel({ bars: [] }))).not.toMatch(BROKEN);
  });

  it('stacks bars in order, one row each', () => {
    const model = barModel({
      bars: [
        { label: 'a', value: 1 },
        { label: 'b', value: 1 },
      ],
    });
    expect((model.bars[1]?.y ?? 0) - (model.bars[0]?.y ?? 0)).toBe(model.rowHeight);
    expect(model.layout.height).toBeGreaterThan(model.bars[1]?.y ?? 0);
  });
});

describe('labels and gutters', () => {
  it('cuts a long label at the end and keeps the full text', () => {
    const full = 'これはとても長い日本語のラベルでありスペースに収まらない文字列です';
    const [bar] = barModel({ bars: [{ label: full, value: 1 }] }).bars;
    expect(bar?.label.startsWith(full.slice(0, 3))).toBe(true);
    expect(bar?.label.endsWith('…')).toBe(true);
    expect(bar?.fullLabel).toBe(full);
  });

  it('keeps the most negative bar clear of the label column', () => {
    const model = barModel({
      bars: [
        { label: 'a', value: -9 },
        { label: 'b', value: 3 },
      ],
    });
    expect(model.bars[0]?.x).toBeGreaterThanOrEqual(model.layout.labelX + 30);
  });
});

describe('barTable', () => {
  it('lists label and value with the unit in the heading', () => {
    expect(barTable({ unit: '件', bars: [{ label: 'a', value: 4 }] })).toEqual({
      columns: ['項目', '値 (件)'],
      rows: [['a', '4']],
    });
  });
});
