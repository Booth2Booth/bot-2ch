import { css } from '#styled/css';

/** Thinner than a message, so that the arrows stand out. text.muted is 4.5:1 on bg.surface. */
export const lifeline = css({ stroke: 'text.muted', strokeWidth: '[1px]' });

/** Filled, so that no lifeline runs through the text in it. */
export const frame = css({ fill: 'bg.surface', stroke: 'text.secondary', strokeWidth: '[1.5px]' });

export const labelGround = css({ fill: 'bg.surface' });
