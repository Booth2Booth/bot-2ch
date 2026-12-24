import type { Remaining } from '@bot-2ch/domain/thread-topic';
import { describe, expect, it } from 'vitest';
import { remainingWords } from './words';

describe('remainingWords', () => {
  it.each<[Remaining, string]>([
    [{ unit: 'days', count: 2 }, 'あと2日'],
    [{ unit: 'hours', count: 5 }, 'あと5時間'],
    [{ unit: 'soon' }, 'まもなく終了'],
  ])('%o is %s', (remaining, words) => {
    expect(remainingWords(remaining)).toBe(words);
  });
});
