import { describe, expect, it } from 'vitest';
import { BoundedCache } from './bounded-cache';

const filled = (max: number, keys: readonly string[]): BoundedCache<string, number> => {
  const cache = new BoundedCache<string, number>(max);
  for (const [index, key] of keys.entries()) cache.set(key, index);
  return cache;
};

describe('BoundedCache', () => {
  it('keeps every entry up to its size', () => {
    expect([...filled(3, ['a', 'b', 'c'])]).toEqual([
      ['a', 0],
      ['b', 1],
      ['c', 2],
    ]);
  });

  it('drops the oldest entry for a new one', () => {
    expect([...filled(2, ['a', 'b', 'c']).keys()]).toEqual(['b', 'c']);
  });

  it('drops the entry that was read the longest ago', () => {
    const cache = filled(2, ['a', 'b']);
    expect(cache.get('a')).toBe(0);
    cache.set('c', 2);
    expect([...cache.keys()]).toEqual(['a', 'c']);
  });

  it('drops nothing when it replaces a value', () => {
    const cache = filled(2, ['a', 'b']);
    expect(cache.set('a', 5)).toBe(cache);
    expect([...cache]).toEqual([
      ['b', 1],
      ['a', 5],
    ]);
  });

  it('has nothing for an unknown key, and does not add it', () => {
    const cache = filled(2, ['a']);
    expect(cache.get('x')).toBeUndefined();
    expect(cache.size).toBe(1);
  });
});
