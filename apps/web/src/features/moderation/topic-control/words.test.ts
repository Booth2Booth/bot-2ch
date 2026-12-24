import { describe, expect, it } from 'vitest';
import { topicWords } from './words';

describe('topicWords', () => {
  it('says what the set dialog asks', () => {
    expect(topicWords.set).toEqual({
      title: '議題にする',
      askLabel: '聞きたいこと',
      daysLabel: '期間',
      dayOptions: [
        { id: '1', label: '1日' },
        { id: '3', label: '3日' },
        { id: '7', label: '7日' },
      ],
      submitLabel: '議題にする',
    });
  });

  it('says what the end dialog asks', () => {
    expect(topicWords.end).toEqual({ title: '議題を終えますか？', description: 'スレはそのまま残ります。', submitLabel: '議題を終える' });
  });

  it('names the menu items and the way out', () => {
    expect([topicWords.menu, topicWords.cancelLabel]).toEqual([{ set: '議題にする', end: '議題を終える' }, 'やめる']);
  });

  it('says why nothing changed', () => {
    expect(topicWords.failures).toEqual({
      limit: '議題は3件までです。どれかを終えてから出してください。',
      threadClosed: 'このスレにはもう書き込めないので、議題にできません。',
      threadGone: 'このスレッドは削除されました。',
      forbidden: '議題を変えられるのは管理者だけです。',
      invalid: '聞きたいことを200字以内で書いてください。',
      unavailable: 'うまくいきませんでした。もう一度試してください。',
    });
  });
});
