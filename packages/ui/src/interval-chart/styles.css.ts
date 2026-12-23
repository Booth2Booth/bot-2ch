import { css } from '#styled/css';

// Erases the grid line under the reference, which would otherwise fill the gaps between its dashes.
export const referenceGap = css({
  stroke: 'bg.surface',
  strokeWidth: '[1.5px]',
});

export const reference = css({
  strokeWidth: '[1.5px]',
  strokeDasharray: '[4 3]',
});
