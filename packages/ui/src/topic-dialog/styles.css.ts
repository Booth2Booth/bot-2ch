import { css } from '#styled/css';

/** Over a period that cannot be changed while the request is out. */
export const period = css({ '&[data-readonly]': { cursor: 'progress' } });
