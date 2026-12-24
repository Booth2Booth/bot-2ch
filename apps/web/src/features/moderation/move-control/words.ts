import type { Board, BoardSlug } from '@bot-2ch/domain/model';
import type { MoveFailure } from './machine';
import type { Destinations } from './targets';

export type BoardActivities = readonly { readonly board: Board }[];

/** What the dialog says. The thread page's controls are in Japanese (共有, 外部に公開): so is this. */
export type MoveWords = {
  readonly title: string;
  readonly currentLabel: string;
  readonly destinationLabel: string;
  readonly placeholder: string;
  readonly requiredText: string;
  readonly reasonLabel: string;
  readonly submitLabel: string;
  readonly cancelLabel: string;
  readonly loading: string;
  readonly unreadable: string;
  readonly noOtherBoard: string;
  readonly failures: Readonly<Record<MoveFailure, string>>;
};

export const moveWords = (title: string): MoveWords => ({
  title: `スレ「${title}」を移動`,
  currentLabel: '今の板',
  destinationLabel: '移動先',
  placeholder: '板を選ぶ',
  requiredText: '必須',
  reasonLabel: '移動の理由',
  submitLabel: '移動する',
  cancelLabel: 'やめる',
  loading: '板を読み込んでいます…',
  unreadable: '板の一覧を読めませんでした。閉じてから、もう一度開いてください。',
  noOtherBoard: '移せる板がほかにありません。',
  failures: {
    forbidden: 'スレを移動できるのは管理者だけです。',
    invalid: '移動先を選び、理由を 1〜500 文字で書いてください。',
    threadGone: 'このスレは削除されています。',
    boardGone: '移動先の板は削除されています。別の板を選んでください。',
    moved: 'ほかの人が同時にこのスレを移動しました。ページを開き直して確かめてください。',
    unavailable: 'スレを移動できませんでした。少し待ってから、もう一度押してください。',
  },
});

/** What the destination control shows while nothing is chosen. */
export const placeholderOf = (words: MoveWords, kind: Destinations['kind']): string => {
  switch (kind) {
    case 'loading':
      return words.loading;
    case 'none':
      return words.noOtherBoard;
    case 'listed':
    case 'failed':
      return words.placeholder;
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
};

/** The move's own failure comes before the list's. */
export const errorOf = (words: MoveWords, kind: Destinations['kind'], failure: MoveFailure | undefined): string | undefined => {
  if (failure !== undefined) return words.failures[failure];
  return kind === 'failed' ? words.unreadable : undefined;
};

export const boardLabel = ({ slug, title }: Pick<Board, 'slug' | 'title'>): string => `${title} /${slug}/`;

/** The board the thread is on; its slug alone while the boards are unread. */
export const currentLabelOf = (activities: BoardActivities | undefined, from: BoardSlug): string => {
  const found = activities?.find(({ board }) => board.slug === from);
  return found === undefined ? `/${from}/` : boardLabel(found.board);
};
