import type { DeleteFailure } from './machine';

/** What the dialog says for one target. */
export type DeleteWords = {
  readonly title: string;
  readonly description: string;
  readonly reasonLabel: string;
  readonly submitLabel: string;
  readonly cancelLabel: string;
  readonly failures: Readonly<Record<DeleteFailure, string>>;
};

export const boardWords = (title: string): DeleteWords => ({
  title: `Delete the board “${title}”`,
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

/** The thread page's controls are in Japanese (共有, 外部に公開): so are its dialogs. */
const inThread = (what: string) => ({
  reasonLabel: '削除の理由',
  submitLabel: '削除する',
  cancelLabel: 'やめる',
  failures: {
    forbidden: `${what}を削除できるのは管理者だけです。`,
    invalid: '理由を 1〜500 文字で書いてください。',
    unavailable: `${what}を削除できませんでした。少し待ってから、もう一度押してください。`,
  },
});

export const threadWords = (title: string, postCount: number): DeleteWords => ({
  title: `スレ「${title}」を削除`,
  description: `${postCount} 件のレスと添付ファイルが、すべて読めなくなります。元に戻せません。`,
  ...inThread('スレ'),
});

export const postWords = (no: number): DeleteWords => ({
  title: `レス ${no} を削除`,
  description: '本文と添付ファイルが読めなくなり、レス番号だけが残ります。スレの要約に書かれた内容は残ります。元に戻せません。',
  ...inThread('レス'),
});
