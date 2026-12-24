import { css } from '#styled/css';

/** A group's frame: text.secondary passes the 3:1 a boundary needs, thinner than a node's outline. */
export const groupFrame = css({ fill: '[none]', stroke: 'text.secondary', strokeWidth: '[1px]' });

/** A node's outline, filled so that a line passing behind it does not show through. */
export const nodeOutline = css({
  fill: 'bg.surface',
  stroke: 'text.secondary',
  strokeWidth: '[1.5px]',
  '&[data-line="dashed"]': { strokeDasharray: '[5 4]' },
});

/** An edge of the letters in the surface colour, which follows their real width. SVG text inherits it from its group. */
export const groupTitle = css({ stroke: 'bg.surface', strokeWidth: '[4px]', paintOrder: 'stroke' });

/** Behind a line's label, in the colour of the chart's surface, so no line runs through the letters. */
export const labelBack = css({ fill: 'bg.surface' });
