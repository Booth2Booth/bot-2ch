import { css } from '#styled/css';

/** The drawing keeps its size: what does not fit scrolls in here, not on the page. */
export const scrollBox = css({
  maxWidth: 'full',
  overflowX: 'auto',
  overscrollBehaviorX: 'contain',
  ringInset: 'accent',
});

export const svg = css({ display: 'block', maxWidth: '[none]' });

export const text = css({ fill: 'text.primary', fontSize: '[12px]' });

/** Lines and outlines: text.secondary is 4.5:1 on bg.surface, so it passes the 3:1 lines need. */
export const line = css({
  fill: '[none]',
  stroke: 'text.secondary',
  strokeWidth: '[1.5px]',
  '&[data-line="dashed"]': { strokeDasharray: '[5 4]' },
});

export const arrow = css({ fill: 'text.secondary' });
