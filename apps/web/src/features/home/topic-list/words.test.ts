import type { Remaining } from '@bot-2ch/domain/thread-topic';
import { describe, expect, it } from 'vitest';
import { TOPICS_HEADING, remainingWords } from './words';

describe('remainingWords', () => {
  it.each<[Remaining, string]>([
    [{ unit: 'days', count: 2 }, 'あと2日'],
    [{ unit: 'hours', count: 5 }, 'あと5時間'],
    [{ unit: 'soon' }, 'まもなく終了'],
  ])('%o is %s', (remaining, words) => {
    expect(remainingWords(remaining)).toBe(words);
  });
});

describe('TOPICS_HEADING', () => {
  it('names the block of topics on the top page', () => {
    expect(TOPICS_HEADING).toBe('いまの議題');
  });
});
