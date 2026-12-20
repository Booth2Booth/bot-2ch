import { describe, expect, it } from 'vitest';
import { toRendererSpec } from './renderer-spec';

describe('toRendererSpec', () => {
  it('copies the root, each element type, props and children', () => {
    expect(
      toRendererSpec({
        root: 'g',
        elements: {
          g: { type: 'Group', props: { direction: 'row' }, children: ['a', 'b'] },
          a: { type: 'Stat', props: { label: 'x', value: 1 } },
        },
      }),
    ).toEqual({
      root: 'g',
      elements: {
        g: { type: 'Group', props: { direction: 'row' }, children: ['a', 'b'] },
        a: { type: 'Stat', props: { label: 'x', value: 1 }, children: [] },
      },
    });
  });

  it('gives an element whose props are not an object empty props', () => {
    expect(toRendererSpec({ root: 'a', elements: { a: { type: 'Stat', props: 'abc' }, b: { type: 'Stat', props: null } } }).elements).toEqual({
      a: { type: 'Stat', props: {}, children: [] },
      b: { type: 'Stat', props: {}, children: [] },
    });
  });

  it('does not share the children array with the parsed spec', () => {
    const children = ['a'];
    expect(toRendererSpec({ root: 'g', elements: { g: { type: 'Group', props: {}, children } } }).elements['g']?.children).not.toBe(children);
  });
});
