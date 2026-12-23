// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { farDown, isFarDown } from './far-down';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isFarDown', () => {
  it.each<[string, number, boolean]>([
    ['the top', 0, false],
    ['exactly 200 px', 200, false],
    ['just past 200 px', 201, true],
  ])('%s', (_name, scrollY, expected) => {
    expect(isFarDown(scrollY)).toBe(expected);
  });
});

describe('farDown', () => {
  it('reads the scroll of the window', () => {
    vi.stubGlobal('scrollY', 200);
    expect(farDown.getSnapshot()).toBe(false);
    vi.stubGlobal('scrollY', 201);
    expect(farDown.getSnapshot()).toBe(true);
  });

  it('tells a change on scroll and on resize until it is stopped, without holding a scroll', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const onChange = vi.fn<() => void>();
    const stop = farDown.subscribe(onChange);

    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(add.mock.calls.map(([type, , options]) => [type, options])).toEqual([
      ['scroll', { passive: true }],
      ['resize', { passive: true }],
    ]);

    stop();
    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));
    expect(onChange).toHaveBeenCalledTimes(2);
    add.mockRestore();
  });
});
