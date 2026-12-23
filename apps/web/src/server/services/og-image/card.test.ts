import { describe, expect, it } from 'vitest';
import { cardOf, cardText } from './card';

const content = { title: 'og:image を動的に生成したい', board: 'dev', postCount: 128 };

describe('cardOf', () => {
  it('lays out the site name, the title in at most 4 lines, the board and the post count', () => {
    expect(cardOf(content, ['og-1', 'og-latin'])).toEqual({
      type: 'div',
      props: {
        style: {
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          boxSizing: 'border-box',
          width: 1200,
          height: 630,
          padding: 64,
          background: '#121212',
          color: '#eeeff2',
          fontFamily: 'og-1, og-latin',
        },
        children: [
          { type: 'div', props: { style: { display: 'flex', fontSize: 36, color: '#3996ff' }, children: 'bot-2ch' } },
          {
            type: 'div',
            props: {
              style: { display: 'block', fontSize: 72, lineHeight: 1.3, lineClamp: 4, wordBreak: 'break-word', overflow: 'hidden' },
              children: 'og:image を動的に生成したい',
            },
          },
          {
            type: 'div',
            props: {
              style: { display: 'flex', justifyContent: 'space-between', fontSize: 36, borderTop: '2px solid #696969', paddingTop: 28 },
              children: [
                { type: 'div', props: { style: { display: 'flex' }, children: '/dev/' } },
                { type: 'div', props: { style: { display: 'flex' }, children: '128 レス' } },
              ],
            },
          },
        ],
      },
    });
  });
});

describe('cardText', () => {
  it('is every string the card draws, and the ellipsis of a clamped title', () => {
    expect(cardText(content)).toBe('bot-2chog:image を動的に生成したい/dev/128 レス…');
  });
});
