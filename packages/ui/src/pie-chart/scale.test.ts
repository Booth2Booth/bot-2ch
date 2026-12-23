// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { pieLegend, pieModel, pieTable, shareText } from './scale';

const slices = (values: readonly number[]) => values.map((value, i) => ({ label: `s${i}`, value }));

describe('shareText', () => {
  it.each([
    [1, 1, '100%'],
    [1, 3, '33.3%'],
    [1, 4, '25%'],
    [0, 4, '0%'],
    [1, 100_000, '<0.1%'],
    [99_999, 100_000, '>99.9%'],
  ])('writes %d of %d as %s', (value, total, text) => {
    expect(shareText(value, total)).toBe(text);
  });
});

describe('pieModel', () => {
  it('numbers the slices in order and leaves out the empty ones without renumbering', () => {
    expect(pieModel({ slices: slices([2, 0, 2]) }).slices.map(({ number }) => number)).toEqual([1, 3]);
  });

  it('draws a single slice as a full circle and never NaN', () => {
    const model = pieModel({ slices: slices([5]) });
    expect(model.slices[0]?.path).toMatch(/^M/);
    expect(JSON.stringify(pieModel({ slices: slices([1e15, 1, 5e-324]) }))).not.toMatch(/NaN|null|Infinity/);
  });

  it('writes the number only in a slice that has room for it', () => {
    expect(pieModel({ slices: slices([95, 5]) }).slices.map(({ hasRoom }) => hasRoom)).toEqual([true, false]);
    expect(pieModel({ slices: slices([92, 8]) }).slices.map(({ hasRoom }) => hasRoom)).toEqual([true, true]);
  });

  it('keeps every number inside its circle', () => {
    const { layout, slices: drawn } = pieModel({ slices: slices([1, 1, 1, 1]) });
    for (const { x, y } of drawn) expect(Math.hypot(x, y)).toBeLessThan(layout.radius);
  });
});

describe('pieLegend and pieTable', () => {
  it('gives each slice its number, name and share, so the colour is not needed', () => {
    expect(pieLegend(slices([3, 1]))).toEqual([
      { name: '1 s0 75%', colorIndex: 0 },
      { name: '2 s1 25%', colorIndex: 1 },
    ]);
  });

  it('lists the value and the share', () => {
    expect(pieTable({ slices: slices([3, 1]), unit: '件' })).toEqual({
      columns: ['項目', '値 (件)', '割合'],
      rows: [
        ['s0', '3', '75%'],
        ['s1', '1', '25%'],
      ],
    });
    expect(pieTable({ slices: slices([1]) }).columns).toEqual(['項目', '値', '割合']);
  });
});

describe('pieModel with extreme values', () => {
  it.each([
    ['the smallest doubles', [1e-310, 1e-310]],
    ['one tiny and one large', [1e-310, 1e15]],
    ['the largest amounts', [1e15, 1e15]],
  ])('draws %s without NaN', (_name, values) => {
    const { slices } = pieModel({ slices: values.map((value, i) => ({ label: `s${i}`, value })) });
    expect(slices.length).toBeGreaterThan(0);
    for (const { path, x, y } of slices) expect(`${path} ${x} ${y}`).not.toMatch(/NaN|Infinity/);
  });
});
