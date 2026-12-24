import { css } from '#styled/css';

/** A group's frame: text.secondary passes the 3:1 a boundary needs, thinner than a node's outline. */
export const groupFrame = css({ fill: '[none]', stroke: 'text.secondary', strokeWidth: '[1px]' });

/** Behind a line's label and a group's title, in the colour of the chart's surface, so no line runs through the letters. */
export const labelBack = css({ fill: 'bg.surface' });
