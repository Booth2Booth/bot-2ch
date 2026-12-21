import { css } from '#styled/css';

export const root = css({
  width: '[1.25rem]',
  height: '[1.25rem]',
  flexShrink: '0',
  '&[data-size="sm"]': { width: '[0.875rem]', height: '[0.875rem]' },
});
