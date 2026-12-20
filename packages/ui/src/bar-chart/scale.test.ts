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

describe('value labels', () => {
  it('keeps a 9-digit value inside the viewBox', () => {
    const model = barModel({
      bars: [
        { label: 'a', value: 123_456_789 },
        { label: 'b', value: -123_456_789 },
      ],
    });
    for (const bar of model.bars) {
      expect(bar.valueLabel.length).toBeLessThanOrEqual(7);
      const reach = bar.value < 0 ? bar.x - 4 - bar.valueLabel.length * 7 : bar.x + bar.width + 4 + bar.valueLabel.length * 7;
      expect(reach).toBeGreaterThanOrEqual(0);
      expect(reach).toBeLessThanOrEqual(model.layout.width);
    }
  });

  it.each([
    [-99_999.99, '-100K'],
    [99_999.99, '100,000'],
    [1234.5678, '1,234.6'],
    [-1234.5678, '-1,235'],
    [999_999, '999,999'],
    [-999_999, '-1M'],
    [999_999_999, '1B'],
    [-999_960, '-1M'],
    [999_940, '999,940'],
    [-123_456, '-123.5K'],
    [-0.001, '0'],
    [-0.5, '-0.5'],
    [-9_999_999, '-10M'],
    [-123_456_789, '-123.5M'],
    [-999_400_000_000, '-999.4B'],
    [1e21, '1.0e21'],
    [-1.2e100, '-1e100'],
    [1.7e308, '1.7e308'],
    [-1.7e308, '-2e308'],
  ])('labels %d as %s, in at most 7 characters', (value, label) => {
    const [bar] = barModel({ bars: [{ label: 'a', value }] }).bars;
    expect(bar?.valueLabel).toBe(label);
    expect(label.length).toBeLessThanOrEqual(7);
  });

  it('draws values whose range is wider than the largest double without NaN', () => {
    const model = barModel({
      bars: [
        { label: 'a', value: 1.7e308 },
        { label: 'b', value: -1.7e308 },
      ],
    });
    expect(JSON.stringify(model)).not.toMatch(BROKEN);
    const [high, low] = model.bars;
    expect(high?.x).toBeCloseTo(model.zeroX);
    expect((low?.x ?? 0) + (low?.width ?? 0)).toBeCloseTo(model.zeroX);
    expect(high?.width).toBeCloseTo(low?.width ?? 0);
  });

  it('groups digits and compacts millions', () => {
    const labels = barModel({
      bars: [
        { label: 'a', value: 12_345 },
        { label: 'b', value: 1_200_000 },
        { label: 'c', value: 0.123456 },
        { label: 'd', value: 5 },
      ],
    }).bars.map((bar) => bar.valueLabel);
    expect(labels).toEqual(['12,345', '1.2M', '0.12', '5']);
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
