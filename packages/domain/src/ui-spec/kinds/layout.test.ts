import { describe, expect, it } from 'vitest';

import { gridKind } from './grid';
import { panelKind } from './panel';
import { tabsKind } from './tabs';

describe('Panel', () => {
  it('puts its title before its children in the summary', () => {
    expect(panelKind.summarize({ title: 'サーバー' }, ['A', 'B'])).toBe('Panel「サーバー」: A; B');
  });

  it('takes a title of 1 to 80 characters', () => {
    expect(panelKind.props.safeParse({ title: 'x'.repeat(80) }).success).toBe(true);
    expect(panelKind.props.safeParse({ title: 'x'.repeat(81) }).success).toBe(false);
    expect(panelKind.props.safeParse({ title: '' }).success).toBe(false);
  });
});

describe('Tabs', () => {
  it('names each child by its label in the summary', () => {
    expect(tabsKind.summarize({ labels: ['a', 'b'] }, ['A', 'B'])).toBe('Tabs a: A; b: B');
  });

  it.each([
    ['2 labels', ['a', 'b'], true],
    ['8 labels', Array.from({ length: 8 }, (_, i) => `t${i}`), true],
    ['a repeated label', ['a', 'a'], true],
    ['a label of 40 characters', ['a', 'x'.repeat(40)], true],
    ['1 label', ['a'], false],
    ['9 labels', Array.from({ length: 9 }, (_, i) => `t${i}`), false],
    ['an empty label', ['a', ''], false],
    ['a label of 41 characters', ['a', 'x'.repeat(41)], false],
  ])('%s: accepted is as listed', (_name, labels, accepted) => {
    expect(tabsKind.props.safeParse({ labels }).success).toBe(accepted);
  });
});

describe('Grid', () => {
  it('is only a layout: its summary is that of its children', () => {
    expect(gridKind.summarize({ columns: 2 }, ['A', 'B'])).toBe('A; B');
  });

  it.each([
    [1, false],
    [2, true],
    [3, true],
    [4, true],
    [5, false],
    ['2', false],
  ])('columns %j: accepted is %s', (columns, accepted) => {
    expect(gridKind.props.safeParse({ columns }).success).toBe(accepted);
  });
});
