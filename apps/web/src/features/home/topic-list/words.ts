import type { Remaining } from '@bot-2ch/domain/thread-topic';

export const TOPICS_HEADING = 'いまの議題';

export const remainingWords = (remaining: Remaining): string => {
  switch (remaining.unit) {
    case 'days':
      return `あと${remaining.count}日`;
    case 'hours':
      return `あと${remaining.count}時間`;
    case 'soon':
      return 'まもなく終了';
    default: {
      const _exhaustive: never = remaining;
      return _exhaustive;
    }
  }
};
