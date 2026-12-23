import { css } from '#styled/css';

export const line = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  columnGap: '2',
  minWidth: '[0]',
  color: 'text.muted',
  fontSize: 'sm',
  // The links are the line's only controls: a finger gets a whole target, which a `>>N` in a sentence does not need.
  '& :is(a, button)': {
    display: 'inline-flex',
    alignItems: 'center',
    minHeight: 'summary',
    minWidth: { base: 'tap', _finePointer: '[0]' },
  },
});

export const otherThread = css({
  // On a wide page a long title leaves room for what follows it on the line.
  maxWidth: '[min(100%, 24rem)]',
  color: 'bbs.link',
  textDecoration: 'underline',
});

/** A long title is cut, so that the number after it stays in sight. */
export const title = css({
  minWidth: '[0]',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const number = css({
  flexShrink: '0',
});
