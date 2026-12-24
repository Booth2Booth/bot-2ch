import { css } from '#styled/css';
import { input } from '../field-row/styles.css';

export const root = css(input, { '&[disabled]': { opacity: 0.5, cursor: 'not-allowed' } });
