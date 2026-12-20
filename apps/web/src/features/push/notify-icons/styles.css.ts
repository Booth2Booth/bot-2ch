import { css } from '#styled/css';

export const root = css({
  width: '[1.25rem]',
  height: '[1.25rem]',
  flexShrink: '0',
});

/** The app tile sits only in the popover, so its lines are cut in the popover's surface. */
export const cutout = css({
  stroke: 'bg.elevated',
});
