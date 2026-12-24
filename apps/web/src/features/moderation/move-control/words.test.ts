import type { BoardSlug } from '@bot-2ch/domain/model';
import { describe, expect, it } from 'vitest';
import { board } from '../../../server/domain.fixture';
import { currentLabelOf, moveWords } from './words';

describe('moveWords', () => {
  it('names the thread and speaks Japanese', () => {
    expect(moveWords('雑談')).toEqual({
      title: 'スレ「雑談」を移動',
      currentLabel: '今の板',
      destinationLabel: '移動先',
      placeholder: '板を選ぶ',
      requiredText: '必須',
      reasonLabel: '移動の理由',
      submitLabel: '移動する',
      cancelLabel: 'やめる',
      failures: {
        forbidden: 'スレを移動できるのは管理者だけです。',
        invalid: '移動先を選び、理由を 1〜500 文字で書いてください。',
        threadGone: 'このスレは削除されています。',
        boardGone: '移動先の板は削除されています。別の板を選んでください。',
        moved: 'ほかの人が同時にこのスレを移動しました。ページを開き直して確かめてください。',
        unavailable: 'スレを移動できませんでした。少し待ってから、もう一度押してください。',
      },
    });
  });
});

describe('currentLabelOf', () => {
  const news = 'news' as BoardSlug;

  it('is the title and the slug once the boards are read', () => {
    const activities = [
      { board: { ...board, slug: 'tech' as BoardSlug, title: '技術' }, threadCount: 1 },
      { board: { ...board, slug: news, title: 'ニュース' }, threadCount: 1 },
    ];

    expect(currentLabelOf(activities, news)).toBe('ニュース /news/');
  });

  it('is the slug alone while they are not, or when the board is not among them', () => {
    expect(currentLabelOf(undefined, news)).toBe('/news/');
    expect(currentLabelOf([], news)).toBe('/news/');
  });
});
