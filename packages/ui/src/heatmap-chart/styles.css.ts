import { css } from '#styled/css';

/** A cell without data-level has no data: an outline in place of a shade. */
export const cell = css({
  fill: 'transparent',
  stroke: 'bg.surface',
  strokeWidth: '[1px]',
  '&:not([data-level])': { stroke: 'border.subtle' },
  '&[data-level="1"]': { fill: 'chart.heat.1' },
  '&[data-level="2"]': { fill: 'chart.heat.2' },
  '&[data-level="3"]': { fill: 'chart.heat.3' },
  '&[data-level="4"]': { fill: 'chart.heat.4' },
  '&[data-level="5"]': { fill: 'chart.heat.5' },
});

export const cellText = css({
  fill: 'text.primary',
  fontSize: '[12px]',
  fontVariantNumeric: 'tabular-nums',
  '&[data-level="4"]': { fill: 'text.onAccent' },
  '&[data-level="5"]': { fill: 'text.onAccent' },
});
