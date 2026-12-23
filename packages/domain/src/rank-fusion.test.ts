import { describe, expect, it } from 'vitest';
import { fuseRanks, similarityScore } from './rank-fusion';

describe('fuseRanks', () => {
  it('puts a post both lists hold before the first of either', () => {
    expect(
      fuseRanks(
        [
          [1, 2, 3],
          [4, 2, 5],
        ],
        10,
      ).map(({ seq }) => seq),
    ).toEqual([2, 4, 1, 5, 3]);
  });

  it('scores the share of first place in every list', () => {
    expect(fuseRanks([[7, 8], [7]], 10)).toEqual([
      { seq: 7, score: 1000 },
      { seq: 8, score: 492 },
    ]);
  });

  it('puts the newer post first on a tie, whatever the order of the lists', () => {
    expect(fuseRanks([[1], [2]], 10)).toEqual([
      { seq: 2, score: 500 },
      { seq: 1, score: 500 },
    ]);
  });

  it('keeps the best `limit`', () => {
    expect(fuseRanks([[1, 2, 3]], 2).map(({ seq }) => seq)).toEqual([1, 2]);
    expect(fuseRanks([[], []], 2)).toEqual([]);
  });
});

it.each([
  [1, 1000],
  [1.000_001, 1000],
  [0.7346, 735],
  [0, 0],
  [-0.4, 0],
])('similarityScore(%d) is %i', (cosine, score) => {
  expect(similarityScore(cosine)).toBe(score);
});
