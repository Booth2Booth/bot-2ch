import { css } from '#styled/css';

export const svg = css({
  display: 'block',
  width: 'full',
  height: 'auto',
  maxWidth: 'full',
});

export const tickText = css({
  fill: 'text.secondary',
  fontSize: '[11px]',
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
