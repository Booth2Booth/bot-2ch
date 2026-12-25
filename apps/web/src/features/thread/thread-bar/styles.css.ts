import { iconButtonRow } from '@bot-2ch/ui/icon-button';
import { css } from '#styled/css';

/**
 * Right under the site header (`--page-top`), or at the top of the screen where the header scrolls away. Under
 * zIndex sticky: the site header and the reading progress are drawn over it. A child of the article, whose height it follows.
 */
export const root = css({
  position: 'sticky',
  insetBlockStart: '[var(--page-top, env(safe-area-inset-top))]',
  zIndex: '[1]',
  marginBlockStart: '[calc(var(--page-gap, 0px) * -1)]',
  bg: 'bg.canvas',
  borderBlockEndWidth: '1px',
  borderBlockEndStyle: 'solid',
  borderBlockEndColor: 'transparent',
  '&[data-passed]': { borderBlockEndColor: 'border.subtle' },
  // As wide as the posts that pass under it, and up over the ends of the site header's line.
  _after: { content: '""', position: 'absolute', insetInline: '-3', insetBlockStart: '[var(--page-line, 0px)]', insetBlockEnd: '0', zIndex: '[-1]', bg: 'bg.canvas' },
  // What passes between the bar and the top of the screen, beside a notch.
  '&[data-passed]::before': {
    content: '""',
    position: 'absolute',
    insetInline: '-3',
    insetBlockEnd: '[100%]',
    height: '[env(safe-area-inset-top)]',
    bg: 'bg.canvas',
  },
});

/** Always there, published or not, so that nothing under it moves. */
export const row = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  height: 'tap',
});

/** The page's title is the h1: this one is for the eye, while that one is out of sight. */
export const title = css({
  flex: '1',
  minWidth: '[0]',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontSize: 'base',
  lineHeight: 'tight',
  fontWeight: 'semibold',
  visibility: 'hidden',
  opacity: '0',
  transform: '[translateY(8px)]',
  '&[data-passed]': {
    visibility: 'visible',
    opacity: '1',
    transform: '[none]',
    transitionProperty: '[opacity, transform]',
    transitionDuration: 'snap',
    transitionTimingFunction: 'stepSnap',
    // In here: outside, it would be the weaker selector.
    _motionReduce: { transitionProperty: '[none]' },
  },
});

export const actions = iconButtonRow({ size: 'lg', edge: 'end' });
