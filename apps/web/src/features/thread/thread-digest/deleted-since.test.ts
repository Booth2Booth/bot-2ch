import type { PostNo } from '@bot-2ch/domain/model';
import { describe, expect, it } from 'vitest';
import { deletedSince } from './deleted-since';

const of = (deletedOmitted: number, ...nos: number[]) => ({ deletedNos: nos as PostNo[], deletedOmitted });

describe('deletedSince', () => {
  it.each([
    ['the row was read later', of(0, 7, 9), of(0, 9)],
    ['the row was read later and is full', of(3, 7, 9), of(1, 9, 10)],
    ['both say the same', of(0, 7), of(0, 7)],
  ])('takes the row when %s', (_name, row, text) => {
    expect(deletedSince(row, text)).toBe(row);
  });

  it.each([
    ['numbers', of(0), of(0, 9)],
    ['a count', of(1, 7, 9), of(2, 7, 9)],
  ])('takes the text when it was read later and has more %s', (_name, row, text) => {
    expect(deletedSince(row, text)).toBe(text);
  });
});
