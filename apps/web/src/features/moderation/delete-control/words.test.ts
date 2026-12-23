import { describe, expect, it } from 'vitest';
import { boardWords, postWords, threadWords } from './words';

describe('what the delete dialog says', () => {
  it('a board, in English like its page', () => {
    expect(boardWords('ニュース')).toEqual({
      title: 'Delete the board “ニュース”',
      description: 'Deletes the board and all its threads, attachments included. This cannot be undone.',
      reasonLabel: 'Reason for deletion',
      submitLabel: 'Delete',
      cancelLabel: 'Cancel',
      failures: {
        forbidden: 'Only admins can delete a board.',
        invalid: 'Write a reason of 1 to 500 characters.',
        unavailable: 'Could not delete the board. Wait a moment and try again.',
      },
    });
  });

  it('a thread: its title and how many posts go', () => {
    expect(threadWords('雑談', 12)).toEqual({
      title: 'スレ「雑談」を削除',
      description: '12 件のレスと添付ファイルが、すべて読めなくなります。元に戻せません。',
      reasonLabel: '削除の理由',
      submitLabel: '削除する',
      cancelLabel: 'やめる',
      failures: {
        forbidden: 'スレを削除できるのは管理者だけです。',
        invalid: '理由を 1〜500 文字で書いてください。',
        unavailable: 'スレを削除できませんでした。少し待ってから、もう一度押してください。',
      },
    });
  });

  it('a post: its number, and what stays', () => {
    expect(postWords(3)).toMatchObject({
      title: 'レス 3 を削除',
      description: '本文と添付ファイルが読めなくなり、レス番号だけが残ります。スレの要約に書かれた内容は残ります。元に戻せません。',
      failures: { forbidden: 'レスを削除できるのは管理者だけです。', unavailable: 'レスを削除できませんでした。少し待ってから、もう一度押してください。' },
    });
  });
});
