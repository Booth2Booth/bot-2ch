import { css } from '#styled/css';

export const daysLabel = css({ fontSize: 'xs', color: 'text.secondary' });

/** Over a period that cannot be changed while the request is out. */
export const period = css({ '&[data-readonly]': { cursor: 'progress' } });

/** Its buttons leave a finger half of the gap over them, as the periods there reach into it too. */
export const actions = css({ '@media (pointer: coarse)': { '& button::before': { insetBlockStart: '[calc(token(spacing.1) * -1)]' } } });
