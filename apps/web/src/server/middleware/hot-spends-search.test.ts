import { describe, expect, it } from 'vitest';
import { hotSpendsSearch } from './hot-spends-search';

describe('hotSpendsSearch', () => {
  it.each([
    [{ window: '1h' }, false],
    [{ window: '24h' }, false],
    [{ window: '7d' }, true],
    [{ window: '1h', query: 'abc' }, true],
    [{ window: '7d', query: 'abc' }, true],
  ] as const)('%j → %s', (input, expected) => {
    expect(hotSpendsSearch(input)).toBe(expected);
  });
});
