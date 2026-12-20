// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { truncateLabel } from './truncate';

describe('truncateLabel', () => {
  it('keeps a label that fits', () => {
    expect(truncateLabel('abcde', 6)).toBe('abcde');
    expect(truncateLabel('日本語', 6)).toBe('日本語');
  });

  it('cuts the end of a long Latin label', () => {
    expect(truncateLabel('abcdefghij', 6)).toBe('abc…');
  });

  it('counts CJK as two cells and keeps the start', () => {
    expect(truncateLabel('日本語のとても長いラベルです', 8)).toBe('日本語…');
  });

  it('counts wide Latin letters as more than one cell', () => {
    expect(truncateLabel('Agent memory', 14)).toBe('Agent mem…');
    expect(truncateLabel('MMMMMMMMMMMMMM', 14).endsWith('…')).toBe(true);
  });

  it('counts narrow Latin letters as less than one cell', () => {
    expect(truncateLabel('illlllllllllllllll', 14)).toBe('illlllllllllllllll');
    expect(truncateLabel('I'.repeat(28), 14)).toBe('I'.repeat(28));
  });

  it('does not split a surrogate pair', () => {
    expect(truncateLabel('a𠮷𠮷𠮷', 6)).toBe('a𠮷…');
  });
});
