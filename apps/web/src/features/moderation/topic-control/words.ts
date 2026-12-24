import type { TopicFailure } from './machine';

/** The thread page's controls are in Japanese: so are the menu item and the dialog. */
export const topicWords = {
  menu: { set: '議題にする', end: '議題を終える' },
  cancelLabel: 'やめる',
  set: {
    title: '議題にする',
    askLabel: '聞きたいこと',
    daysLabel: '期間',
    dayOptions: [
      { id: '1', label: '1日' },
      { id: '3', label: '3日' },
      { id: '7', label: '7日' },
    ],
    submitLabel: '議題にする',
  },
  end: { title: '議題を終えますか？', description: 'スレはそのまま残ります。', submitLabel: '議題を終える' },
  failures: {
    limit: '議題は3件までです。どれかを終えてから出してください。',
    threadClosed: 'このスレにはもう書き込めないので、議題にできません。',
    threadGone: 'このスレッドは削除されました。',
    forbidden: '議題を変えられるのは管理者だけです。',
    invalid: '聞きたいことを200字以内で書いてください。',
    unavailable: 'うまくいきませんでした。もう一度試してください。',
  } satisfies Readonly<Record<TopicFailure, string>>,
} as const;
