import { describe, expect, it } from 'vitest';
import { canonicalBoards } from './excluded-boards';
import type { BoardSlug } from './model';

const boards = (...slugs: readonly string[]) => slugs as readonly BoardSlug[];

describe('canonicalBoards', () => {
  it.each([
    ['absent', undefined, undefined],
    ['empty', boards(), undefined],
    ['one', boards('dev'), boards('dev')],
    ['unsorted with a repeat', boards('misc', 'dev', 'misc'), boards('dev', 'misc')],
  ])('%s', (_name, given, expected) => {
    expect(canonicalBoards(given)).toEqual(expected);
  });

  it('leaves the given list as it is', () => {
    const given = boards('misc', 'dev');
    canonicalBoards(given);
    expect(given).toEqual(['misc', 'dev']);
  });
});
