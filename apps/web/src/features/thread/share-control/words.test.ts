import { describe, expect, it } from 'vitest';
import { publishFailureWords, revokeFailureWords } from './words';

describe('what a failed publish says', () => {
  it.each([
    ['failed', '公開できませんでした。もう一度押してください'],
    ['banned', '書き込みを止められているため、公開できません'],
    ['limited', '操作が多すぎるため、公開できませんでした。1 分ほど待ってから押してください'],
  ] as const)('%s', (reason, words) => {
    expect(publishFailureWords(reason)).toBe(words);
  });
});

describe('what a failed revoke says', () => {
  it.each([
    ['failed', '公開をやめられませんでした。もう一度押してください'],
    ['banned', '書き込みを止められているため、公開をやめられません'],
    ['limited', '操作が多すぎるため、公開をやめられませんでした。1 分ほど待ってから押してください'],
  ] as const)('%s', (reason, words) => {
    expect(revokeFailureWords(reason)).toBe(words);
  });
});
