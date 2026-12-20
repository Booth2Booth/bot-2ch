// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { truncateLabel } from './truncate';

describe('truncateLabel', () => {
  it('keeps a label that fits', () => {
    expect(truncateLabel('abcdef', 6)).toBe('abcdef');
    expect(truncateLabel('日本語', 6)).toBe('日本語');
  });

  it('cuts the end of a long Latin label', () => {
    expect(truncateLabel('abcdefghij', 6)).toBe('abcde…');
  });

  it('counts CJK as two cells and keeps the start', () => {
    expect(truncateLabel('日本語のとても長いラベルです', 8)).toBe('日本語…');
  });

  it('does not split a surrogate pair', () => {
    expect(truncateLabel('a𠮷𠮷𠮷', 4)).toBe('a𠮷…');
  });
});
