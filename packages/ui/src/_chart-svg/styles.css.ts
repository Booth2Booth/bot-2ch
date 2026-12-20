import { css } from '#styled/css';

// 12 user units at a 340 wide viewBox: 11.7px at a 332px plot, 16px at the 450px cap.
export const svg = css({
  display: 'block',
  width: 'full',
  height: 'auto',
  maxWidth: '[450px]',
});

export const tickText = css({
  fill: 'text.secondary',
  fontSize: '[12px]',
  fontVariantNumeric: 'tabular-nums',
});

export const barText = css({
  fill: 'text.primary',
  fontSize: '[12px]',
  fontVariantNumeric: 'tabular-nums',
});

export const gridLine = css({
  stroke: 'border.subtle',
  strokeWidth: '[1px]',
});

export const axisLine = css({
  stroke: 'border.default',
  strokeWidth: '[1px]',
});
