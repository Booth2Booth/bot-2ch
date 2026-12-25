import { css } from '#styled/css';

export const daysLabel = css({ fontSize: 'xs', color: 'text.secondary' });

/**
 * Over a period that cannot be changed while the request is out.
 * A finger reaches it as far as half of the gap to the buttons under it, in front of what they reach there.
 */
export const period = css({
  '&[data-readonly]': { cursor: 'progress' },
  '@media (pointer: coarse)': { zIndex: '[1]', '&&::before': { insetBlockEnd: '[calc(token(spacing.1) * -1)]' } },
});
