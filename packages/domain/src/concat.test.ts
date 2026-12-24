import { describe, expect, it } from 'vitest';
import { concat } from './concat';

describe('concat', () => {
  const EMPTY = new Uint8Array(0);

  it('joins the chunks in order', () => {
    expect(concat([Uint8Array.of(1, 2), EMPTY, Uint8Array.of(3)])).toEqual(Uint8Array.of(1, 2, 3));
  });

  it('hands on the only chunk that holds anything, without a copy', () => {
    const chunk = Uint8Array.of(1, 2);

    expect(concat([EMPTY, chunk, EMPTY])).toBe(chunk);
  });

  it('is empty for nothing', () => {
    expect(concat([])).toEqual(EMPTY);
    expect(concat([EMPTY, EMPTY])).toEqual(EMPTY);
  });
});
