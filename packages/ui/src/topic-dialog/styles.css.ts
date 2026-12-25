import { css } from '#styled/css';

export const daysLabel = css({ fontSize: 'xs', color: 'text.secondary' });

/** Over a period that cannot be changed while the request is out. */
export const period = css({ '&[data-readonly]': { cursor: 'progress' } });
