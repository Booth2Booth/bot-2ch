import { css } from '#styled/css';

// No one colour is 3:1 on both the series fill and the page, so the median is a dark core in a light rim.
export const medianRim = css({
  stroke: 'text.primary',
  strokeWidth: '[4px]',
});

export const median = css({
  stroke: 'text.onAccent',
  strokeWidth: '[2px]',
});
